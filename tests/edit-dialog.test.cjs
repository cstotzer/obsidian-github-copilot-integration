// The Edit dialog's texts (message-edit, chat-controls "Edit asks before it removes messages").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { editDialogText } = loadSource('ui/chat/edit-dialog.ts', { '../settings/confirm-modal': { confirmDialog: async () => true } });

test('three later messages: the dialog text of the spec, the note-edits sentence and the warning-style confirm text', () => {
  const t = editDialogText({ later: 3, reset: false, draft: false });
  assert.equal(t.title, 'Edit message');
  assert.equal(t.confirmText, 'Remove and edit');
  assert.equal(t.message,
    'Edit this message? It and the 3 messages after it are removed from this conversation, and Copilot forgets them. This cannot be undone. '
    + 'The agent\'s note edits from these turns stay in your notes.');
});

test('one later message names 1 message; no later message says the message alone is removed', () => {
  assert.match(editDialogText({ later: 1, reset: false, draft: false }).message, /It and the 1 message after it are removed/);
  assert.match(editDialogText({ later: 0, reset: false, draft: false }).message, /^Edit this message\? It is removed from this conversation, and Copilot forgets it\./);
});

test('a reset says Copilot\'s memory of this conversation is reset instead of "forgets them"', () => {
  const t = editDialogText({ later: 3, reset: true, draft: false });
  assert.match(t.message, /and Copilot's memory of this conversation is reset\. This cannot be undone\./);
  assert.doesNotMatch(t.message, /forgets/);
});

test('a draft in the input adds that the text in the input is replaced', () => {
  assert.match(editDialogText({ later: 3, reset: false, draft: true }).message, /The text in the input is replaced\.$/);
  assert.doesNotMatch(editDialogText({ later: 3, reset: false, draft: false }).message, /input is replaced/);
});
