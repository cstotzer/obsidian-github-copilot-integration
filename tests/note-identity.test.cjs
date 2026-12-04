// The note identity formatter (note-link-display, design.md Decisions 2 and 3):
// canonical link, shortest unique label, subpaths, and the lazily rebuilt index.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { NoteNameIndex, isNotePath } = loadSource('core/notes/note-identity.ts');

function index(paths) {
  const { logger, entries } = recordingLogger();
  const list = [...paths];
  let reads = 0;
  const idx = new NoteNameIndex(() => { reads++; return list; }, logger.forSource('chat-session'));
  return { idx, list, entries, reads: () => reads };
}
const label = (idx, path) => idx.identity(path).label;

test('isNotePath: .md in any case', () => {
  assert.equal(isNotePath('A/Plan.md'), true);
  assert.equal(isNotePath('A/Plan.MD'), true);
  assert.equal(isNotePath('A/photo.png'), false);
  assert.equal(isNotePath('A/Plan.md.png'), false);
});

test('a unique name is its file name; the link is the full path without .md', () => {
  const { idx } = index(['Projects/Plan.md', 'Ideas.md']);
  assert.deepEqual(idx.identity('Projects/Plan.md'), { link: 'Projects/Plan', label: 'Plan' });
  assert.deepEqual(idx.identity('Ideas.md'), { link: 'Ideas', label: 'Ideas' });
});

test('two same-named notes get one folder part each', () => {
  const { idx } = index(['NLD/A/Twin.md', 'NLD/B/Twin.md', 'Other.md']);
  assert.equal(label(idx, 'NLD/A/Twin.md'), 'A/Twin');
  assert.equal(label(idx, 'NLD/B/Twin.md'), 'B/Twin');
  assert.equal(idx.identity('NLD/A/Twin.md').link, 'NLD/A/Twin');
});

test('three levels deep, two folder parts when one is not enough', () => {
  const { idx } = index(['A/X/Plan.md', 'B/X/Plan.md', 'C/Plan.md']);
  assert.equal(label(idx, 'A/X/Plan.md'), 'A/X/Plan');
  assert.equal(label(idx, 'B/X/Plan.md'), 'B/X/Plan');
  assert.equal(label(idx, 'C/Plan.md'), 'C/Plan');
});

test('a case-insensitive clash counts as the same name', () => {
  const { idx } = index(['A/Plan.md', 'B/plan.md']);
  assert.equal(label(idx, 'A/Plan.md'), 'A/Plan');
  assert.equal(label(idx, 'B/plan.md'), 'B/plan');
});

test('a note not in the index (a new note) is unique against the vault as it is', () => {
  const { idx } = index(['A/Plan.md', 'Ideas.md']);
  assert.equal(label(idx, 'B/New.md'), 'New');
  assert.equal(label(idx, 'B/Plan.md'), 'B/Plan');
  assert.equal(label(idx, 'Plan.md'), 'Plan');
});

test('a root note next to a deeper note of the same name shows its name; the deeper one its folder', () => {
  const { idx } = index(['Plan.md', 'Archive/Plan.md']);
  assert.equal(label(idx, 'Plan.md'), 'Plan');
  assert.equal(label(idx, 'Archive/Plan.md'), 'Archive/Plan');
  assert.equal(idx.identity('Plan.md').link, 'Plan');
});

test('.MD extension is stripped; names with dots keep them', () => {
  const { idx } = index(['Journal/2026.12.04.md', 'Shout.MD']);
  assert.deepEqual(idx.identity('Shout.MD'), { link: 'Shout', label: 'Shout' });
  assert.deepEqual(idx.identity('Journal/2026.12.04.md'), { link: 'Journal/2026.12.04', label: '2026.12.04' });
});

test('a subpath: heading and block', () => {
  const { idx } = index(['Projects/Plan.md']);
  assert.deepEqual(idx.identity('Projects/Plan.md', '#Goals'), { link: 'Projects/Plan#Goals', label: 'Plan > Goals' });
  assert.deepEqual(idx.identity('Projects/Plan.md', 'Goals'), { link: 'Projects/Plan#Goals', label: 'Plan > Goals' });
  assert.deepEqual(idx.identity('Projects/Plan.md', '#^abc'), { link: 'Projects/Plan#^abc', label: 'Plan > ^abc' });
});

test('has: case-insensitive, notes only, as of the last rebuild', () => {
  const { idx, list } = index(['A/Plan.md']);
  assert.equal(idx.has('A/Plan.md'), true);
  assert.equal(idx.has('a/plan.md'), true);
  assert.equal(idx.has('A/Gone.md'), false);
  list.push('A/Gone.md');
  assert.equal(idx.has('A/Gone.md'), false, 'stale until invalidated');
  idx.invalidate();
  assert.equal(idx.has('A/Gone.md'), true);
});

test('one rebuild for many lookups, one more after invalidate(); the log line holds only the count', () => {
  const { idx, entries, reads } = index(['A/Plan.md', 'B/Plan.md', 'Ideas.md']);
  for (let i = 0; i < 20; i++) idx.identity('A/Plan.md');
  idx.has('Ideas.md');
  assert.equal(reads(), 1);
  assert.deepEqual(entries.map((e) => [e.level, e.source, e.text]), [['debug', 'chat-session', 'Note name index rebuilt {"notes":3}']]);
  assert.ok(!JSON.stringify(entries).includes('Plan'), 'no paths in the log');
  idx.invalidate();
  idx.invalidate();
  idx.identity('A/Plan.md');
  assert.equal(reads(), 2);
  assert.equal(entries.length, 2);
});

test('pathsIgnoringCase: the real-case paths of the notes that match without case; two notes that differ only by case both show (note-link-replies)', () => {
  const { idx } = index(['Projects/Plan.md', 'Notes/Plan.md', 'Notes/plan.md', 'photo.png']);
  assert.deepEqual(idx.pathsIgnoringCase('projects/PLAN.md'), ['Projects/Plan.md']);
  assert.deepEqual(idx.pathsIgnoringCase('Projects/Plan').sort(), ['Projects/Plan.md']);
  assert.deepEqual(idx.pathsIgnoringCase('notes/plan.md').sort(), ['Notes/Plan.md', 'Notes/plan.md']);
  assert.deepEqual(idx.pathsIgnoringCase('Nope.md'), []);
  // has() and labels are as before: the two collapse there.
  assert.equal(idx.has('NOTES/PLAN.md'), true);
});

test('pathsIgnoringCase: follows invalidate() together with has() and the labels', () => {
  const { idx, list } = index(['A/Plan.md']);
  assert.deepEqual(idx.pathsIgnoringCase('a/plan.md'), ['A/Plan.md']);
  list.push('a/plan.md');
  idx.invalidate();
  assert.deepEqual(idx.pathsIgnoringCase('A/Plan.md').sort(), ['A/Plan.md', 'a/plan.md']);
  list.length = 0;
  idx.invalidate();
  assert.deepEqual(idx.pathsIgnoringCase('A/Plan.md'), []);
  assert.equal(idx.has('A/Plan.md'), false);
});
