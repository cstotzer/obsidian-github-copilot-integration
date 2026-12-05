// The agent's lines in the note as it is now (change-highlights design.md
// Decision 1): src/core/vault-tools/highlights.ts, pure.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { highlightLines } = loadSource('core/vault-tools/highlights.ts');

const L = (...lines) => lines.join('\n');
const part = (before, after) => ({ before, after });
const marks = (parts, current) => highlightLines(parts, current);

test('a changed line is marked', () => {
  const before = L('a', 'b', 'c');
  const after = L('a', 'B', 'c');
  assert.deepEqual(marks([part(before, after)], after), { lines: [1], removals: [] });
});

test('an added block is marked line by line', () => {
  const before = L('a', 'b');
  const after = L('a', 'x', 'y', 'z', 'b');
  assert.deepEqual(marks([part(before, after)], after), { lines: [1, 2, 3], removals: [] });
});

test('a pure removal in the middle is a removal point, no bars', () => {
  const before = L('Goals', 'x', 'y', 'Risks');
  const after = L('Goals', 'Risks');
  assert.deepEqual(marks([part(before, after)], after), { lines: [], removals: [1] });
});

test('a pure removal at the end points at the line count of the note', () => {
  const before = L('a', 'b', 'c', 'd');
  const after = L('a');
  assert.deepEqual(marks([part(before, after)], after), { lines: [], removals: [1] });
});

test('a replacement has bars and no removal point', () => {
  const before = L('a', 'b', 'c', 'd');
  const after = L('a', 'X', 'd');
  assert.deepEqual(marks([part(before, after)], after), { lines: [1], removals: [] });
});

test('a user line added next to, above and inside an agent chunk is not marked', () => {
  const before = L('a', 'b', 'c');
  const after = L('a', 'N1', 'N2', 'N3', 'c');
  assert.deepEqual(marks([part(before, after)], L('a', 'N1', 'N2', 'N3', 'c')).lines, [1, 2, 3]);
  assert.deepEqual(marks([part(before, after)], L('a', 'N1', 'N2', 'N3', 'mine', 'c')).lines, [1, 2, 3], 'below');
  assert.deepEqual(marks([part(before, after)], L('mine', 'a', 'N1', 'N2', 'N3', 'c')).lines, [2, 3, 4], 'above');
  assert.deepEqual(marks([part(before, after)], L('a', 'N1', 'N2', 'mine', 'N3', 'c')).lines, [1, 2, 4], 'inside');
});

test('an agent line the user edited keeps its bar', () => {
  const before = L('a', 'Status: draft', 'c');
  const after = L('a', 'Status: final', 'c');
  assert.deepEqual(marks([part(before, after)], L('a', 'Status: final (checked)', 'c')).lines, [1]);
});

test('two parts with a user line typed between them: the user line is unmarked, both parts\' lines are marked', () => {
  const base = L('a', 'b', 'c', 'd', 'e');
  const one = L('a', 'B', 'c', 'd', 'e');
  const two = L('a', 'B', 'mine', 'c', 'd', 'E');
  assert.deepEqual(marks([part(base, one), part(L('a', 'B', 'mine', 'c', 'd', 'e'), two)], two).lines, [1, 5]);
});

test('a later part that rewrites an earlier part\'s line keeps one bar there', () => {
  const base = L('a', 'b', 'c');
  const one = L('a', 'B', 'c');
  const two = L('a', 'BB', 'c');
  assert.deepEqual(marks([part(base, one), part(one, two)], two), { lines: [1], removals: [] });
});

test('a part without before (a created note) marks nothing; so does an empty note', () => {
  assert.deepEqual(marks([part(null, L('a', 'b'))], L('a', 'b')), { lines: [], removals: [] });
  assert.deepEqual(marks([part(null, '')], ''), { lines: [], removals: [] });
  assert.deepEqual(marks([], ''), { lines: [], removals: [] });
});

test('Windows line endings: lines keep their "\\r"', () => {
  const before = 'a\r\nb\r\nc\r\n';
  const after = 'a\r\nB\r\nc\r\n';
  assert.deepEqual(marks([part(before, after)], after), { lines: [1], removals: [] });
});

test('lines are clamped to the note as it is now', () => {
  const before = L('a', 'b', 'c');
  const after = L('a', 'b', 'c', 'd', 'e');
  const current = L('a');
  const result = marks([part(before, after)], current);
  assert.ok(result.lines.every((n) => n >= 0 && n < 1));
  assert.ok(result.removals.every((n) => n >= 0 && n <= 1));
});
