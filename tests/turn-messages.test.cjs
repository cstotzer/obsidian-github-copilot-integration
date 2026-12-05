// The DOM-free steps of a chat turn (chat-view-split, design.md Q8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { newTurnMessages, turnErrorResult, replyOutcome, finishReply } = loadSource('core/chat/turn-messages.ts');
const { RuntimeNotRunning } = loadSource('core/runtime/state.ts');
const { ReplyTranscript } = loadSource('core/chat/transcript/reply-transcript.ts');
const { recordingLogger } = require('./helpers/recording-log.cjs');

test('turn messages: the user message and the streaming reply get ids made of the time and a counter', () => {
  const { userMessage, assistantMessage } = newTurnMessages('hello', 1000);
  assert.match(userMessage.id, /^1000-\d+$/);
  assert.equal(assistantMessage.id, `${userMessage.id}-reply`);
  assert.deepEqual({ ...userMessage, id: '' }, { id: '', role: 'user', content: 'hello', timestamp: 1000 });
  assert.deepEqual({ ...assistantMessage, id: '' }, { id: '', role: 'assistant', content: '', timestamp: 1000, streaming: true });
});

test('turn messages: turns in the same millisecond, one after the other, never share an id', () => {
  const ids = [];
  for (let turn = 0; turn < 3; turn++) {
    const { userMessage, assistantMessage } = newTurnMessages('hi', 5000);
    ids.push(userMessage.id, assistantMessage.id);
  }
  assert.equal(new Set(ids).size, 6);
  for (const id of ids) assert.match(id, /^[0-9A-Za-z_-]+$/, 'file-safe');
});

test('turn error: an AbortError is a confirmed cancel', () => {
  const error = new Error('aborted');
  error.name = 'AbortError';
  assert.deepEqual(turnErrorResult(error), { result: { status: 'cancelled', text: '', cancelConfirmed: true }, notConnected: false });
});

test('turn error: Copilot not running is failed with its message and not connected', () => {
  const error = new RuntimeNotRunning({ status: 'stopped' });
  const { result, notConnected } = turnErrorResult(error);
  assert.equal(notConnected, true);
  assert.equal(result.status, 'failed');
  assert.equal(result.error, error.message);
  assert.equal(result.text, '');
});

test('turn error: another error is failed with its message; a non-error is "Unknown error"', () => {
  assert.deepEqual(turnErrorResult(new Error('boom')), { result: { status: 'failed', text: '', error: 'boom' }, notConnected: false });
  assert.deepEqual(turnErrorResult('nope'), { result: { status: 'failed', text: '', error: 'Unknown error' }, notConnected: false });
});

test('reply outcome: a lost runtime stops it unexpectedly; else the result\'s status, with its error only when there is one', () => {
  assert.deepEqual(replyOutcome({ status: 'failed', text: '', error: 'x', runtimeLost: true }), { status: 'stopped-unexpectedly', error: 'x' });
  assert.deepEqual(replyOutcome({ status: 'completed', text: 'ok' }), { status: 'completed' });
  assert.deepEqual(replyOutcome({ status: 'failed', text: '', error: 'bad' }), { status: 'failed', error: 'bad' });
});

test('finishReply: sets content, items, the turn and ends streaming; tokens only when non-zero', () => {
  const transcript = new ReplyTranscript(recordingLogger().logger.forSource('chat-session'));
  transcript.apply({ type: 'message-delta', messageId: 'm1', delta: 'hi', at: 0 });
  const reply = { id: '2', role: 'assistant', content: '', timestamp: 1, streaming: true };
  finishReply(reply, transcript, { status: 'completed', text: 'hi' }, 100, 350);
  assert.equal(reply.content, 'hi');
  assert.equal(reply.streaming, false);
  assert.ok(Array.isArray(reply.items));
  assert.deepEqual(reply.turn, { status: 'completed', durationMs: 250 });
});

test('finishReply: a turn with tokens records them', () => {
  const transcript = new ReplyTranscript(recordingLogger().logger.forSource('chat-session'));
  transcript.apply({ type: 'usage', inputTokens: 12, outputTokens: 3, at: 0 });
  const reply = { id: '2', role: 'assistant', content: '', timestamp: 1, streaming: true };
  finishReply(reply, transcript, { status: 'completed', text: '' }, 0, 10);
  assert.deepEqual(reply.turn, { status: 'completed', durationMs: 10, inputTokens: 12, outputTokens: 3 });
});

test('replyOutcome: a cancelled result whose abort reason is a ChatClosed carries the cause "chat-closed"; nothing else does', () => {
  const { ChatClosed } = loadSource('core/chat/run-state.ts');
  assert.deepEqual(replyOutcome({ status: 'cancelled', text: '' }, new ChatClosed()), { status: 'cancelled', cause: 'chat-closed' });
  assert.deepEqual(replyOutcome({ status: 'cancelled', text: '' }), { status: 'cancelled' });
  assert.deepEqual(replyOutcome({ status: 'cancelled', text: '' }, new Error('x')), { status: 'cancelled' });
  assert.deepEqual(replyOutcome({ status: 'completed', text: '' }, new ChatClosed()), { status: 'completed' });
});

test('finishReply: a cancelled reply with the cause shows its running tool as "cancelled: chat closed" and the note "Cancelled"; without it "cancelled: turn stopped"', () => {
  const { ChatClosed } = loadSource('core/chat/run-state.ts');
  for (const [reason, expected] of [[new ChatClosed(), 'cancelled: chat closed'], [undefined, 'cancelled: turn stopped']]) {
    const transcript = new ReplyTranscript(recordingLogger().logger.forSource('chat-session'));
    transcript.apply({ type: 'message-delta', messageId: 'm1', delta: 'so far', at: 0 });
    transcript.apply({ type: 'tool-start', toolCallId: 'busy', toolName: 'bash', at: 1 });
    const reply = { id: '2', role: 'assistant', content: '', timestamp: 1, streaming: true };
    finishReply(reply, transcript, { status: 'cancelled', text: '', cancelConfirmed: true }, 0, 10, reason);
    const tool = reply.items.find((i) => i.kind === 'tool');
    assert.equal(tool.status, 'stopped');
    assert.equal(tool.endingReason, expected);
    assert.equal(reply.items.at(-1).text, 'Cancelled');
    assert.equal(reply.turn.status, 'cancelled');
    assert.equal(reply.content, 'so far');
  }
});
