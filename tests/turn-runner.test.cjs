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
