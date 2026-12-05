// The editor extension of change-highlights (design.md Decisions 3 to 5): the
// state field and its markers on the real @codemirror/state and view.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EditorState } = require('@codemirror/state');
const { FakeElement } = require('./helpers/fake-dom.cjs');
const { loadSource } = require('./helpers/load-source.cjs');

globalThis.createDiv = (options = {}) => new FakeElement('div', options);

const mod = loadSource('ui/editor/change-highlights.ts');
const { agentLinesField, setAgentLines, agentGutter } = mod;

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
