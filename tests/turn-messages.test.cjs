// The DOM-free steps of a chat turn (chat-view-split, design.md Q8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { newTurnMessages, turnErrorResult, replyOutcome, finishReply } = loadSource('core/chat/turn-messages.ts');
const { RuntimeNotRunning } = loadSource('core/runtime/state.ts');
const { ReplyTranscript } = loadSource('core/chat/transcript/reply-transcript.ts');
const { recordingLogger } = require('./helpers/recording-log.cjs');

test('turn messages: the user message and the streaming reply get the ids now and now + 1', () => {
  const { userMessage, assistantMessage } = newTurnMessages('hello', 1000);
  assert.deepEqual(userMessage, { id: '1000', role: 'user', content: 'hello', timestamp: 1000 });
  assert.deepEqual(assistantMessage, { id: '1001', role: 'assistant', content: '', timestamp: 1000, streaming: true });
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
