// conversation-list (tasks.md 4.1 and 4.4): the chat toolbar and the history
// picker on a fake DOM, with a SuggestModal stub. The modal's look in Obsidian
// is a manual check (tasks.md 5.2).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { createDiv, setIcon } = require('./helpers/fake-dom.cjs');

const { ChatToolbar } = loadSource('ui/chat/toolbar.ts');

class SuggestModal {
  constructor(app) {
    this.app = app;
    this.modalEl = createDiv();
    this.instructions = [];
  }
  setPlaceholder(text) { this.placeholder = text; }
  setInstructions(list) { this.instructions = list; }
}
const { HistoryModal, lastActivity } = loadSource('ui/chat/history-modal.ts', { obsidian: { SuggestModal, setIcon } });

// ── Toolbar ───────────────────────────────────────────────────────────────────

function toolbar() {
  const calls = [];
  const el = createDiv();
  const bar = new ChatToolbar(el, { setIcon }, {
    newConversation: () => calls.push('new'),
    openHistory: () => calls.push('history'),
    rename: () => calls.push('rename'),
    toggleVerbose: () => calls.push('verbose'),
  });
  return { bar, el, calls };
}

test('toolbar: New, History, the title and verbose, in that order, with names; no note name (vault-context)', () => {
  const { bar, el } = toolbar();
  assert.ok(el.classes.has('kinetic-chat-toolbar'));
  const [newButton, history, title, verbose, ...rest] = el.children;
  assert.equal(newButton.attributes['aria-label'], 'New conversation');
  assert.equal(newButton.icon, 'plus');
  assert.equal(history.attributes['aria-label'], 'Conversation history');
  assert.equal(history.icon, 'history');
  assert.ok(title.classes.has('kinetic-chat-title'));
  assert.equal(verbose.attributes['aria-label'], 'Toggle verbose transcript');
  assert.equal(rest.length, 0, 'the toolbar shows no note name; the chips above the input do');
  assert.equal(bar.contextEl, undefined);
});

test('toolbar: each button calls its action; the title button renames', () => {
  const { el, calls } = toolbar();
  const [newButton, history, title, verbose] = el.children;
  newButton.click();
  history.click();
  title.click();
  verbose.click();
  assert.deepEqual(calls, ['new', 'history', 'rename', 'verbose']);
});

test('toolbar: setTitle shows the title and names the button with it', () => {
  const { bar, el } = toolbar();
  bar.setTitle('Weekly review');
  const title = el.find('kinetic-chat-title');
  assert.equal(title.textContent, 'Weekly review');
  assert.equal(bar.title, 'Weekly review');
  assert.equal(title.attributes['aria-label'], 'Rename conversation: Weekly review');
});

// ── History picker ────────────────────────────────────────────────────────────

const now = Date.now();
const summaries = [
  { id: 'a', title: 'Weekly review', created: 1, updated: now - 2 * 60 * 60 * 1000, messageCount: 4, model: 'gpt' },
  { id: 'b', title: 'Plan the garden', created: 1, updated: now - 30 * 60 * 1000 - 3 * 24 * 60 * 60 * 1000, messageCount: 1, model: 'auto' },
];

function picker(currentId = 'a', list = summaries) {
  const chosen = [];
  const modal = new HistoryModal({}, { summaries: () => list, currentId, modelName: (id) => id.toUpperCase(), choose: (id) => chosen.push(id) });
  return { modal, chosen };
}

test('history: scenario "Open the history": every listed conversation in the store\'s order, filtered by title as the user types', () => {
  const { modal } = picker();
  assert.deepEqual(modal.getSuggestions('').map((s) => s.id), ['a', 'b']);
  assert.deepEqual(modal.getSuggestions('GARDEN').map((s) => s.id), ['b']);
  assert.deepEqual(modal.getSuggestions('review garden').map((s) => s.id), []);
  assert.equal(modal.emptyStateText, 'No conversation matches');
  assert.equal(modal.placeholder, 'Find a conversation by title');
  assert.ok(modal.instructions.length > 0);
});

test('history: an empty history says so', () => {
  const { modal } = picker('a', []);
  assert.equal(modal.emptyStateText, 'No conversations yet');
});

test('history: a row shows the title, last activity, message count and model; the current one is marked', () => {
  const { modal } = picker();
  const current = createDiv();
  modal.renderSuggestion(summaries[0], current);
  assert.ok(current.findText('Weekly review').length > 0);
  assert.ok(current.classes.has('is-current'));
  assert.equal(current.attributes['aria-current'], 'true');
  assert.ok(current.find('kinetic-history-current'));
  const meta = current.find('kinetic-history-meta').textContent;
  assert.match(meta, /· 4 messages · GPT$/);
  const other = createDiv();
  modal.renderSuggestion(summaries[1], other);
  assert.equal(other.classes.has('is-current'), false);
  assert.match(other.find('kinetic-history-meta').textContent, /· 1 message · AUTO$/);
});

test('history: choosing a conversation switches the chat view to it', () => {
  const { modal, chosen } = picker();
  modal.onChooseSuggestion(summaries[1]);
  assert.deepEqual(chosen, ['b']);
});

test('history: last activity is relative within a week, else a date with the year when it is another one', () => {
  const at = Date.UTC(2026, 11, 2, 12);
  assert.equal(lastActivity(at - 20 * 1000, at, 'en'), 'now');
  assert.equal(lastActivity(at - 5 * 60 * 1000, at, 'en'), '5 minutes ago');
  assert.equal(lastActivity(at - 3 * 60 * 60 * 1000, at, 'en'), '3 hours ago');
  assert.equal(lastActivity(at - 24 * 60 * 60 * 1000, at, 'en'), 'yesterday');
  assert.equal(lastActivity(at - 10 * 24 * 60 * 60 * 1000, at, 'en'), 'Nov 22');
  assert.equal(lastActivity(Date.UTC(2025, 5, 3, 12), at, 'en'), 'Jun 3, 2025');
});

// ── Delete (conversation-delete, design.md Decision 5) ────────────────────────

function deletingPicker(answer) {
  let list = [...summaries];
  const asked = [];
  const chosen = [];
  const modal = new HistoryModal({}, {
    summaries: () => list,
    currentId: 'a',
    modelName: (id) => id,
    choose: (id) => chosen.push(id),
    delete: async (id) => { asked.push(id); if (answer) list = list.filter((s) => s.id !== id); return answer; },
  });
  modal.inputEl = createDiv();
  const inputs = [];
  modal.inputEl.dispatchEvent = (event) => inputs.push(event.type);
  return { modal, asked, chosen, inputs, list: () => list };
}

test('history delete: each row has a delete button; its click asks, does not choose the row, and refreshes the list in place', async () => {
  const { modal, asked, chosen, inputs } = deletingPicker(true);
  const row = createDiv();
  modal.renderSuggestion(summaries[1], row);
  const button = row.find('kinetic-history-delete');
  assert.ok(button, 'a delete button');
  assert.equal(button.attributes['aria-label'], 'Delete conversation');
  assert.equal(button.icon, 'trash-2');
  let stopped = 0;
  button.dispatch('click', { stopPropagation() { stopped++; } });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(asked, ['b']);
  assert.deepEqual(chosen, [], 'the row is not chosen');
  assert.equal(stopped, 1);
  assert.deepEqual(modal.getSuggestions('').map((s) => s.id), ['a'], 'the list without the deleted one');
  assert.deepEqual(inputs, ['input'], 'the shown list is refreshed, the query kept');
});

test('history delete: Cancel keeps the conversation and the list as it was', async () => {
  const { modal, asked, inputs } = deletingPicker(false);
  const row = createDiv();
  modal.renderSuggestion(summaries[0], row);
  row.find('kinetic-history-delete').click();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(asked, ['a']);
  assert.deepEqual(modal.getSuggestions('').map((s) => s.id), ['a', 'b']);
  assert.deepEqual(inputs, []);
});

test('history delete: deleting the last one says the history is empty', async () => {
  const { modal } = deletingPicker(true);
  for (const summary of summaries) {
    const row = createDiv();
    modal.renderSuggestion(summary, row);
    row.find('kinetic-history-delete').click();
    await new Promise((r) => setImmediate(r));
  }
  assert.equal(modal.emptyStateText, 'No conversations yet');
});
