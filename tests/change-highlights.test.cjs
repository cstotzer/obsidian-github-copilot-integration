// The editor extension of change-highlights (design.md Decisions 3 to 5): the
// state field and its markers on the real @codemirror/state and view.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EditorState, StateEffect, StateField } = require('@codemirror/state');
const { FakeElement } = require('./helpers/fake-dom.cjs');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

globalThis.createDiv = (options = {}) => new FakeElement('div', options);

// Obsidian's editorInfoField, stood in for by a field a test sets with `setFile`.
const setFile = StateEffect.define();
const editorInfoField = StateField.define({
  create: () => ({ file: null }),
  update: (value, tr) => tr.effects.reduce((v, e) => (e.is(setFile) ? { file: e.value ? { path: e.value } : null } : v), value),
});
const mod = loadSource('ui/editor/change-highlights.ts', { obsidian: { editorInfoField } });
const { agentLinesField, setAgentLines, agentGutter, changeHighlights } = mod;

const L = (...lines) => lines.join('\n');
const state = (doc) => EditorState.create({ doc, extensions: [agentLinesField] });
const apply = (s, spec) => s.update(spec).state;
const marks = (s) => {
  const out = [];
  const set = s.field(agentLinesField);
  for (const cursor = set.iter(); cursor.value; cursor.next()) {
    const line = s.doc.lineAt(cursor.from).number - 1;
    out.push(cursor.value.constructor.name === 'BarMarker' ? ['bar', line] : [cursor.value.end ? 'removed-end' : 'removed', line]);
  }
  return out;
};
const withLines = (s, highlights) => apply(s, { effects: setAgentLines.of(highlights) });

test('Highlights give bars at the line starts and removal markers on the line below; the end removal is on the last line with is-end', () => {
  const s = withLines(state(L('a', 'b', 'c', 'd')), { lines: [1, 2], removals: [3, 4] });
  assert.deepEqual(marks(s), [['bar', 1], ['bar', 2], ['removed', 3], ['removed-end', 3]].sort((x, y) => x[1] - y[1]));
  const end = s.field(agentLinesField);
  const cursor = end.iter(s.doc.line(4).from);
  const kinds = [];
  for (; cursor.value; cursor.next()) kinds.push(cursor.value.end);
  assert.deepEqual(kinds, [false, true]);
});

test('markers carry the tooltip attributes and no click handler', () => {
  const s = withLines(state(L('a', 'b')), { lines: [0], removals: [1] });
  const found = [];
  for (const c = s.field(agentLinesField).iter(); c.value; c.next()) found.push(c.value.toDOM());
  const [bar, removed] = found;
  assert.equal(bar.getAttribute('aria-label'), 'Changed by the agent · review in the chat');
  assert.equal(removed.getAttribute('aria-label'), 'Lines removed by the agent · review in the chat');
  assert.equal(bar.getAttribute('data-tooltip-position'), 'right');
  assert.equal(removed.getAttribute('data-tooltip-position'), 'right');
  assert.ok(bar.classes.has('copilot-agent-line'));
  assert.ok(removed.classes.has('copilot-agent-removed'));
  assert.equal(bar.listeners?.click, undefined);
  assert.ok(agentGutter, 'the gutter extension exists');
});

test('typing inside an agent line keeps its marker', () => {
  let s = withLines(state(L('one', 'two', 'three')), { lines: [1], removals: [] });
  s = apply(s, { changes: { from: s.doc.line(2).from + 1, insert: 'XY' }, userEvent: 'input.type' });
  assert.deepEqual(marks(s), [['bar', 1]]);
});

test('Enter at the start of an agent line moves the marker with the text and leaves the new line unmarked', () => {
  let s = withLines(state(L('one', 'two', 'three')), { lines: [1], removals: [] });
  s = apply(s, { changes: { from: s.doc.line(2).from, insert: '\n' }, userEvent: 'input' });
  assert.equal(s.doc.toString(), L('one', '', 'two', 'three'));
  assert.deepEqual(marks(s), [['bar', 2]]);
});

test('Enter at the end of an agent line and a pasted block below add no markers', () => {
  let s = withLines(state(L('one', 'two', 'three')), { lines: [1], removals: [] });
  s = apply(s, { changes: { from: s.doc.line(2).to, insert: '\nmine' }, userEvent: 'input' });
  assert.deepEqual(marks(s), [['bar', 1]]);
  s = apply(s, { changes: { from: s.doc.line(3).from, insert: 'p1\np2\n' }, userEvent: 'input.paste' });
  assert.deepEqual(marks(s), [['bar', 1]]);
});

test('Enter inside an agent line leaves the bar on the first half', () => {
  let s = withLines(state(L('one', 'two', 'three')), { lines: [1], removals: [] });
  s = apply(s, { changes: { from: s.doc.line(2).from + 1, insert: '\n' }, userEvent: 'input' });
  assert.deepEqual(marks(s), [['bar', 1]]);
});

test('deleting an agent line drops its bar; the others stay', () => {
  let s = withLines(state(L('one', 'two', 'three', 'four')), { lines: [1, 3], removals: [] });
  const line = s.doc.line(2);
  s = apply(s, { changes: { from: line.from, to: line.to + 1 }, userEvent: 'delete' });
  assert.equal(s.doc.toString(), L('one', 'three', 'four'));
  assert.deepEqual(marks(s), [['bar', 2]]);
});

test('a new setAgentLines replaces the set', () => {
  let s = withLines(state(L('one', 'two', 'three')), { lines: [0, 1], removals: [2] });
  s = withLines(s, { lines: [2], removals: [] });
  assert.deepEqual(marks(s), [['bar', 2]]);
  s = withLines(s, { lines: [], removals: [] });
  assert.deepEqual(marks(s), []);
});

// ── 5.2: the plugin: which editors, when they recompute ──

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A view-like editor of `path` on the real state; `update(spec)` applies a transaction and tells the plugin like CodeMirror does. */
function editor(api, path, doc) {
  const view = {
    state: EditorState.create({ doc, extensions: [agentLinesField, editorInfoField] }),
    dispatch(spec) { this.state = this.state.update(spec).state; },
  };
  if (path) view.state = view.state.update({ effects: setFile.of(path) }).state;
  const plugin = new api.plugin(view);
  view.apply = (spec) => {
    const tr = view.state.update(spec);
    view.state = tr.state;
    plugin.update({ state: tr.state, docChanged: tr.docChanged, transactions: [tr] });
  };
  view.plugin = plugin;
  return view;
}

function world(highlightsOf) {
  const rec = recordingLogger();
  const calls = [];
  const host = {
    highlightsOf: (path, text) => { calls.push([path, text]); return highlightsOf(path, text); },
    log: rec.logger.forSource('vault-tools'),
  };
  return { api: changeHighlights(host), calls, entries: rec.entries };
}
const PLAN = L('one', 'two', 'three');
const markedLines = (view) => marks(view.state).map((m) => m[1]);

test('refresh: every editor of the note gets the marks; another note and an editor without a file get none', async () => {
  const { api } = world((path) => (path === 'VT/Plan.md' ? { lines: [1], removals: [] } : { lines: [], removals: [] }));
  const a = editor(api, 'VT/Plan.md', PLAN);
  const b = editor(api, 'VT/Plan.md', PLAN);
  const other = editor(api, 'VT/Other.md', PLAN);
  const none = editor(api, null, PLAN);
  await tick();
  api.refresh();
  assert.deepEqual([a, b, other, none].map(markedLines), [[1], [1], [], []]);
  for (const v of [a, b, other, none]) v.plugin.destroy();
});

test('an editor that opens later gets the marks without a refresh', async () => {
  const { api } = world(() => ({ lines: [0], removals: [] }));
  const view = editor(api, 'VT/Plan.md', PLAN);
  await tick();
  assert.deepEqual(markedLines(view), [0]);
  view.plugin.destroy();
});

test('a path change (rename) recomputes; the marks of a closed review go on refresh', async () => {
  let open = true;
  const { api, calls } = world((path) => (open && path === 'VT/Roadmap.md' ? { lines: [2], removals: [] } : { lines: [], removals: [] }));
  const view = editor(api, 'VT/Plan.md', PLAN);
  await tick();
  assert.deepEqual(markedLines(view), []);
  view.apply({ effects: setFile.of('VT/Roadmap.md') });
  await tick();
  assert.deepEqual(markedLines(view), [2]);
  assert.equal(calls.at(-1)[0], 'VT/Roadmap.md');
  open = false;
  api.refresh();
  assert.deepEqual(markedLines(view), []);
  view.plugin.destroy();
});

test('a non-user change recomputes; typing does not', async () => {
  const { api, calls } = world(() => ({ lines: [1], removals: [] }));
  const view = editor(api, 'VT/Plan.md', PLAN);
  await tick();
  const before = calls.length;
  view.apply({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' });
  await tick();
  assert.equal(calls.length, before, 'typing only maps the marks');
  view.apply({ changes: { from: 0, insert: 'y' } });
  await tick();
  assert.equal(calls.length, before + 1);
  assert.deepEqual(markedLines(view), [1]);
  assert.equal(calls.at(-1)[1], view.state.doc.toString());
  view.plugin.destroy();
});

test('a host that throws logs the error line once per path, clears the marks and keeps working', async () => {
  let fail = false;
  const { api, entries } = world(() => { if (fail) throw new Error('boom'); return { lines: [1], removals: [] }; });
  const view = editor(api, 'VT/Plan.md', PLAN);
  await tick();
  assert.deepEqual(markedLines(view), [1]);
  fail = true;
  api.refresh();
  api.refresh();
  assert.deepEqual(markedLines(view), []);
  const errors = entries.filter((e) => e.level === 'error');
  assert.equal(errors.length, 1);
  assert.ok(errors[0].text.startsWith('Editor highlights failed: VT/Plan.md'));
  assert.equal(errors[0].source, 'vault-tools');
  fail = false;
  api.refresh();
  assert.deepEqual(markedLines(view), [1]);
  view.plugin.destroy();
  api.refresh();
});

// ── VERIFY-1 fixes (tasks 7.1, 7.2) ──

test('7.1 a vault write that reaches the editor after the review event (userEvent "set") is worked out again', async () => {
  // Obsidian emits the review event first and then puts the write into the open editor with userEvent "set".
  const AFTER = L('one', 'TWO', 'three');
  const { api, calls } = world((_path, text) => (text === AFTER ? { lines: [1], removals: [] } : { lines: [0, 1, 2], removals: [] }));
  const view = editor(api, 'VT/Plan.md', PLAN);
  await tick();
  api.refresh(); // still the old text in the editor
  const before = calls.length;
  view.apply({ changes: { from: 0, to: view.state.doc.length, insert: AFTER }, userEvent: 'set' });
  await tick();
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1)[1], AFTER);
  assert.deepEqual(markedLines(view), [1]);
  // Only the first doc change after a refresh: typing afterwards only maps the marks.
  view.apply({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' });
  await tick();
  assert.equal(calls.length, before + 1);
  view.plugin.destroy();
});

test('7.2 a block over several lines shows the mark of a line after its first, a block widget also of its first (a table in Live Preview)', () => {
  const { blockMarker } = mod;
  const doc = L('text', '| A | B |', '| - | - |', '| 1 | 3 |', 'after');
  let s = withLines(state(doc), { lines: [3], removals: [] });
  const table = { from: s.doc.line(2).from, to: s.doc.line(4).to };
  assert.equal(blockMarker(s, table.from, table.to)?.constructor.name, 'BarMarker');
  assert.equal(blockMarker(s, s.doc.line(1).from, s.doc.line(1).to), null, 'a plain line has only its own start mark');
  assert.equal(blockMarker(s, s.doc.line(5).from, s.doc.line(5).to), null);
  s = withLines(s, { lines: [], removals: [3] });
  const removed = blockMarker(s, table.from, table.to);
  assert.equal(removed?.constructor.name, 'RemovedMarker');
  // A block widget (the gutter asks only widgetMarker for it) shows a mark on its first line too; a widget of no length none.
  s = withLines(state(doc), { lines: [1], removals: [] });
  assert.equal(blockMarker(s, table.from, table.to), null, 'the start mark of a line block is the gutter\'s own');
  assert.equal(blockMarker(s, table.from, table.to, true)?.constructor.name, 'BarMarker');
  assert.equal(blockMarker(s, table.from, table.from, true), null);
  s = withLines(s, { lines: [3], removals: [2] });
  assert.equal(blockMarker(s, table.from, table.to)?.constructor.name, 'BarMarker', 'a bar wins over a removal marker');
});

test('7.2 a block widget the gutter already drew as a line gets no second marker; one it did not gets the mark', () => {
  const { lineMarker, widgetMarker } = mod;
  const doc = L('text', '> [!note]', '> changed', '| A |', '| - |', '| 1 |');
  const s = withLines(state(doc), { lines: [2, 5], removals: [] });
  const callout = { from: s.doc.line(2).from, to: s.doc.line(3).to };
  const table = { from: s.doc.line(4).from, to: s.doc.line(6).to };
  const view = { state: s };
  // Obsidian's CodeMirror: a block widget of its own is drawn as a line, then asked as a widget.
  assert.equal(lineMarker(view, callout, [])?.constructor.name, 'BarMarker');
  assert.equal(widgetMarker(view, callout), null);
  // A widget that shares its line block with the next line is only asked as a widget.
  lineMarker(view, { from: table.to, to: table.to }, []);
  assert.equal(widgetMarker(view, table)?.constructor.name, 'BarMarker');
  assert.equal(lineMarker(view, { from: s.doc.line(1).from, to: s.doc.line(1).to }, []), null);
});
