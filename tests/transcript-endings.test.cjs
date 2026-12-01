// The reducer sets each block's ending from the part that knows it
// (tool-block-outcomes design.md, Decision 4; ADR 0023): one test per audit
// route of the archived vault-write-tools design.md, Decision 13.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const R = loadSource('core/chat/transcript/reducer.ts');
const { ReplyTranscript } = loadSource('core/chat/transcript/reply-transcript.ts');

let clock = 1000;
const ev = (type, fields = {}) => ({ type, at: ++clock, ...fields });

const CLI_DENIED = (feedback) => ({ success: false, errorCode: 'denied', errorMessage: `The user rejected this tool call. User feedback: ${feedback}` });

const card = (toolName = 'vault_edit_note', requestKind = 'custom-tool') => ({ requestKind, toolName });

/** Reduces the events; returns the state, the anomalies and the item `id`. */
function run(events, id = 't1') {
  let state = R.emptyTranscript();
  const anomalies = [];
  for (const e of events) {
    const result = e === 'finish' ? R.finish(state, { status: 'cancelled' }, ++clock) : R.reduce(state, e);
    state = result.state;
    anomalies.push(...result.anomalies);
  }
  return { state, anomalies, item: state.byId[id] };
}

const start = (toolName = 'vault_edit_note', extra = {}) => ev('tool-start', { toolCallId: 't1', toolName, ...extra });
const ending = (fields) => ev('tool-ending', { toolCallId: 't1', kind: 'custom-tool', ...fields });
const complete = (fields) => ev('tool-complete', { toolCallId: 't1', ...fields });
const request = (extra = {}) => ev('permission-request', { requestId: 'r1', toolCallId: 't1', card: card(), ...extra });
const resolved = (outcome, extra = {}) => ev('permission-resolved', { requestId: 'r1', toolCallId: 't1', outcome, ...extra });

const look = (item) => ({ status: item.status, ending: item.ending, reason: item.endingReason, detail: item.endingDetail });

test('success: succeeded with no reason', () => {
  const { item, anomalies } = run([start('vault_read_note'), complete({ success: true, output: 'text' })]);
  assert.deepEqual(look(item), { status: 'succeeded', ending: 'succeeded', reason: '', detail: undefined });
  assert.deepEqual(anomalies, []);
});

test('a plugin tool\'s failure result: failed with its reason and the text for the model', () => {
  const { item } = run([
    start('vault_read_note'),
    ending({ ending: 'failed', reason: 'not found', reasonCode: 'tool-failed', detail: 'Note not found: X.md.' }),
    complete({ success: false, errorCode: 'failure', errorMessage: 'not found' }),
  ]);
  assert.deepEqual(look(item), { status: 'failed', ending: 'failed', reason: 'not found', detail: 'Note not found: X.md.' });
});

test('a plugin tool that throws: failed, "failed inside the plugin"', () => {
  const { item } = run([
    start('vault_read_note'),
    ending({ ending: 'failed', reason: 'failed inside the plugin', reasonCode: 'plugin-error', detail: 'The tool failed inside the plugin.' }),
    complete({ success: false, errorCode: 'failure', errorMessage: 'failed inside the plugin' }),
  ]);
  assert.equal(item.ending, 'failed');
  assert.equal(item.endingReason, 'failed inside the plugin');
});

test('a refusal through a result: refused, red, "refused: config"', () => {
  const { item } = run([
    start('vault_read_note'),
    ending({ ending: 'refused', reason: 'refused: config', reasonCode: 'refused', detail: 'Not a user decision: the plugin refused this call because …' }),
    complete({ success: false, errorCode: 'failure', errorMessage: 'refused: config' }),
  ]);
  assert.deepEqual(look(item), { status: 'failed', ending: 'refused', reason: 'refused: config', detail: 'Not a user decision: the plugin refused this call because …' });
});

test('a refusal through the broker: refused, though the CLI reports denied; no anomaly', () => {
  const { item, anomalies } = run([
    start(),
    ending({ ending: 'refused', reason: 'refused: old text found 2 times', reasonCode: 'refused', detail: 'Not a user decision: …' }),
    complete(CLI_DENIED('Not a user decision: …')),
  ]);
  assert.deepEqual(look(item), { status: 'failed', ending: 'refused', reason: 'refused: old text found 2 times', detail: 'Not a user decision: …' });
  assert.deepEqual(anomalies, []);
});

test('the user denies with and without a comment: denied by you, with the comment or "No comment."', () => {
  const withComment = run([start(), request(), resolved('denied-user', { comment: 'keep it' }), complete(CLI_DENIED('keep it'))]);
  assert.deepEqual(look(withComment.item), { status: 'denied', ending: 'denied-user', reason: 'denied by you', detail: 'keep it' });
  assert.deepEqual(withComment.anomalies, []);
  const without = run([start(), request(), resolved('denied-user'), complete(CLI_DENIED('The user denied this tool call.'))]);
  assert.deepEqual(look(without.item), { status: 'denied', ending: 'denied-user', reason: 'denied by you', detail: 'No comment.' });
});

test('a denied sub-agent start: denied by you', () => {
  const { item } = run([
    start('task'),
    request({ card: card('task', 'hook') }),
    resolved('denied-user'),
    complete(CLI_DENIED('The user denied this tool call.')),
  ]);
  assert.equal(item.ending, 'denied-user');
  assert.equal(item.endingReason, 'denied by you');
});

test('note changed after approval: refused, "refused: note changed"', () => {
  const { item } = run([
    start(), request(), resolved('allowed-once'),
    ending({ ending: 'refused', reason: 'refused: note changed', reasonCode: 'refused', detail: 'Not a user decision: …' }),
    complete({ success: false, errorCode: 'failure', errorMessage: 'refused: note changed' }),
  ]);
  assert.equal(item.ending, 'refused');
  assert.equal(item.endingReason, 'refused: note changed');
});

test('a policy denial: denied by policy, "not allowed: excluded tool"', () => {
  const { item, anomalies } = run([
    start('view'),
    ending({ kind: 'read', ending: 'denied-policy', reason: 'not allowed: excluded tool', reasonCode: 'excluded', detail: 'This tool is not available …' }),
    complete(CLI_DENIED('This tool is not available …')),
  ]);
  assert.deepEqual(look(item), { status: 'denied', ending: 'denied-policy', reason: 'not allowed: excluded tool', detail: 'This tool is not available …' });
  assert.deepEqual(anomalies, []);
});

test('a hook that throws: failed, "failed inside the plugin"', () => {
  const { item } = run([
    start('task'),
    ending({ kind: 'hook', ending: 'failed', reason: 'failed inside the plugin', reasonCode: 'hook-error' }),
    complete(CLI_DENIED('')),
  ]);
  assert.deepEqual(look(item), { status: 'failed', ending: 'failed', reason: 'failed inside the plugin', detail: undefined });
});

test('cancel with a card open: the same ending whether the CLI\'s denied comes before or after the card\'s resolution', () => {
  const after = run([start(), request(), resolved('denied-stopped'), complete(CLI_DENIED('The user stopped the turn …'))]);
  const before = run([start(), request(), complete(CLI_DENIED('The user stopped the turn …')), resolved('denied-stopped')]);
  const expected = { status: 'stopped', ending: 'cancelled', reason: 'cancelled: turn stopped', detail: 'The turn was stopped before you answered.' };
  assert.deepEqual(look(after.item), expected);
  assert.deepEqual(look(before.item), expected);
});

test('cancel while preparing: the reason of the denyOpen', () => {
  for (const [reasonCode, reason] of [['cancelled', 'cancelled: turn stopped'], ['closed', 'cancelled: chat closed'], ['left', 'cancelled: conversation switched']]) {
    const { item } = run([start(), ending({ ending: 'cancelled', reason, reasonCode, detail: 'x' }), complete(CLI_DENIED('x'))]);
    assert.equal(item.status, 'stopped');
    assert.equal(item.endingReason, reason);
  }
});

test('left and closed with a card open: "cancelled: conversation switched" and "cancelled: chat closed"', () => {
  assert.equal(run([start(), request(), resolved('denied-left')]).item.endingReason, 'cancelled: conversation switched');
  assert.equal(run([start(), request(), resolved('denied-closed')]).item.endingReason, 'cancelled: chat closed');
});

test('a card that could not be shown: failed, "card could not be shown"', () => {
  const { item } = run([start(), request(), resolved('denied-error'), complete(CLI_DENIED('x'))]);
  assert.equal(item.status, 'failed');
  assert.equal(item.ending, 'failed');
  assert.equal(item.endingReason, 'card could not be shown');
});

test('a covered call: the tool\'s own ending', () => {
  const { item } = run([
    start('web_fetch'),
    ev('permission-covered', { requestId: 'r1', toolCallId: 't1', card: card('web_fetch', 'url'), scopeLabel: 'example.com' }),
    complete({ success: true, output: 'page' }),
  ]);
  assert.equal(item.ending, 'succeeded');
});

test('the turn ends while the call runs: cancelled, "cancelled: turn stopped"', () => {
  const { item } = run([start('web_fetch'), 'finish']);
  assert.deepEqual(look(item), { status: 'stopped', ending: 'cancelled', reason: 'cancelled: turn stopped', detail: 'The turn ended before the call finished.' });
});

test('finish() keeps an ending that is already set', () => {
  const { item } = run([start(), ending({ ending: 'refused', reason: 'refused: config', reasonCode: 'refused' }), 'finish']);
  assert.equal(item.ending, 'refused');
});

test('inside a sub-agent: a refused and a cancelled call end as they would outside', () => {
  const sub = [
    ev('tool-start', { toolCallId: 'task1', toolName: 'task' }),
    ev('subagent-start', { toolCallId: 'task1', childAgentId: 'c1', name: 'general-purpose' }),
  ];
  const refused = run([
    ...sub,
    ev('tool-start', { toolCallId: 't1', toolName: 'vault_create_note', agentId: 'c1' }),
    ending({ ending: 'refused', reason: 'refused: config', reasonCode: 'refused' }),
    ev('tool-complete', { toolCallId: 't1', agentId: 'c1', ...CLI_DENIED('Not a user decision: …') }),
  ]);
  assert.deepEqual(R.listItems(refused.state, 'c1').map((i) => i.id), ['t1']);
  assert.equal(refused.item.ending, 'refused');
  assert.equal(refused.item.status, 'failed');
  const cancelled = run([
    ...sub,
    ev('tool-start', { toolCallId: 't1', toolName: 'vault_edit_note', agentId: 'c1' }),
    request(),
    resolved('denied-stopped'),
    ev('tool-complete', { toolCallId: 't1', agentId: 'c1', ...CLI_DENIED('x') }),
  ]);
  assert.equal(cancelled.item.endingReason, 'cancelled: turn stopped');
});

test('a failed sub-agent (simulated, multi-line error): failed, the first line as its reason, the whole error as detail', () => {
  const { item } = run([
    ev('tool-start', { toolCallId: 'task1', toolName: 'task' }),
    ev('subagent-start', { toolCallId: 'task1', childAgentId: 'c1', name: 'general-purpose' }),
    ev('subagent-end', { toolCallId: 'task1', outcome: 'failed', error: 'Model call failed: 500\nrequest id abc\nretry later' }),
    ev('tool-complete', { toolCallId: 'task1', success: false, errorCode: 'failure', errorMessage: 'x' }),
  ], 'task1');
  assert.deepEqual(look(item), { status: 'failed', ending: 'failed', reason: 'Model call failed: 500', detail: 'Model call failed: 500\nrequest id abc\nretry later' });
});

test('a cancelled sub-agent: "cancelled: sub-agent stopped"', () => {
  const { item } = run([
    ev('tool-start', { toolCallId: 'task1', toolName: 'task' }),
    ev('subagent-start', { toolCallId: 'task1', childAgentId: 'c1', name: 'general-purpose' }),
    ev('subagent-end', { toolCallId: 'task1', outcome: 'cancelled' }),
  ], 'task1');
  assert.deepEqual(look(item), { status: 'stopped', ending: 'cancelled', reason: 'cancelled: sub-agent stopped', detail: 'The sub-agent was stopped.' });
});

test('an unexplained denied: failed with "ended without a known reason", as an anomaly; a later tool-ending replaces it', () => {
  const first = run([start(), complete(CLI_DENIED('Something'))]);
  assert.deepEqual(look(first.item), { status: 'failed', ending: 'failed', reason: 'ended without a known reason', detail: 'The user rejected this tool call. User feedback: Something' });
  assert.deepEqual(first.anomalies, [{ kind: 'unknown-ending', toolCallId: 't1', code: 'denied' }]);
  const later = run([start(), complete(CLI_DENIED('Something')), ending({ ending: 'refused', reason: 'refused: config', reasonCode: 'refused', detail: 'd' })]);
  assert.deepEqual(look(later.item), { status: 'failed', ending: 'refused', reason: 'refused: config', detail: 'd' });
});

test('a tool-ending for a call the transcript has not seen creates the block, as an anomaly', () => {
  const { item, anomalies } = run([ending({ ending: 'refused', reason: 'refused: config', reasonCode: 'refused' })]);
  assert.equal(item.ending, 'refused');
  assert.deepEqual(anomalies, [{ kind: 'tool-without-start', toolCallId: 't1', eventType: 'tool-ending' }]);
});

test('ReplyTranscript: the unknown ending is logged at warn from chat-session with the tool call id and code', () => {
  const { logger, entries } = recordingLogger();
  const reply = new ReplyTranscript(logger.forSource('chat-session'), () => 0);
  reply.apply(start());
  reply.apply(complete(CLI_DENIED('x')));
  const line = entries.find((e) => e.text.startsWith('Tool ended without a known ending, shown as failed'));
  assert.ok(line, 'a warn line');
  assert.equal(line.level, 'warn');
  assert.equal(line.source, 'chat-session');
  assert.match(line.text, /t1/);
  assert.match(line.text, /denied/);
});
