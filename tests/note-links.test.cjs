// The wikilink finder and tool paths in core (note-links, design.md Decisions
// 4 and 6): which parts of a user's plain text are wikilinks or code spans,
// and which vault paths a tool path may name. Nothing resolves here.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { findWikilinks, vaultPathCandidates, isExternalHref } = loadSource('core/chat/note-links.ts');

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
