// The wikilink finder and tool paths in core (note-links, design.md Decisions
// 4 and 6): which parts of a user's plain text are wikilinks or code spans,
// and which vault paths a tool path may name. Nothing resolves here.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { findWikilinks, vaultPathCandidates, isExternalHref, inputLabel, inputNoteLinks } = loadSource('core/chat/note-links.ts');

const text = (t) => ({ kind: 'text', text: t });
const link = (linktext, display, raw, embed = false) => ({ kind: 'link', embed, linktext, display, raw });
const code = (raw) => ({ kind: 'code', raw });
const joined = (segs) => segs.map((s) => (s.kind === 'text' ? s.text : s.raw)).join('');

// ── findWikilinks ─────────────────────────────────────────────────────────────

test('findWikilinks: a wikilink between text', () => {
  assert.deepEqual(findWikilinks('See [[Plan]] now'), [text('See '), link('Plan', 'Plan', '[[Plan]]'), text(' now')]);
});

test('findWikilinks: an alias shows the alias and links the note', () => {
  assert.deepEqual(findWikilinks('[[Projects/Plan|the plan]]'), [link('Projects/Plan', 'the plan', '[[Projects/Plan|the plan]]')]);
});

test('findWikilinks: a heading and a block keep their subpath in the link text and show it as Obsidian does', () => {
  assert.deepEqual(findWikilinks('[[Note#Heading]]'), [link('Note#Heading', 'Note > Heading', '[[Note#Heading]]')]);
  assert.deepEqual(findWikilinks('[[Note#^abc123]]'), [link('Note#^abc123', 'Note > ^abc123', '[[Note#^abc123]]')]);
});

test('findWikilinks: an embed is a link with embed set', () => {
  assert.deepEqual(findWikilinks('![[Plan]]'), [link('Plan', 'Plan', '![[Plan]]', true)]);
  assert.deepEqual(findWikilinks('a ![[Plan|p]]'), [text('a '), link('Plan', 'p', '![[Plan|p]]', true)]);
});

test('findWikilinks: an empty [[]] and a blank link text stay text', () => {
  assert.deepEqual(findWikilinks('a [[]] b'), [text('a [[]] b')]);
  assert.deepEqual(findWikilinks('a [[  ]] b'), [text('a [[  ]] b')]);
});

test('findWikilinks: code spans with one and two backticks; a wikilink inside stays code', () => {
  assert.deepEqual(findWikilinks('Type `[[Plan]]` to link'), [text('Type '), code('`[[Plan]]`'), text(' to link')]);
  assert.deepEqual(findWikilinks('a ``x ` [[P]]`` b'), [text('a '), code('``x ` [[P]]``'), text(' b')]);
});

test('findWikilinks: an unclosed backtick is text, and links after it are still found', () => {
  assert.deepEqual(findWikilinks('a ` b [[Plan]]'), [text('a ` b '), link('Plan', 'Plan', '[[Plan]]')]);
});

test('findWikilinks: Markdown link syntax stays text', () => {
  assert.deepEqual(findWikilinks('[x](Plan.md) and [y](<Folder/My Note.md>)'), [text('[x](Plan.md) and [y](<Folder/My Note.md>)')]);
});

test('findWikilinks: mixed text; the segments\' raw text joins back to the input', () => {
  const input = 'Read [[Plan|it]], then `[[Code]]`, ![[Img]] and [x](a.md). *ok* `open';
  const segs = findWikilinks(input);
  assert.deepEqual(segs, [
    text('Read '),
    link('Plan', 'it', '[[Plan|it]]'),
    text(', then '),
    code('`[[Code]]`'),
    text(', '),
    link('Img', 'Img', '![[Img]]', true),
    text(' and [x](a.md). *ok* `open'),
  ]);
  assert.equal(joined(segs), input);
  for (const s of ['', 'plain', '[[a]][[b]]', '``', 'x [[a|]] y', '[[a\nb]]']) assert.equal(joined(findWikilinks(s)), s, JSON.stringify(s));
});

// ── vaultPathCandidates ───────────────────────────────────────────────────────

test('vaultPathCandidates: a vault-relative path as is, plus .md when it has no extension', () => {
  assert.deepEqual(vaultPathCandidates('Projects/Plan', null, 'other'), ['Projects/Plan', 'Projects/Plan.md']);
  assert.deepEqual(vaultPathCandidates('Projects/Plan.md', null, 'other'), ['Projects/Plan.md']);
  assert.deepEqual(vaultPathCandidates('./Projects//Plan.md', null, 'other'), ['Projects/Plan.md']);
  assert.deepEqual(vaultPathCandidates('../Plan.md', null, 'other'), [], 'no path out of the vault');
  assert.deepEqual(vaultPathCandidates('   ', null, 'other'), []);
});

test('vaultPathCandidates: an absolute / path inside the base path is stripped; outside gives none', () => {
  assert.deepEqual(vaultPathCandidates('/Users/me/Vault/Projects/Plan.md', '/Users/me/Vault', 'other'), ['Projects/Plan.md']);
  assert.deepEqual(vaultPathCandidates('/Users/me/Vault/Projects/Plan', '/Users/me/Vault/', 'other'), ['Projects/Plan', 'Projects/Plan.md']);
  assert.deepEqual(vaultPathCandidates('/Users/me/Other/Plan.md', '/Users/me/Vault', 'other'), []);
  assert.deepEqual(vaultPathCandidates('/Users/me/VaultX/Plan.md', '/Users/me/Vault', 'other'), [], 'a prefix of a folder name is not inside');
  assert.deepEqual(vaultPathCandidates('/Users/me/vault/Plan.md', '/Users/me/Vault', 'other'), [], 'exact case outside Windows');
});

test('vaultPathCandidates: Windows paths compare without case and accept \\', () => {
  assert.deepEqual(vaultPathCandidates('C:\\Vault\\Notes\\a.md', 'c:\\vault', 'win32'), ['Notes/a.md']);
  assert.deepEqual(vaultPathCandidates('C:/Vault/Notes/a.md', 'C:\\Vault', 'win32'), ['Notes/a.md']);
  assert.deepEqual(vaultPathCandidates('C:\\Vault\\Notes\\a.md', 'c:\\vault', 'other'), []);
  assert.deepEqual(vaultPathCandidates('\\\\server\\share\\Vault\\a.md', '\\\\server\\share\\Vault', 'win32'), ['a.md']);
  assert.deepEqual(vaultPathCandidates('\\\\server\\share\\a.md', 'C:\\Vault', 'win32'), []);
});

test('vaultPathCandidates: without a base path an absolute path gives none', () => {
  assert.deepEqual(vaultPathCandidates('/Users/me/Vault/a.md', null, 'other'), []);
  assert.deepEqual(vaultPathCandidates('C:\\Vault\\a.md', null, 'win32'), []);
});

// ── isExternalHref ────────────────────────────────────────────────────────────

test('isExternalHref: a scheme is external; a vault path or a drive letter is not', () => {
  for (const href of ['https://x', 'http://x', 'obsidian://open', 'mailto:a@b', 'file:///x']) assert.equal(isExternalHref(href), true, href);
  for (const href of ['Folder/Note.md', 'Note', 'C:\\Vault\\a.md', 'C:/Vault/a.md']) assert.equal(isExternalHref(href), false, href);
});

// ── note-link-input-pills 2.1: the chat input's links ──

test('inputLabel: the alias, else the name without folder and .md, plus > Heading', () => {
  assert.equal(inputLabel('Projects/Alpha/Plan', 'Plan'), 'Plan');
  assert.equal(inputLabel('Projects/Alpha/Plan'), 'Plan');
  assert.equal(inputLabel('Projects/Alpha/Plan#Goals'), 'Plan > Goals');
  assert.equal(inputLabel('Projects/Alpha/Plan#Goals', 'Plan > Goals'), 'Plan > Goals');
  assert.equal(inputLabel('Note.md'), 'Note');
  assert.equal(inputLabel('Plan#A#B'), 'Plan > A > B');
  assert.equal(inputLabel('#Goals'), 'Goals');
});

test('inputNoteLinks: labels and offsets', () => {
  const one = inputNoteLinks('Read [[Projects/Alpha/Plan|Plan]] now');
  assert.deepEqual(one, [{ from: 5, to: 33, linktext: 'Projects/Alpha/Plan', label: 'Plan' }]);
  assert.equal(inputNoteLinks('[[Projects/Alpha/Plan]]')[0].label, 'Plan');
  assert.equal(inputNoteLinks('[[Projects/Alpha/Plan#Goals]]')[0].label, 'Plan > Goals');
  assert.equal(inputNoteLinks('[[Projects/Alpha/Plan#Goals|Plan > Goals]]')[0].label, 'Plan > Goals');
  assert.equal(inputNoteLinks('[[Note.md]]')[0].label, 'Note');
  assert.deepEqual(inputNoteLinks('[[A]][[B]]').map((l) => [l.from, l.to, l.label]), [[0, 5, 'A'], [5, 10, 'B']]);
});

test('inputNoteLinks: offsets after a multi-line code span and after an unclosed backtick', () => {
  const t = '`a\nb` [[X]]';
  assert.deepEqual(inputNoteLinks(t).map((l) => [l.from, l.to]), [[6, 11]]);
  const u = 'a ` [[Y]]';
  assert.deepEqual(inputNoteLinks(u).map((l) => [l.from, l.to]), [[4, 9]]);
});

test('inputNoteLinks: a link in backticks and an embed give none', () => {
  assert.deepEqual(inputNoteLinks('`[[Plan]]`'), []);
  assert.deepEqual(inputNoteLinks('![[Plan]]'), []);
});

test('inputNoteLinks: a cut at an edge keeps the link, a cut inside drops it', () => {
  assert.equal(inputNoteLinks('[[Plan]]', [0]).length, 1);
  assert.equal(inputNoteLinks('[[Plan]]', [8]).length, 1);
  assert.equal(inputNoteLinks('[[Plan]]', [3]).length, 0);
  assert.equal(inputNoteLinks('[[Plan]]', [0, 8, 5]).length, 0);
});
