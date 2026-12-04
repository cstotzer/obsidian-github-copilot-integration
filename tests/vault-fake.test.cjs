// The fake VaultPort (tests/helpers/fake-vault.cjs) used by the vault-tools tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeVault } = require('./helpers/fake-vault.cjs');

test('fake vault: listFolder gives direct subfolders and Markdown notes only, as full paths', () => {
  const vault = fakeVault({
    notes: { 'Top.md': '', 'VT/Plan.md': 'x', 'VT/Deep/A.md': '' },
    files: ['VT/image.png'],
    folders: ['Empty'],
  });
  assert.deepEqual(vault.listFolder(''), { folders: ['VT', 'Empty'], notes: ['Top.md'] });
  assert.deepEqual(vault.listFolder('VT'), { folders: ['VT/Deep'], notes: ['VT/Plan.md'] });
  assert.equal(vault.listFolder('VT/Plan.md'), null);
  assert.equal(vault.listFolder('Missing'), null);
  assert.deepEqual(vault.stat('VT/image.png'), { type: 'file' });
});

test('fake vault: normalize mirrors normalizePath', () => {
  const { normalize } = fakeVault();
  assert.equal(normalize('Projects\\Plan.md'), 'Projects/Plan.md');
  assert.equal(normalize('a//b///c.md'), 'a/b/c.md');
  assert.equal(normalize('/a/'), 'a');
  assert.equal(normalize(''), '/');
  assert.equal(normalize('a\u00A0b.md'), 'a b.md');
  assert.equal(normalize('Cafe\u0301.md'), 'Café.md');
  assert.equal(normalize('./a.md'), './a.md', 'dot segments are kept');
});

test('fake vault: failRead makes readNote throw; reads are counted', async () => {
  const vault = fakeVault({ notes: { 'a.md': 'text' } });
  assert.equal(await vault.readNote('a.md'), 'text');
  vault.failRead = new Error('disk');
  await assert.rejects(vault.readNote('a.md'), /disk/);
  assert.equal(vault.reads.get('a.md'), 2);
});

// ── Write methods (vault-write-tools, task 2.1) ──

test('fake vault: readFresh reads the current text and is counted apart from cached reads', async () => {
  const vault = fakeVault({ notes: { 'a.md': 'text' } });
  assert.equal(await vault.readFresh('a.md'), 'text');
  assert.equal(vault.freshReads, 1);
  assert.equal(vault.readCount, 0);
  await assert.rejects(vault.readFresh('b.md'), /no note/);
  vault.failRead = new Error('disk');
  await assert.rejects(vault.readFresh('a.md'), /disk/);
});

test('fake vault: replaceIfUnchanged writes only over the expected text', async () => {
  const vault = fakeVault({ notes: { 'a.md': 'old' }, folders: ['F'] });
  assert.equal(await vault.replaceIfUnchanged('a.md', 'other', 'new'), 'changed');
  assert.equal(vault.textOf('a.md'), 'old');
  assert.equal(await vault.replaceIfUnchanged('a.md', 'old', 'new'), 'written');
  assert.equal(vault.textOf('a.md'), 'new');
  assert.equal(await vault.replaceIfUnchanged('b.md', 'x', 'y'), 'missing');
  assert.equal(await vault.replaceIfUnchanged('F', 'x', 'y'), 'missing');
  assert.deepEqual(vault.writes, [['replace', 'a.md']]);
});

test('fake vault: createIfAbsent creates parent folders; exists for a path that exists in any case', async () => {
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'x' } });
  assert.equal(await vault.createIfAbsent('VT/Plan.md', 'y'), 'exists');
  assert.equal(await vault.createIfAbsent('vt/plan.md', 'y'), 'exists');
  assert.equal(await vault.createIfAbsent('New/Deep/A.md', 'text'), 'created');
  assert.equal(vault.textOf('New/Deep/A.md'), 'text');
  assert.deepEqual(vault.stat('New/Deep'), { type: 'folder' });
  assert.deepEqual(vault.writes, [['create', 'New/Deep/A.md']]);
});

test('fake vault: failWrite makes both writes throw; setText edits a note in between', async () => {
  const vault = fakeVault({ notes: { 'a.md': 'old' } });
  vault.setText('a.md', 'typed');
  assert.equal(vault.textOf('a.md'), 'typed');
  vault.failWrite = new Error('disk full');
  await assert.rejects(vault.replaceIfUnchanged('a.md', 'typed', 'x'), /disk full/);
  await assert.rejects(vault.createIfAbsent('b.md', 'x'), /disk full/);
  assert.equal(vault.textOf('a.md'), 'typed');
});

test('fake vault: findIgnoringCase finds a note or folder in another case', () => {
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'x' } });
  assert.equal(vault.findIgnoringCase('vt/plan.MD'), 'VT/Plan.md');
  assert.equal(vault.findIgnoringCase('vt'), 'VT');
  assert.equal(vault.findIgnoringCase('VT/Other.md'), null);
});

test('fake vault: trashIfUnchanged removes the note only over the expected text; failWrite throws', async () => {
  const vault = fakeVault({ notes: { 'VT/A.md': 'a' } });
  assert.equal(await vault.trashIfUnchanged('VT/A.md', 'b'), 'changed');
  assert.equal(await vault.trashIfUnchanged('VT/B.md', 'a'), 'missing');
  assert.equal(await vault.trashIfUnchanged('VT/A.md', 'a'), 'trashed');
  assert.equal(vault.stat('VT/A.md'), null);
  assert.deepEqual(vault.writes, [['trash', 'VT/A.md']]);
  vault.setText('VT/C.md', 'c');
  vault.failWrite = new Error('x');
  await assert.rejects(vault.trashIfUnchanged('VT/C.md', 'c'), /x/);
});

// ── Links (note-link-tools 2.1) ──

test('fake vault: resolveLink finds a unique name, a Folder/Note path and a name with .md', () => {
  const vault = fakeVault({ notes: { 'Projects/Plan.md': '', 'Top.md': '' } });
  assert.deepEqual(vault.resolveLink('Plan'), { path: 'Projects/Plan.md', matches: ['Projects/Plan.md'] });
  assert.deepEqual(vault.resolveLink('projects/plan'), { path: 'Projects/Plan.md', matches: ['Projects/Plan.md'] });
  assert.deepEqual(vault.resolveLink('Plan.md'), { path: 'Projects/Plan.md', matches: ['Projects/Plan.md'] });
  assert.deepEqual(vault.resolveLink('Top'), { path: 'Top.md', matches: ['Top.md'] });
  assert.equal(vault.resolveLink('Missing'), null);
  assert.equal(vault.resolveLink('ects/Plan'), null, 'a suffix must start at a folder boundary');
});

test('fake vault: an ambiguous name picks one note and lists every fitting note', () => {
  const vault = fakeVault({ notes: { 'Projects/Plan.md': '', 'Archive/Plan.md': '' }, links: { Plan: 'Projects/Plan.md' } });
  assert.deepEqual(vault.resolveLink('Plan'), { path: 'Projects/Plan.md', matches: ['Archive/Plan.md', 'Projects/Plan.md'] });
  assert.equal(vault.resolveLink('Archive/Plan').path, 'Archive/Plan.md');
  const plain = fakeVault({ notes: { 'Projects/Plan.md': '', 'Archive/Plan.md': '' } });
  assert.equal(plain.resolveLink('Plan').path, 'Archive/Plan.md', 'without links: the shortest path');
});

test('fake vault: a link to a file that is not a note resolves, with no matching note', () => {
  const vault = fakeVault({ notes: { 'A.md': '' }, files: ['Attachments/photo.png'] });
  assert.deepEqual(vault.resolveLink('photo.png'), { path: 'Attachments/photo.png', matches: [] });
});

test('fake vault: linkTextOf is the name, or Folder/Note when two notes share a name', () => {
  const vault = fakeVault({ notes: { 'Projects/Plan.md': '', 'Archive/Plan.md': '', 'Top.md': '', 'A/B/Deep.md': '', 'C/B/Deep.md': '' }, files: ['x/pic.png'] });
  assert.equal(vault.linkTextOf('Top.md'), 'Top');
  assert.equal(vault.linkTextOf('Projects/Plan.md'), 'Projects/Plan');
  assert.equal(vault.linkTextOf('A/B/Deep.md'), 'A/B/Deep');
  const alone = fakeVault({ notes: { 'Projects/Plan.md': '' } });
  assert.equal(alone.linkTextOf('Projects/Plan.md'), 'Plan');
  assert.equal(alone.linkTextOf('Gone/Missing.md'), 'Gone/Missing', 'a missing path: the path without .md');
  assert.equal(vault.linkTextOf('x/pic.png'), 'x/pic.png');
});

test('fake vault: headingSection runs to the next heading of the same or a higher level, or the end', () => {
  const vault = fakeVault({
    notes: { 'P.md': '' },
    headings: { 'P.md': [
      { text: 'Plan', level: 1, line: 1 },
      { text: 'Goals', level: 2, line: 12 },
      { text: 'Detail', level: 3, line: 20 },
      { text: 'Risks', level: 2, line: 31 },
      { text: 'Last', level: 3, line: 40 },
    ] },
  });
  assert.deepEqual(vault.headingSection('P.md', 'Goals'), { startLine: 12, endLine: 30 });
  assert.deepEqual(vault.headingSection('P.md', 'Detail'), { startLine: 20, endLine: 30 });
  assert.deepEqual(vault.headingSection('P.md', 'Last'), { startLine: 40, endLine: null });
  assert.deepEqual(vault.headingSection('P.md', 'Plan'), { startLine: 1, endLine: null });
  assert.equal(vault.headingSection('P.md', 'Budget'), null);
  assert.equal(vault.headingSection('Other.md', 'Goals'), null);
  assert.deepEqual(vault.headingsOf('P.md').map((h) => [h.text, h.level]), [['Plan', 1], ['Goals', 2], ['Detail', 3], ['Risks', 2], ['Last', 3]]);
  assert.deepEqual(vault.headingsOf('Other.md'), []);
});
