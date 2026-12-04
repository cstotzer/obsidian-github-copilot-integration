// What the agent reads when a vault tool refuses or fails (note-link-guidance,
// design.md Decision 3): a note is named by its full-folder link, a folder by
// its path, and no result or refusal shows `.md` for a note, except the
// Markdown-only refusal. One case per row of the Decision 3 table that has no
// test of its own elsewhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const results = loadSource('core/vault-tools/results.ts');

test('note not found, is a note, read failed, write failed and note changed name the note by its link', () => {
  assert.equal(results.noteNotFound('Projects/Missing.md').forModel, 'Note not found: [[Projects/Missing]]. Use vault_list_folder or vault_search_notes to find it.');
  assert.equal(results.isANote('Projects/Plan.md').forModel, '[[Projects/Plan]] is a note; use vault_read_note.');
  assert.equal(results.readFailed('Projects/Plan.md').forModel, 'Reading [[Projects/Plan]] failed inside the plugin. Tell the user; do not retry.');
  assert.equal(results.writeFailed('Projects/Plan.md').forModel, 'Writing [[Projects/Plan]] failed inside the plugin; nothing may have been written. Tell the user; do not retry.');
  assert.equal(results.noteChanged('Projects/Plan.md').forModel,
    'Not a user decision: the plugin refused this call because [[Projects/Plan]] changed after the change was proposed, so nothing was written. Read the note again and propose the change again.');
});

test('a folder keeps its path: folder not found and is a folder', () => {
  assert.equal(results.folderNotFound('Projects/Gone').forModel, 'Folder not found: Projects/Gone. Use vault_list_folder on its parent to see what is there.');
  assert.equal(results.isAFolder('Projects').forModel, '`Projects` is a folder; use vault_list_folder.');
});

test('heading not found names the note by its link; the link as written stays as written', () => {
  const result = results.headingNotFound('Projects/Plan.md', '[[Plan#Budget]]', [{ text: 'Goals', level: 2 }]);
  assert.equal(result.forModel, 'Heading not found in [[Projects/Plan]]: [[Plan#Budget]]. Its headings: ## Goals');
});

test('link outside the scope: the link without backticks, the notes inside as links, "Call again with one of these links"', () => {
  assert.equal(results.linkOutsideScope('[[Diary]]', ['Projects'], [], 0).forModel,
    'Not a user decision: the plugin refused this call because [[Diary]] names a note outside the folders the user allows: `Projects`.');
  assert.equal(results.linkOutsideScope('[[Diary]]', ['Projects'], ['Projects/Diary.md', 'Projects/Work/Diary.md'], 3).forModel,
    'Not a user decision: the plugin refused this call because [[Diary]] names a note outside the folders the user allows: `Projects`. '
    + 'Notes of that name inside them: [[Projects/Diary]], [[Projects/Work/Diary]] and 3 more. Call again with one of these links.');
});

test('link, other rule: the link without backticks', () => {
  assert.equal(results.linkOtherRule('config', '[[X]]').forModel, 'Not a user decision: the plugin refused this call because [[X]] names a file the vault tools may not reach.');
});

test('a link to nothing and a block link echo what the agent wrote', () => {
  assert.equal(results.linkNotFound('[[Missing]]').forModel, 'No note found for [[Missing]]. Use vault_search_notes or vault_list_folder to find it.');
  assert.equal(results.linkIsBlock('[[Plan]]').forModel, 'Block links (`#^id`) are not supported; read [[Plan]] without the block.');
});

test('a note whose path a wikilink cannot carry keeps its backticked path in a result', () => {
  assert.equal(results.noteNotFound('Code/C#.md').forModel, 'Note not found: `Code/C#.md`. Use vault_list_folder or vault_search_notes to find it.');
  assert.equal(results.isANote('Notes/[[draft]].md').forModel, '`Notes/[[draft]].md` is a note; use vault_read_note.');
});
