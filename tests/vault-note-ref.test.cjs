// Parsing and resolving a note argument (src/core/vault-tools/note-ref.ts;
// note-link-tools design.md Decisions 3, 4 and 8) on the fake vault.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { vaultToolContext } = require('./helpers/vault-tool-context.cjs');

const { parseNoteArg, resolveNoteArg, notePathForDisplay, ambiguityClause } = loadSource('core/vault-tools/note-ref.ts');
const { scopeOf } = loadSource('core/vault-tools/context.ts');

const REFUSAL = 'Not a user decision: the plugin refused this call because';
const TOOL = 'vault_read_note';

const NOTES = {
  'Projects/Plan.md': '# Plan',
  'Code/C#.md': 'c sharp',
  'Notes/[[draft]].md': 'draft',
  'Journal/Diary.md': 'private',
  'Top.md': 'top',
};

function setup(options = {}) {
  const vault = options.vault ?? fakeVault({ notes: NOTES, files: ['Attachments/photo.png'], ...options.fake });
  const t = vaultToolContext({ vault, folders: options.folders ?? [] });
  const scope = scopeOf(t.ctx);
  return { ...t, scope, resolve: (raw) => resolveNoteArg(t.ctx, scope, TOOL, raw) };
}

// ── parseNoteArg (3.1) ───────────────────────────────────────────────────────

function parse(raw, fake) {
  const { vault, scope } = setup({ fake });
  const { checkPath } = loadSource('core/vault-tools/scope.ts');
  const isPath = (text) => {
    if (vault.stat(vault.normalize(text)) !== null) return true;
    const checked = checkPath(text, 'note', scope);
    return !checked.ok && ['absolute', 'parent', 'config', 'trash'].includes(checked.rule);
  };
  return parseNoteArg(raw, isPath);
}

test('parse: a path with a hash or brackets that ends in .md stays a path', () => {
  assert.deepEqual(parse('Code/C#.md'), { kind: 'path', raw: 'Code/C#.md' });
  assert.deepEqual(parse('Notes/[[draft]].md'), { kind: 'path', raw: 'Notes/[[draft]].md' });
  assert.deepEqual(parse('Projects/Plan.MD'), { kind: 'path', raw: 'Projects/Plan.MD' });
});

test('parse: a location the scope refuses stays a path, so today\'s refusals stay word for word', () => {
  for (const raw of ['/etc/hosts', '../x', '.obsidian/app', '.trash/x', 'C:\\x']) {
    assert.deepEqual(parse(raw), { kind: 'path', raw }, raw);
  }
});

test('parse: an existing entry without .md is a path; a name with a heading is a link', () => {
  assert.deepEqual(parse('Attachments/photo.png'), { kind: 'path', raw: 'Attachments/photo.png' });
  assert.deepEqual(parse('Projects'), { kind: 'path', raw: 'Projects' });
  assert.deepEqual(parse('Plan#Goals'), { kind: 'link', linkpath: 'Plan', subpath: { type: 'heading', text: 'Goals' }, written: '[[Plan#Goals]]' });
  assert.deepEqual(parse('Plan'), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
});

test('parse: [[…]] and ![[…]] are links; the display text after | (or \\|) is dropped', () => {
  assert.deepEqual(parse('[[Plan]]'), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
  assert.deepEqual(parse('![[Plan]]'), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
  assert.deepEqual(parse('[[Plan|the plan]]'), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
  assert.deepEqual(parse('[[Plan\\|the plan]]'), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
  assert.deepEqual(parse('[[Plan#Goals|goals]]'), { kind: 'link', linkpath: 'Plan', subpath: { type: 'heading', text: 'Goals' }, written: '[[Plan#Goals]]' });
  assert.deepEqual(parse('[[Folder/Plan#A]]'), { kind: 'link', linkpath: 'Folder/Plan', subpath: { type: 'heading', text: 'A' }, written: '[[Folder/Plan#A]]' });
  assert.deepEqual(parse('  [[ Plan ]]  '), { kind: 'link', linkpath: 'Plan', subpath: null, written: '[[Plan]]' });
});

test('parse: a nested heading keeps everything after the first #; a block link is a block', () => {
  assert.deepEqual(parse('[[Plan#A#B]]').subpath, { type: 'heading', text: 'A#B' });
  assert.deepEqual(parse('[[Plan#^abc]]'), { kind: 'link', linkpath: 'Plan', subpath: { type: 'block' }, written: '[[Plan#^abc]]' });
  assert.equal(parse('[[Plan#]]').subpath, null, 'an empty heading is no heading');
});

test('parse: a link without a note name is invalid', () => {
  for (const raw of ['[[#Goals]]', '[[]]', '[[|text]]', '[[ ]]']) assert.deepEqual(parse(raw), { kind: 'invalid' }, raw);
});

// ── resolveNoteArg (3.2) ─────────────────────────────────────────────────────

test('resolve: a path goes through the scope as before, with its warn line', () => {
  const { resolve, entries } = setup();
  assert.deepEqual(resolve('Projects/Plan.md'), { ok: true, path: 'Projects/Plan.md' });
  const refused = resolve('.obsidian/app.json');
  assert.equal(refused.ok, false);
  assert.equal(refused.result.reason, 'refused: config');
  assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => e.text), ['Path refused (config): vault_read_note .obsidian/app.json']);
});

test('resolve: a link to a unique note resolves, with a debug line naming the note part only', () => {
  const { resolve, entries } = setup();
  const result = resolve('[[Plan#Salary review|my text]]');
  assert.equal(result.ok, true);
  assert.equal(result.path, 'Projects/Plan.md');
  assert.deepEqual(result.link, { written: '[[Plan#Salary review]]', name: '[[Plan]]', subpath: { type: 'heading', text: 'Salary review' }, others: [], fits: 1 });
  assert.deepEqual(entries.map((e) => [e.level, e.source, e.text]), [['debug', 'vault-tools', 'Link resolved: vault_read_note [[Plan#…]] → Projects/Plan.md']]);
  const plain = resolve('Plan');
  assert.equal(plain.path, 'Projects/Plan.md');
  assert.equal(entries.at(-1).text, 'Link resolved: vault_read_note [[Plan]] → Projects/Plan.md');
});

test('resolve: no log line holds the heading or the display text', () => {
  const { resolve, logText } = setup();
  resolve('[[Plan#Salary review|my text]]');
  resolve('[[Missing#Salary review|my text]]');
  assert.ok(!/Salary review|my text/.test(logText()), logText());
});

test('resolve: a link to nothing fails "No note found for [[X]]", with the debug lines', () => {
  const { resolve, entries } = setup();
  const result = resolve('[[Missing]]');
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'not-found');
  assert.equal(result.result.forModel, 'No note found for [[Missing]]. Use vault_search_notes or vault_list_folder to find it.');
  assert.equal(result.result.reason, 'not found');
  assert.ok(!result.result.forModel.startsWith('Not a user decision'));
  assert.deepEqual(entries.map((e) => [e.level, e.text]), [['debug', 'Link not resolved: vault_read_note [[Missing]]'], ['debug', 'vault_read_note: not found']]);
});

test('resolve: an empty link name is invalid arguments', () => {
  const { resolve } = setup();
  const result = resolve('[[#Goals]]');
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'invalid');
  assert.equal(result.result.reason, 'invalid arguments');
  assert.match(result.result.forModel, /a link needs a note name, e\.g\. `\[\[Plan\]\]`/);
});

test('resolve: a link to a note outside "Allowed folders" is refused without naming the path, with the warn line naming both', () => {
  const { resolve, entries } = setup({ folders: ['Projects'] });
  const result = resolve('[[Diary]]');
  assert.equal(result.ok, false);
  assert.equal(result.kind, 'refused');
  assert.equal(result.result.reason, 'refused: allowed');
  assert.equal(result.result.forModel, `${REFUSAL} [[Diary]] names a note outside the folders the user allows: \`Projects\`.`);
  assert.ok(!result.result.forModel.includes('Journal/Diary.md'));
  assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => e.text), ['Path refused (allowed): vault_read_note [[Diary]] → Journal/Diary.md']);
});

test('resolve: a note of the same name inside the scope is named, not used (no fallback)', () => {
  const vault = fakeVault({ notes: { 'Journal/Diary.md': 'a', 'Projects/Diary.md': 'b' }, links: { Diary: 'Journal/Diary.md' } });
  const { resolve } = setup({ vault, folders: ['Projects'] });
  const result = resolve('[[Diary]]');
  assert.equal(result.ok, false);
  assert.equal(result.result.forModel, `${REFUSAL} [[Diary]] names a note outside the folders the user allows: \`Projects\`. Notes of that name inside them: [[Projects/Diary]]. Call again with one of these links.`);
  assert.ok(!result.result.forModel.includes('Journal/Diary.md'));
  assert.equal(vault.readCount, 0, 'nothing is read');
});

test('resolve: at most 5 in-scope notes of the same name are named, then "and N more"', () => {
  const notes = { 'Out/Diary.md': '' };
  for (let i = 1; i <= 7; i++) notes[`Projects/D${i}/Diary.md`] = '';
  const vault = fakeVault({ notes, links: { Diary: 'Out/Diary.md' } });
  const { resolve } = setup({ vault, folders: ['Projects'] });
  const message = resolve('[[Diary]]').result.forModel;
  assert.match(message, /Notes of that name inside them: (\[\[Projects\/D\d\/Diary\]\], ){4}\[\[Projects\/D\d\/Diary\]\] and 2 more\. Call again/);
});

test('resolve: a link to a file that is not a note is refused as not Markdown', () => {
  const { resolve } = setup();
  const result = resolve('[[photo.png]]');
  assert.equal(result.ok, false);
  assert.equal(result.result.reason, 'refused: markdown');
  assert.match(result.result.forModel, /vault tools read and write Markdown notes/);
  assert.ok(result.result.forModel.startsWith(REFUSAL));
});

test('resolve: an ambiguous name counts only notes inside the scope', () => {
  const vault = fakeVault({ notes: { 'Projects/Plan.md': '', 'Archive/Plan.md': '', 'Projects/Sub/Plan.md': '' }, links: { Plan: 'Projects/Plan.md' } });
  const open = setup({ vault });
  const all = open.resolve('[[Plan]]');
  assert.equal(all.link.fits, 3);
  assert.deepEqual(all.link.others, ['Archive/Plan.md', 'Projects/Sub/Plan.md']);
  assert.equal(open.entries.at(-1).text, 'Link resolved: vault_read_note [[Plan]] → Projects/Plan.md (3 notes fit)');
  const scoped = setup({ vault, folders: ['Projects'] });
  const inScope = scoped.resolve('[[Plan]]');
  assert.equal(inScope.link.fits, 2);
  assert.deepEqual(inScope.link.others, ['Projects/Sub/Plan.md']);
  assert.ok(!JSON.stringify(inScope).includes('Archive'));
  assert.equal(scoped.entries.at(-1).text, 'Link resolved: vault_read_note [[Plan]] → Projects/Plan.md (2 notes fit)');
  const only = setup({ vault: fakeVault({ notes: { 'Projects/Plan.md': '', 'Archive/Plan.md': '' }, links: { Plan: 'Projects/Plan.md' } }), folders: ['Projects'] }).resolve('[[Plan]]');
  assert.equal(only.link.fits, 1);
  assert.equal(ambiguityClause(only.link), '');
});

test('ambiguityClause names the link, the count, the note used and the others', () => {
  assert.equal(
    ambiguityClause({ written: '[[Plan]]', name: '[[Plan]]', subpath: null, others: ['Archive/Plan.md'], fits: 2 }),
    '[[Plan]] fits 2 notes; this is the one Obsidian opens; others: [[Archive/Plan]]',
  );
  assert.equal(ambiguityClause(undefined), '');
});

test('notePathForDisplay: the resolved path in scope; the argument as written otherwise', () => {
  const { vault, scope } = setup({ folders: ['Projects'] });
  assert.equal(notePathForDisplay(vault, scope, '[[Plan]]'), 'Projects/Plan.md');
  assert.equal(notePathForDisplay(vault, scope, 'Plan#Goals'), 'Projects/Plan.md');
  assert.equal(notePathForDisplay(vault, scope, '[[Diary]]'), '[[Diary]]', 'out of scope: never the resolved path');
  assert.equal(notePathForDisplay(vault, scope, '[[photo.png]]'), '[[photo.png]]');
  assert.equal(notePathForDisplay(vault, scope, '[[Missing]]'), '[[Missing]]');
  assert.equal(notePathForDisplay(vault, scope, '[[#x]]'), '[[#x]]');
  assert.equal(notePathForDisplay(vault, scope, 'Projects/Plan.md'), 'Projects/Plan.md');
  assert.equal(notePathForDisplay(vault, scope, '.obsidian/app.json'), '.obsidian/app.json');
});

test('notePathForDisplay writes no log line', () => {
  const { vault, scope, entries } = setup({ folders: ['Projects'] });
  notePathForDisplay(vault, scope, '[[Diary]]');
  notePathForDisplay(vault, scope, '[[Plan]]');
  assert.deepEqual(entries, []);
});
