// The scope check of the vault tools (src/core/vault-tools/scope.ts; design.md
// of vault-read-tools, Decision 4): one case per rule, Windows-style paths,
// case, pass-through folders and "every entry invalid".
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { normalizePath } = require('./helpers/fake-vault.cjs');

const { checkPath, effectiveFolders, isOnTheWay } = loadSource('core/vault-tools/scope.ts');

const base = { normalize: normalizePath, configDir: '.obsidian' };
const ctx = (entries = []) => ({ ...base, allowed: effectiveFolders(entries, base) });

const CASES = [
  // [raw, kind, allowed entries, expected: path string | rule]
  [42, 'note', [], 'type'],
  [undefined, 'note', [], 'type'],
  ['   ', 'note', [], 'type'],
  [null, 'folder', [], 'type'],
  ['/etc/hosts', 'note', [], 'absolute'],
  ['\\server\\x.md', 'note', [], 'absolute'],
  ['C:\\x.md', 'note', [], 'absolute'],
  ['c:/x.md', 'note', [], 'absolute'],
  ['~/x.md', 'note', [], 'absolute'],
  ['file:///x.md', 'note', [], 'absolute'],
  ['https://example.com/x.md', 'note', [], 'absolute'],
  ['../secrets.md', 'note', [], 'parent'],
  ['a/../b.md', 'note', [], 'parent'],
  ['./a/../b.md', 'note', [], 'parent'],
  ['a\\..\\b.md', 'note', [], 'parent'],
  ['./a.md', 'note', [], 'parent'],
  ['.obsidian/app.json', 'note', [], 'config'],
  ['.obsidian', 'folder', [], 'config'],
  ['.obsidian\\plugins\\x.md', 'note', [], 'config'],
  ['.trash/old.md', 'note', [], 'trash'],
  ['.trash', 'folder', [], 'trash'],
  ['Attachments/photo.png', 'note', [], 'markdown'],
  ['Projects', 'note', [], 'markdown'],
  ['Journal/2026-12-01.md', 'note', ['Projects'], 'allowed'],
  ['Projects2/x.md', 'note', ['Projects'], 'allowed'],
  ['projects/Plan.md', 'note', ['Projects'], 'allowed'],
  ['Projects/Plan.md', 'note', ['Projects'], 'Projects/Plan.md'],
  ['Projects/2026/Q4.md', 'note', ['Projects'], 'Projects/2026/Q4.md'],
  ['Projects\\Plan.md', 'note', [], 'Projects/Plan.md'],
  ['Projects//Plan.md/', 'note', [], 'Projects/Plan.md'],
  ['Notes/A.MD', 'note', [], 'Notes/A.MD'],
  ['a.obsidian/x.md', 'note', [], 'a.obsidian/x.md'],
  ['', 'folder', [], ''],
  ['VT', 'folder', [], 'VT'],
  ['Projects/x.md', 'note', ['../outside'], 'allowed'],
  ['', 'folder', ['../outside', '.obsidian'], 'allowed'],
];

test('checkPath: one case per rule, first failing rule wins', () => {
  for (const [raw, kind, entries, expected] of CASES) {
    const result = checkPath(raw, kind, ctx(entries));
    const label = `${JSON.stringify(raw)} (${kind}, allowed ${JSON.stringify(entries)})`;
    if (['type', 'absolute', 'parent', 'config', 'trash', 'markdown', 'allowed'].includes(expected)) {
      assert.equal(result.ok, false, label);
      assert.equal(result.rule, expected, label);
    } else {
      assert.equal(result.ok, true, `${label}: ${result.message}`);
      assert.equal(result.path, expected, label);
    }
  }
});

test('checkPath: the messages name the rule for the model', () => {
  const msg = (raw, kind = 'note', entries = []) => checkPath(raw, kind, ctx(entries)).message;
  assert.equal(msg('../x.md'), 'only paths inside the vault are allowed, relative to the vault root');
  assert.equal(msg('/etc/hosts'), 'only paths inside the vault are allowed, relative to the vault root');
  assert.equal(msg('.obsidian/app.json'), 'the config folder `.obsidian` is not available to vault tools');
  assert.equal(msg('.trash/x.md'), '`.trash` is not available to vault tools');
  assert.equal(msg('a.png'), 'vault tools read and write Markdown notes (`.md`) only');
  assert.equal(msg('Journal/x.md', 'note', ['Projects', 'Work/']), '[[Journal/x]] is outside the folders the user allows: `Projects`, `Work`');
  assert.equal(msg('Journal', 'folder', ['Projects']), '`Journal` is outside the folders the user allows: `Projects`', 'a folder stays a path');
  assert.equal(msg('', 'folder', ['Projects']), '`/` is outside the folders the user allows: `Projects`');
  assert.equal(msg('x.md', 'note', ['../outside']), 'no folder is available: every entry in "Allowed folders" is invalid');
  assert.equal(msg(''), 'no vault path was given; give one such as [[Folder/Note]]');
  assert.equal(checkPath(5, 'folder', ctx([])).message, 'no vault path was given; give one such as `Folder/Note.md`', 'a folder: unchanged');
});

test('checkPath: a configurable config folder', () => {
  const custom = { normalize: normalizePath, configDir: '.config-x', allowed: effectiveFolders([], base) };
  assert.equal(checkPath('.config-x/a.md', 'note', custom).rule, 'config');
  assert.equal(checkPath('.obsidian/a.md', 'note', custom).ok, true);
});

test('effectiveFolders: entries normalized; absolute, .., config folder and .trash ignored with a reason', () => {
  const result = effectiveFolders(['Projects/', ' Work\\Notes ', '', '../outside', '/abs', '.obsidian', '.trash/x', 'Projects', 'C:\\x'], base);
  assert.deepEqual(result.folders, ['Projects', 'Work/Notes']);
  assert.deepEqual(result.ignored, [
    { entry: '../outside', reason: 'outside the vault' },
    { entry: '/abs', reason: 'outside the vault' },
    { entry: '.obsidian', reason: 'config folder' },
    { entry: '.trash/x', reason: '.trash' },
    { entry: 'C:\\x', reason: 'outside the vault' },
  ]);
  assert.equal(result.hadEntries, true);
  assert.deepEqual(effectiveFolders(['', '  '], base), { folders: [], ignored: [], hadEntries: false }, 'blank lines are no entries');
});

test('rule 9: every entry invalid means nothing is in scope, not the whole vault', () => {
  const c = ctx(['../outside', '.obsidian']);
  assert.deepEqual(c.allowed.folders, []);
  for (const [raw, kind] of [['Projects/Plan.md', 'note'], ['', 'folder'], ['Projects', 'folder']]) {
    const result = checkPath(raw, kind, c);
    assert.equal(result.ok, false);
    assert.equal(result.rule, 'allowed');
    assert.match(result.message, /every entry in "Allowed folders" is invalid/);
  }
});

test('pass-through: with Projects/Work allowed, the root and Projects are pass-through folders', () => {
  const c = ctx(['Projects/Work']);
  assert.deepEqual(checkPath('', 'folder', c), { ok: true, path: '', access: 'pass-through' });
  assert.deepEqual(checkPath('Projects', 'folder', c), { ok: true, path: 'Projects', access: 'pass-through' });
  assert.deepEqual(checkPath('Projects/Work', 'folder', c), { ok: true, path: 'Projects/Work', access: 'full' });
  assert.deepEqual(checkPath('Projects/Work/Deep', 'folder', c), { ok: true, path: 'Projects/Work/Deep', access: 'full' });
  assert.equal(checkPath('Projects/Other', 'folder', c).rule, 'allowed');
  assert.equal(checkPath('Projects/Plan.md', 'note', c).rule, 'allowed', 'notes in a pass-through folder are outside');
  assert.equal(checkPath('Proj', 'folder', c).rule, 'allowed', 'segment-wise, not a string prefix');
  assert.equal(isOnTheWay('Projects', c.allowed), true);
  assert.equal(isOnTheWay('Projects/Work', c.allowed), true);
  assert.equal(isOnTheWay('Projects/Other', c.allowed), false);
  assert.equal(isOnTheWay('Journal', c.allowed), false);
});
