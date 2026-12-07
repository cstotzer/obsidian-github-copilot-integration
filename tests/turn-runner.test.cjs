const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');

const { fakeSession } = require('./helpers/fake-session.cjs');

// runTurn on the CopilotSession port (chat-transcript moved it to core/turn).
// The fake session delivers SDK-shaped events through the real adapter mapping.
const { runTurn, INACTIVITY_LIMIT_MS, ABORT_CONFIRM_MS, INACTIVITY_MESSAGE } = loadSource('core/turn/run-turn.ts');

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a turn completes on session.idle with the streamed text', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const deltas = [];
  const turn = runTurn(session, 'hi', { timers, onDelta: (d) => deltas.push(d) });
  session.emit('assistant.message_delta', { deltaContent: 'Hel' });
  session.emit('assistant.message_delta', { deltaContent: 'lo' });
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'Hello' });
  assert.deepEqual(deltas, ['Hel', 'lo']);
  assert.deepEqual(session.sent, ['hi']);
  assert.equal(session.subscriberCount, 0);
  assert.equal(timers.pendingCount, 0);
});

test('a turn longer than 60 seconds completes', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'long', { timers });
  for (let i = 0; i < 20; i++) {
    timers.advance(30_000);
    session.emit('assistant.message_delta', { deltaContent: '.' });
  }
  session.emit('session.idle');
  const result = await turn;
  assert.equal(result.status, 'completed');
  assert.equal(result.text.length, 20);
  assert.equal(session.aborts, 0);
});

test('a completed turn without deltas uses the final message', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  session.emit('assistant.message', { content: 'Final answer' });
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'Final answer' });
});

// An editor action inserts the answer without the commentary of phased-output models.
const say = (session, messageId, content, phase, agentId) => {
  const extra = agentId ? { agentId } : {};
  if (content) session.emit('assistant.message_delta', { messageId, deltaContent: content }, extra);
  session.emit('assistant.message', { messageId, content, ...(phase ? { phase } : {}) }, extra);
};

test('commentary messages are left out of the answer, and stay in the text', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  say(session, 'm1', 'I will locate the note. ', 'commentary');
  say(session, 'm2', '', 'commentary');
  say(session, 'm3', 'THE ANSWER', 'final_answer');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'I will locate the note. THE ANSWER', answer: 'THE ANSWER' });
});

test('a turn with only commentary has an empty answer', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  say(session, 'm1', 'Looking into it.', 'commentary');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'Looking into it.', answer: '' });
});

test('without deltas the answer is the last message that is not commentary', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  session.emit('assistant.message', { messageId: 'm1', content: 'THE ANSWER', phase: 'final_answer' });
  session.emit('assistant.message', { messageId: 'm2', content: 'Done now.', phase: 'commentary' });
  session.emit('session.idle');
  assert.equal((await turn).answer, 'THE ANSWER');
});

test('without commentary there is no separate answer, whatever the other phases say', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  say(session, 'm1', 'One. ');
  say(session, 'm2', 'Two.', 'final_answer');
  say(session, 'm3', 'Sub-agent narration', 'commentary', 'sub-1');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'One. Two.' });
});

test('a message marked commentary at its start never reaches onDelta', async () => {
  const session = fakeSession();
  const deltas = [];
  const events = [];
  const turn = runTurn(session, 'hi', { timers: fakeTimers(), onDelta: (d) => deltas.push(d), onEvent: (e) => events.push(e.type) });
  session.emit('assistant.message_start', { messageId: 'm1', phase: 'commentary' });
  say(session, 'm1', 'I will locate the note. ', 'commentary');
  assert.deepEqual(deltas, []);
  session.emit('assistant.message_start', { messageId: 'm2', phase: 'final_answer' });
  say(session, 'm2', 'THE ANSWER', 'final_answer');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: 'I will locate the note. THE ANSWER', answer: 'THE ANSWER' });
  assert.deepEqual(deltas, ['THE ANSWER']);
  assert.equal(events.filter((type) => type === 'message-delta').length, 2);
});

test('5 minutes without events stops the turn on the CLI', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emit('assistant.message_delta', { deltaContent: 'partial' });
  timers.advance(INACTIVITY_LIMIT_MS - 1);
  assert.equal(session.aborts, 0);
  timers.advance(1);
  assert.equal(session.aborts, 1);
  session.emit('assistant.message_delta', { deltaContent: ' late' });
  session.emit('session.idle');
  assert.deepEqual(await turn, {
    status: 'inactive', text: 'partial', error: INACTIVITY_MESSAGE, cancelConfirmed: true,
  });
});

test('any event restarts the inactivity limit', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  for (let i = 0; i < 4; i++) {
    timers.advance(INACTIVITY_LIMIT_MS - 1000);
    session.emit('tool.execution_start', {});
  }
  assert.equal(session.aborts, 0);
  session.emit('session.idle');
  assert.equal((await turn).status, 'completed');
});

test('cancel stops the turn on the CLI and ignores later output', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const controller = new AbortController();
  const deltas = [];
  const turn = runTurn(session, 'hi', { timers, signal: controller.signal, onDelta: (d) => deltas.push(d) });
  session.emit('assistant.message_delta', { deltaContent: 'before' });
  controller.abort();
  assert.equal(session.aborts, 1);
  session.emit('assistant.message_delta', { deltaContent: ' after' });
  let settled = false;
  turn.then(() => { settled = true; });
  await flush();
  assert.equal(settled, false, 'the turn waits for the CLI to confirm');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'cancelled', text: 'before', cancelConfirmed: true });
  assert.deepEqual(deltas, ['before']);
  assert.equal(session.subscriberCount, 0);
});

test('a cancel the CLI does not confirm ends after 10 seconds', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const controller = new AbortController();
  const turn = runTurn(session, 'hi', { timers, signal: controller.signal });
  controller.abort();
  timers.advance(ABORT_CONFIRM_MS - 1);
  let settled = false;
  turn.then(() => { settled = true; });
  await flush();
  assert.equal(settled, false);
  timers.advance(1);
  assert.deepEqual(await turn, { status: 'cancelled', text: '', cancelConfirmed: false });
  assert.equal(session.subscriberCount, 0);
});

test('a cancel before the turn starts sends nothing', async () => {
  const session = fakeSession();
  const controller = new AbortController();
  controller.abort();
  const result = await runTurn(session, 'hi', { timers: fakeTimers(), signal: controller.signal });
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(session.sent, []);
});

test('session.error fails the turn, keeps the text and ignores later output', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const deltas = [];
  const turn = runTurn(session, 'hi', { timers, onDelta: (d) => deltas.push(d) });
  session.emit('assistant.message_delta', { deltaContent: 'part' });
  session.emit('session.error', { message: 'model unavailable' });
  session.emit('assistant.message_delta', { deltaContent: 'ignored' });
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'failed', text: 'part', error: 'model unavailable', cancelConfirmed: true });
  assert.deepEqual(deltas, ['part']);
  assert.equal(session.aborts, 0);
});

test('a rejected send fails the turn', async () => {
  const session = fakeSession({ sendError: new Error('Client not connected') });
  const timers = fakeTimers();
  const result = await runTurn(session, 'hi', { timers });
  assert.deepEqual(result, { status: 'failed', text: '', error: 'Client not connected' });
  assert.equal(session.subscriberCount, 0);
  assert.equal(timers.pendingCount, 0);
});

test('an abort that throws still ends the turn after the confirm time', async () => {
  const session = fakeSession();
  session.abort = async () => { throw new Error('connection closed'); };
  const timers = fakeTimers();
  const controller = new AbortController();
  const turn = runTurn(session, 'hi', { timers, signal: controller.signal });
  controller.abort();
  await flush();
  timers.advance(ABORT_CONFIRM_MS);
  assert.deepEqual(await turn, { status: 'cancelled', text: '', cancelConfirmed: false });
});

// ── chat-transcript task 2.2 ─────────────────────────────────────────────────

test('onEvent gets every event while the turn runs, and none after it ended', async () => {
  const session = fakeSession();
  const events = [];
  const turn = runTurn(session, 'hi', { timers: fakeTimers(), onEvent: (e) => events.push(e.type) });
  session.emit('assistant.message_delta', { messageId: 'm1', deltaContent: 'a' });
  session.emit('tool.execution_start', { toolCallId: 't1', toolName: 'view' });
  session.emit('model.telemetry', {});
  session.emit('session.idle');
  await turn;
  session.emit('assistant.message_delta', { messageId: 'm1', deltaContent: 'late' });
  assert.deepEqual(events, ['message-delta', 'tool-start', 'activity', 'idle']);
});

test('an activity event (a type the adapter drops) re-arms the inactivity limit', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  for (let i = 0; i < 3; i++) {
    timers.advance(INACTIVITY_LIMIT_MS - 1000);
    session.emitEvent({ type: 'activity' });
  }
  assert.equal(session.aborts, 0);
  session.emit('session.idle');
  assert.equal((await turn).status, 'completed');
});

test('a sub-agent\'s text never becomes the reply text, and its deltas do not reach onDelta', async () => {
  const session = fakeSession();
  const deltas = [];
  const turn = runTurn(session, 'hi', { timers: fakeTimers(), onDelta: (d) => deltas.push(d) });
  session.emit('assistant.message_delta', { messageId: 's1', deltaContent: 'sub' }, { agentId: 'child' });
  session.emit('assistant.message', { messageId: 's1', content: 'Sub-agent answer' }, { agentId: 'child' });
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: '' });
  assert.deepEqual(deltas, []);
});

test('a sub-agent\'s session.idle does not end the turn', async () => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  let settled = false;
  turn.then(() => { settled = true; });
  session.emit('session.idle', {}, { agentId: 'child' });
  await flush();
  assert.equal(settled, false);
  session.emit('session.idle');
  assert.equal((await turn).status, 'completed');
});

// ── tool-permissions task 4.1: open approval cards and the turn ──────────────

const card = { requestKind: 'url', toolName: 'web_fetch', mainArg: 'https://example.com' };
const request = (requestId, toolCallId = `tc-${requestId}`) => ({ type: 'permission-request', requestId, toolCallId, card });
const resolved = (requestId, outcome = 'allowed-once') => ({ type: 'permission-resolved', requestId, toolCallId: `tc-${requestId}`, outcome });

test('a card open for 6 minutes does not end the turn, and other events do not restart the limit while it waits', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emit('tool.execution_start', { toolCallId: 'tc-r1', toolName: 'web_fetch' });
  session.emitEvent(request('r1'));
  assert.equal(timers.pendingCount, 0, 'no inactivity timer while the card waits');
  timers.advance(3 * 60_000);
  session.emitEvent({ type: 'activity' });
  assert.equal(timers.pendingCount, 0, 'an event while the card waits does not arm the timer');
  timers.advance(3 * 60_000);
  assert.equal(session.aborts, 0);
  session.emitEvent(resolved('r1'));
  session.emit('tool.execution_complete', { toolCallId: 'tc-r1', success: true });
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'completed', text: '' });
  assert.deepEqual(session.deniedOpen, ['turn-ended'], 'the end of the turn denies what is still open (nothing here)');
});

test('5 minutes of silence after the last answer ends the turn as inactive', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emitEvent(request('r1'));
  timers.advance(10 * 60_000);
  session.emitEvent(resolved('r1'));
  timers.advance(INACTIVITY_LIMIT_MS - 1);
  assert.equal(session.aborts, 0);
  timers.advance(1);
  assert.equal(session.aborts, 1);
  session.emit('session.idle');
  const result = await turn;
  assert.equal(result.status, 'inactive');
  assert.equal(result.error, INACTIVITY_MESSAGE);
});

test('two cards: the limit starts again only after both are answered', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emitEvent(request('r1'));
  session.emitEvent(request('r2'));
  session.emitEvent(resolved('r1'));
  assert.equal(timers.pendingCount, 0, 'one card still waits');
  timers.advance(10 * 60_000);
  assert.equal(session.aborts, 0);
  session.emitEvent(resolved('r2', 'denied-user'));
  assert.equal(timers.pendingCount, 1);
  timers.advance(INACTIVITY_LIMIT_MS);
  assert.equal(session.aborts, 1);
  session.emit('session.idle');
  assert.equal((await turn).status, 'inactive');
});

test('a resolved event for a card the turn never saw does not pause or confuse the limit', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emitEvent(resolved('unknown'));
  assert.equal(timers.pendingCount, 1);
  timers.advance(INACTIVITY_LIMIT_MS);
  assert.equal(session.aborts, 1);
  session.emit('session.idle');
  assert.equal((await turn).status, 'inactive');
});

test('cancel denies open cards before it stops the turn on the CLI', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const controller = new AbortController();
  const events = [];
  // Like SdkSession: the broker emits a resolved event for each open card while it denies.
  session.denyOpenPermissions = (reason) => {
    session.calls.push(`deny:${reason}`);
    if (reason === 'cancelled') session.emitEvent(resolved('r1', 'denied-stopped'));
  };
  const turn = runTurn(session, 'hi', { timers, signal: controller.signal, onEvent: (e) => events.push(e.type) });
  session.emitEvent(request('r1'));
  controller.abort();
  assert.deepEqual(session.calls, ['deny:cancelled', 'abort']);
  assert.deepEqual(events, ['permission-request', 'permission-resolved'], 'the card learns that the turn was stopped');
  session.emit('session.idle');
  assert.deepEqual(await turn, { status: 'cancelled', text: '', cancelConfirmed: true });
});

test('a card that opens while a cancel waits for the CLI is denied at once', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const controller = new AbortController();
  const events = [];
  const turn = runTurn(session, 'hi', { timers, signal: controller.signal, onEvent: (e) => events.push(e.type) });
  controller.abort();
  session.emitEvent(request('late'));
  assert.deepEqual(session.calls, ['deny:cancelled', 'abort', 'deny:cancelled']);
  assert.deepEqual(events, [], 'the stopped reply gets no new card');
  session.emit('session.idle');
  assert.equal((await turn).status, 'cancelled');
});

test('an error ends open cards, without an abort', async () => {
  const session = fakeSession();
  const timers = fakeTimers();
  const turn = runTurn(session, 'hi', { timers });
  session.emitEvent(request('r1'));
  session.emit('session.error', { message: 'model unavailable' });
  assert.deepEqual(session.calls, ['deny:turn-ended']);
  session.emit('session.idle');
  assert.equal((await turn).status, 'failed');
  assert.equal(session.aborts, 0);
});

test('a lost runtime ends open cards', async () => {
  const session = fakeSession();
  const { RuntimeLost } = loadSource('core/turn/run-turn.ts');
  const controller = new AbortController();
  const turn = runTurn(session, 'hi', { timers: fakeTimers(), signal: controller.signal });
  session.emitEvent(request('r1'));
  controller.abort(new RuntimeLost('Copilot stopped unexpectedly.'));
  const result = await turn;
  assert.equal(result.runtimeLost, true);
  assert.deepEqual(session.calls, ['deny:turn-ended']);
});

test('a rejected send ends open cards', async () => {
  const session = fakeSession({ sendError: new Error('Client not connected') });
  const result = await runTurn(session, 'hi', { timers: fakeTimers() });
  assert.equal(result.status, 'failed');
  assert.deepEqual(session.deniedOpen, ['turn-ended']);
});

// gap-cleanup-2 task 4.2: the failed result carries errorType, errorCode and replyEmpty.
const noResponseTurn = async ({ before = () => {}, error = { errorType: 'query', message: 'No response was returned. Send your message again to retry.' } } = {}) => {
  const session = fakeSession();
  const turn = runTurn(session, 'hi', { timers: fakeTimers() });
  before(session);
  session.emit('session.error', error);
  session.emit('session.idle');
  return turn;
};

test('a failed result carries the errorType and errorCode of the session.error that failed it', async () => {
  const result = await noResponseTurn({ error: { errorType: 'query', errorCode: 'E1', message: 'boom' } });
  assert.equal(result.status, 'failed');
  assert.equal(result.errorType, 'query');
  assert.equal(result.errorCode, 'E1');
  const bare = await noResponseTurn({ error: { message: 'boom' } });
  assert.equal('errorType' in bare, false);
  assert.equal('errorCode' in bare, false);
});

test('replyEmpty: set for an empty main-agent message then the error', async () => {
  const result = await noResponseTurn({ before: (s) => s.emit('assistant.message', { messageId: 'm', content: '' }) });
  assert.equal(result.replyEmpty, true);
  assert.equal(result.errorType, 'query');
  const twice = await noResponseTurn({ before: (s) => { s.emit('assistant.message', { content: '' }); s.emit('assistant.message', { content: '' }); } });
  assert.equal(twice.replyEmpty, true);
});

test('replyEmpty: not set with streamed text, a non-empty message, only a sub-agent\'s empty message, or no message at all', async () => {
  const streamed = await noResponseTurn({ before: (s) => { s.emit('assistant.message', { content: '' }); s.emit('assistant.message_delta', { deltaContent: 'x' }); } });
  assert.equal(streamed.replyEmpty, undefined);
  const withContent = await noResponseTurn({ before: (s) => { s.emit('assistant.message', { content: '' }); s.emit('assistant.message', { content: 'hello' }); } });
  assert.equal(withContent.replyEmpty, undefined);
  const subAgent = await noResponseTurn({ before: (s) => s.emit('assistant.message', { content: '' }, { agentId: 'child' }) });
  assert.equal(subAgent.replyEmpty, undefined);
  const none = await noResponseTurn();
  assert.equal(none.replyEmpty, undefined);
});

test('a completed or cancelled result has no errorType, errorCode or replyEmpty', async () => {
  const session = fakeSession();
  const done = runTurn(session, 'hi', { timers: fakeTimers() });
  session.emit('assistant.message', { content: '' });
  session.emit('session.idle');
  assert.deepEqual(await done, { status: 'completed', text: '' });
  const other = fakeSession();
  const controller = new AbortController();
  const cancelled = runTurn(other, 'hi', { timers: fakeTimers(), signal: controller.signal });
  other.emit('assistant.message', { content: '' });
  controller.abort();
  other.emit('session.idle');
  assert.deepEqual(await cancelled, { status: 'cancelled', text: '', cancelConfirmed: true });
});
