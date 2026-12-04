// The notes that tell the agent about an undo (src/core/vault-tools/undo-notes.ts):
// vault-undo design.md, Decision 7, task 3.3. Bound by tool call id to a
// conversation, queued per conversation in undo order, taken once.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { UndoNotes, undoNoteText, UNDO_NOTE_BINDINGS_CAP } = loadSource('core/vault-tools/undo-notes.ts');

const EDIT_LINE = (path) => `- The user undid your vault_edit_note of [[${path.replace(/\.md$/, '')}]]. The note is back to its text from before your edit. Read it again before you rely on its content.`;
const CREATE_LINE = (path) => `- The user undid your vault_create_note of [[${path.replace(/\.md$/, '')}]]. The note you created is in the trash and no longer in the vault. Check the vault again before you rely on it.`;
const HEAD = '[Copilot Agents plugin note, not written by the user]';
const TAIL = '[End of plugin note]';

const edit = (id, path, extra = {}) => ({ id, tool: 'vault_edit_note', path, before: 'secret before', after: 'secret after', at: 1, state: 'undone', ...extra });
const create = (id, path) => ({ id, tool: 'vault_create_note', path, before: null, after: 'secret created', at: 1, state: 'undone' });

function setup({ exists = () => true } = {}) {
  const { logger, entries } = recordingLogger();
  const notes = new UndoNotes({ log: logger.forSource('vault-tools'), conversationExists: exists });
  return { notes, entries, debug: () => entries.filter((e) => e.level === 'debug').map((e) => `${e.source} ${e.text}`) };
}

test('the note text: a marked block, one line per undo, edit and create wording, the note as its link and the tool only', () => {
  assert.equal(undoNoteText([edit('a', 'Animals/Sloths.md'), create('b', 'Projects/Ideas.md')]),
    [HEAD, EDIT_LINE('Animals/Sloths.md'), CREATE_LINE('Projects/Ideas.md'), TAIL].join('\n'));
});

test('a bound write\'s undo is queued for its conversation; take returns the block once and clears it', () => {
  const { notes, debug } = setup();
  notes.bind('c1', 't1');
  notes.queue(edit('c1', 'VT/Plan.md'));
  assert.equal(notes.take('t1'), [HEAD, EDIT_LINE('VT/Plan.md'), TAIL].join('\n'));
  assert.equal(notes.take('t1'), null);
  assert.deepEqual(debug(), [
    'vault-tools Undo note queued {"conversation":"t1","path":"VT/Plan.md"}',
    'vault-tools Undo notes sent {"conversation":"t1","count":1}',
  ]);
});

test('two undos give one block with two lines in undo order; another conversation keeps its own', () => {
  const { notes } = setup();
  notes.bind('a', 't1');
  notes.bind('b', 't1');
  notes.bind('x', 't2');
  notes.queue(edit('b', 'B.md'));
  notes.queue(create('x', 'X.md'));
  notes.queue(edit('a', 'A.md'));
  assert.equal(notes.take('t1'), [HEAD, EDIT_LINE('B.md'), EDIT_LINE('A.md'), TAIL].join('\n'));
  assert.equal(notes.take('t2'), [HEAD, CREATE_LINE('X.md'), TAIL].join('\n'));
  assert.equal(notes.take('t3'), null, 'a conversation with no notes');
});

test('no binding, or a conversation that is gone: the note is dropped with a debug line', () => {
  const gone = new Set(['t-gone']);
  const { notes, debug } = setup({ exists: (id) => !gone.has(id) });
  notes.queue(edit('unbound', 'VT/A.md'));
  notes.bind('c2', 't-gone');
  notes.queue(edit('c2', 'VT/B.md'));
  assert.equal(notes.take('t-gone'), null);
  assert.deepEqual(debug(), ['vault-tools Undo note dropped: VT/A.md', 'vault-tools Undo note dropped: VT/B.md']);
});

test('no note text and no tool arguments in any log line', () => {
  const { notes, entries } = setup();
  notes.bind('c1', 't1');
  notes.queue(edit('c1', 'VT/Plan.md'));
  notes.queue(create('c9', 'VT/New.md'));
  notes.take('t1');
  const text = entries.map((e) => e.text).join('\n');
  assert.ok(!text.includes('secret'));
  assert.ok(!text.includes('undid'), 'the note itself is never logged');
});

test(`the bindings keep the last ${UNDO_NOTE_BINDINGS_CAP}`, () => {
  const { notes } = setup();
  for (let i = 0; i <= UNDO_NOTE_BINDINGS_CAP; i++) notes.bind(`c${i}`, 't1');
  notes.queue(edit('c0', 'VT/Oldest.md'));
  notes.queue(edit(`c${UNDO_NOTE_BINDINGS_CAP}`, 'VT/Newest.md'));
  assert.equal(notes.take('t1'), [HEAD, EDIT_LINE('VT/Newest.md'), TAIL].join('\n'));
});
