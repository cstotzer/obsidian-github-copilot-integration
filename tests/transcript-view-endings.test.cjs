// The look of each ending (tool-block-outcomes design.md, Decisions 3 and 5):
// the tool row and its expanded body, and the sub-agent row, on the fake DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement, setIcon, createEl, createSpan } = require('./helpers/fake-dom.cjs');

globalThis.createEl = createEl;
globalThis.createSpan = createSpan;
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { TranscriptView } = loadSource('ui/chat/transcript-view.ts');
const R = loadSource('core/chat/transcript/reducer.ts');

function context() {
  const { logger } = recordingLogger();
  return {
    renderMarkdown: async (md, el) => { el.setText(md); },
    setIcon,
    log: logger.forSource('chat-session'),
    timers: fakeTimers(),
    now: () => 0,
    verbose: false,
  };
}

const CLI_PREFIX = 'The user rejected this tool call. User feedback:';
const tool = (extra) => ({
  kind: 'tool', id: 't', name: 'vault_edit_note', summary: 'VT/Plan.md', mainArg: 'VT/Plan.md', startedAt: 1000, endedAt: 1400,
  error: `${CLI_PREFIX} something`, output: `${CLI_PREFIX} something`, ...extra,
});
const rows = (container) => container.findAll('copilot-transcript-row');

/** Renders one item; returns its row's dot icon and class, its reason and class, and the expanded section labels and text. */
function render(item) {
  const container = new FakeElement();
  new TranscriptView(container, context()).render([item]);
  const row = rows(container)[0];
  const dot = row.find('copilot-transcript-dot');
  const reason = row.find('copilot-transcript-error');
  const collapsedRow = row.textContent;
  row.click();
  const body = container.find('copilot-transcript-body');
  const labels = body.findAll('copilot-transcript-section-label').map((l) => l.textContent);
  return {
    icon: dot.icon,
    dotClass: ['is-succeeded', 'is-failed', 'is-denied', 'is-stopped'].find((c) => dot.classes.has(c)),
    reason: reason.classes.has('is-hidden') ? '' : reason.textContent,
    reasonClass: ['is-failed', 'is-denied', 'is-stopped'].find((c) => reason.classes.has(c)),
    collapsedRow,
    labels,
    bodyText: body.textContent,
  };
}

const cases = [
  ['succeeded', { status: 'succeeded', ending: 'succeeded', endingReason: '', output: 'Edited VT/Plan.md', error: undefined },
    { icon: 'check', dotClass: 'is-succeeded', reason: '', reasonClass: undefined, labels: ['IN', 'OUT'], text: 'Edited VT/Plan.md' }],
  ['failed', { status: 'failed', ending: 'failed', endingReason: 'write failed', endingDetail: 'Writing VT/Plan.md failed inside the plugin; nothing may have been written.' },
    { icon: 'x', dotClass: 'is-failed', reason: 'write failed', reasonClass: 'is-failed', labels: ['IN', 'ERROR'], text: 'Writing VT/Plan.md failed inside the plugin' }],
  ['refused', { status: 'failed', ending: 'refused', endingReason: 'refused: old text found 2 times', endingDetail: 'Not a user decision: the plugin refused this call because old_text occurs 2 times.' },
    { icon: 'x', dotClass: 'is-failed', reason: 'refused: old text found 2 times', reasonClass: 'is-failed', labels: ['IN', 'REFUSED'], text: 'Not a user decision: the plugin refused this call because old_text occurs 2 times.' }],
  ['denied-user', { status: 'denied', ending: 'denied-user', endingReason: 'denied by you', endingDetail: 'keep it' },
    { icon: 'ban', dotClass: 'is-denied', reason: 'denied by you', reasonClass: 'is-denied', labels: ['IN', 'DENIED'], text: 'keep it' }],
  ['denied-policy', { status: 'denied', ending: 'denied-policy', endingReason: 'not allowed: excluded tool', endingDetail: 'This tool is not available in this Obsidian plugin.' },
    { icon: 'ban', dotClass: 'is-denied', reason: 'not allowed: excluded tool', reasonClass: 'is-denied', labels: ['IN', 'DENIED'], text: 'This tool is not available in this Obsidian plugin.' }],
  ['cancelled', { status: 'stopped', ending: 'cancelled', endingReason: 'cancelled: turn stopped', endingDetail: 'The turn was stopped before you answered.' },
    { icon: 'square', dotClass: 'is-stopped', reason: 'cancelled: turn stopped', reasonClass: 'is-stopped', labels: ['IN', 'CANCELLED'], text: 'The turn was stopped before you answered.' }],
];

for (const [name, extra, expected] of cases) {
  test(`tool block, ${name}: icon, row reason in its colour, section and text; the reason once; never the CLI's prefix`, () => {
    const got = render(tool(extra));
    assert.equal(got.icon, expected.icon);
    assert.equal(got.dotClass, expected.dotClass);
    assert.equal(got.reason, expected.reason);
    assert.equal(got.reasonClass, expected.reasonClass);
    assert.deepEqual(got.labels, expected.labels);
    assert.ok(got.bodyText.includes(expected.text), got.bodyText);
    if (expected.reason) assert.equal(got.collapsedRow.split(expected.reason).length - 1, 1, 'the reason shows once on the row');
    if (extra.endingDetail) assert.ok(!got.collapsedRow.includes(extra.endingDetail), 'the detail is not on the collapsed row');
    if (name !== 'succeeded') assert.ok(!got.bodyText.includes(CLI_PREFIX), 'no CLI prefix when expanded');
  });
}

test('tool block saved by an earlier version, without an ending: denied keeps today\'s look; failed shows its error', () => {
  const denied = render(tool({ status: 'denied', error: `${CLI_PREFIX} keep it`, output: undefined }));
  assert.equal(denied.icon, 'ban');
  assert.equal(denied.reason, '', 'no reason on the row, as before');
  assert.deepEqual(denied.labels, ['IN', 'DENIED']);
  const failed = render(tool({ status: 'failed', error: 'refused: config', output: 'Not a user decision: …' }));
  assert.equal(failed.icon, 'x');
  assert.equal(failed.reason, 'refused: config');
  assert.deepEqual(failed.labels, ['IN', 'ERROR']);
});

// ── Sub-agents (4.2) ──

function reduceAll(events) {
  let state = R.emptyTranscript();
  for (const e of events) state = R.reduce(state, e).state;
  return R.transcriptTree(state);
}
const ev = (type, fields) => ({ type, at: 1000, ...fields });
const subStart = [
  ev('tool-start', { toolCallId: 'task1', toolName: 'task' }),
  ev('subagent-start', { toolCallId: 'task1', childAgentId: 'c1', name: 'general-purpose', description: 'Tidy notes' }),
];

test('a failed sub-agent (simulated, multi-line error): red ✕, the first line on its row, the whole error first when expanded, no line below the row', () => {
  const error = 'Model call failed: 500\nrequest id abc\nretry later';
  const tree = reduceAll([...subStart, ev('subagent-end', { toolCallId: 'task1', outcome: 'failed', error, durationMs: 900 })]);
  const container = new FakeElement();
  new TranscriptView(container, context()).render(tree);
  const block = container.find('copilot-transcript-subagent');
  const row = rows(block)[0];
  assert.equal(row.find('copilot-transcript-dot').icon, 'x');
  assert.equal(row.find('copilot-transcript-error').textContent, 'Model call failed: 500');
  assert.ok(row.find('copilot-transcript-error').classes.has('is-failed'));
  const detail = block.find('copilot-transcript-subagent-detail');
  assert.ok(detail.classes.has('is-hidden'), 'collapsed: no line below the row');
  row.click();
  assert.ok(!detail.classes.has('is-hidden'));
  assert.equal(detail.textContent, error);
  assert.ok(block.children.indexOf(detail) < block.children.indexOf(block.find('copilot-transcript-nested')), 'first in the body');
});

test('a cancelled sub-agent: muted marker and "cancelled: sub-agent stopped" on its row', () => {
  const tree = reduceAll([...subStart, ev('subagent-end', { toolCallId: 'task1', outcome: 'cancelled' })]);
  const container = new FakeElement();
  new TranscriptView(container, context()).render(tree);
  const row = rows(container)[0];
  assert.equal(row.find('copilot-transcript-dot').icon, 'square');
  assert.equal(row.find('copilot-transcript-error').textContent, 'cancelled: sub-agent stopped');
  assert.ok(row.find('copilot-transcript-error').classes.has('is-stopped'));
});

test('a refused call inside a sub-agent looks as it would outside', () => {
  const tree = reduceAll([
    ...subStart,
    ev('tool-start', { toolCallId: 't1', toolName: 'vault_create_note', agentId: 'c1', arguments: { path: '.obsidian/Notes.md' } }),
    ev('tool-ending', { toolCallId: 't1', kind: 'custom-tool', ending: 'refused', reason: 'refused: config', reasonCode: 'refused', detail: 'Not a user decision: …' }),
    ev('tool-complete', { toolCallId: 't1', agentId: 'c1', success: false, errorCode: 'denied', errorMessage: `${CLI_PREFIX} Not a user decision: …` }),
  ]);
  const container = new FakeElement();
  new TranscriptView(container, context()).render(tree);
  const nested = container.find('copilot-transcript-nested');
  const inner = rows(nested)[0];
  assert.equal(inner.find('copilot-transcript-dot').icon, 'x');
  assert.equal(inner.find('copilot-transcript-error').textContent, 'refused: config');
});

test('a failed sub-agent saved by an earlier version (no ending): the error\'s first line on its row, the whole error when expanded, no line below the row', () => {
  const S = loadSource('core/chat/transcript/saved.ts');
  const saved = { kind: 'subagent', id: 's', agentId: 'c', name: 'general-purpose', status: 'failed', error: 'Model call failed: 500\nretry later', startedAt: 0, endedAt: 900, items: [] };
  const [item] = S.readSavedItems([saved]);
  const container = new FakeElement();
  new TranscriptView(container, context()).render([item]);
  const block = container.find('copilot-transcript-subagent');
  const row = rows(block)[0];
  assert.equal(row.find('copilot-transcript-dot').icon, 'x');
  assert.equal(row.find('copilot-transcript-error').textContent, 'Model call failed: 500');
  const detail = block.find('copilot-transcript-subagent-detail');
  assert.ok(detail.classes.has('is-hidden'), 'collapsed: no line below the row');
  row.click();
  assert.equal(detail.textContent, 'Model call failed: 500\nretry later');
});
