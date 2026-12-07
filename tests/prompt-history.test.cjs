// The prompt history and the Up/Down walk (prompt-recall, design.md Decisions 1
// and 2): pure core models, unit-tested without a view.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { PROMPT_HISTORY_MAX, PromptHistory, PromptWalk } = loadSource('core/chat/prompt-history.ts');

let nextId = 0;
function user(content, timestamp) {
  return { id: `m${++nextId}`, role: 'user', content, timestamp };
}
function reply(content, timestamp) {
  return { id: `m${++nextId}`, role: 'assistant', content, timestamp };
}
function thread(id, messages) {
  return { id, messages, model: 'gpt-5', created: 0, updated: 0 };
}
/** One conversation with the prompts sent in this order. */
function sent(...prompts) {
  return PromptHistory.fromThreads([thread('t', prompts.map((p, i) => user(p, i + 1)))]);
}

// ── PromptHistory ─────────────────────────────────────────────────────────────

test('history: fromThreads gives the user prompts of all conversations newest first, without replies', () => {
  const history = PromptHistory.fromThreads([
    thread('a', [user('A1', 10), reply('R1', 11), user('A2', 30), reply('R2', 31)]),
    thread('b', [user('B1', 20), reply('R3', 21), user('B2', 40)]),
  ]);
  assert.deepEqual(history.entries, ['B2', 'A2', 'B1', 'A1']);
});

test('history: equal timestamps keep conversation order, then message order', () => {
  const history = PromptHistory.fromThreads([
    thread('a', [user('A1', 5), user('A2', 5)]),
    thread('b', [user('B1', 5)]),
  ]);
  // A stable sort: ties stay in conversation order, then message order.
  assert.deepEqual(history.entries, ['A1', 'A2', 'B1']);
});

test('history: prompts are trimmed and blank ones are dropped', () => {
  assert.deepEqual(sent('  One  ', '   ', '', 'Two\n').entries, ['Two', 'One']);
});

test('history: consecutive duplicates are dropped ("A, A, B" gives "A, B"), while "A, B, A" stays', () => {
  assert.deepEqual(sent('A', 'A', 'B').entries, ['B', 'A']);
  assert.deepEqual(sent('A', 'B', 'A').entries, ['A', 'B', 'A']);
  assert.deepEqual(sent('A', ' A ', 'B').entries, ['B', 'A']);
});

test('history: with 150 prompts there are 100 entries, the newest ones', () => {
  assert.equal(PROMPT_HISTORY_MAX, 100);
  const prompts = Array.from({ length: 150 }, (_, i) => `P${i}`);
  const history = sent(...prompts);
  assert.equal(history.entries.length, 100);
  assert.equal(history.entries[0], 'P149');
  assert.equal(history.entries[99], 'P50');
});

test('history: record() adds at the front, skips blank text and text equal to the newest, and keeps the cap', () => {
  const history = sent('One');
  history.record('  Two  ');
  assert.deepEqual(history.entries, ['Two', 'One']);
  history.record('   ');
  history.record('');
  history.record('Two');
  history.record(' Two ');
  assert.deepEqual(history.entries, ['Two', 'One']);
  history.record('One');
  assert.deepEqual(history.entries, ['One', 'Two', 'One']);

  const capped = PromptHistory.fromThreads([], 3);
  for (const p of ['a', 'b', 'c', 'd']) capped.record(p);
  assert.deepEqual(capped.entries, ['d', 'c', 'b']);
});

// ── PromptWalk ────────────────────────────────────────────────────────────────

test('walk: older() at the draft stores the draft and returns the newest', () => {
  const walk = new PromptWalk(sent('One', 'Two'));
  assert.equal(walk.active, false);
  assert.deepEqual(walk.older('draft'), { text: 'Two' });
  assert.equal(walk.active, true);
  assert.deepEqual(walk.newer(), { text: 'draft' });
  assert.equal(walk.active, false);
});

test('walk: with no history, older() returns default', () => {
  const walk = new PromptWalk(PromptHistory.fromThreads([]));
  assert.equal(walk.older(''), 'default');
  assert.equal(walk.active, false);
});

test('walk: newer() returns default at the draft', () => {
  const walk = new PromptWalk(sent('One'));
  assert.equal(walk.newer(), 'default');
});

test('walk: newer() steps towards newer prompts, then returns the draft past the newest, then default', () => {
  const walk = new PromptWalk(sent('One', 'Two', 'Three'));
  walk.older('');
  walk.older('Three');
  walk.older('Two');
  assert.deepEqual(walk.newer(), { text: 'Two' });
  assert.deepEqual(walk.newer(), { text: 'Three' });
  assert.deepEqual(walk.newer(), { text: '' });
  assert.equal(walk.newer(), 'default');
});

test('walk: end() makes the next older() store the current text as the new draft', () => {
  const walk = new PromptWalk(sent('One', 'Two'));
  walk.older('first draft');
  walk.older('Two');
  walk.end();
  assert.equal(walk.active, false);
  assert.deepEqual(walk.older('edited'), { text: 'Two' });
  assert.deepEqual(walk.newer(), { text: 'edited' });
});

test('walk: a walk sees prompts recorded after it was created', () => {
  const history = sent('One');
  const walk = new PromptWalk(history);
  history.record('Two');
  assert.deepEqual(walk.older(''), { text: 'Two' });
});

// ── Spec scenarios of "Up and Down recall earlier prompts" that need no view ──

test('scenario: Step back to older prompts', () => {
  const walk = new PromptWalk(sent('One', 'Two', 'Three'));
  let text = '';
  const results = [];
  for (let i = 0; i < 3; i++) {
    const r = walk.older(text);
    text = r.text;
    results.push(text);
  }
  assert.deepEqual(results, ['Three', 'Two', 'One']);
  // A fourth Up leaves "One" in the input.
  assert.equal(walk.older(text), 'unchanged');
});

test('scenario: The draft comes back', () => {
  const walk = new PromptWalk(sent('One', 'Two'));
  walk.older('Half a thought');
  walk.older('Two');
  walk.newer();
  assert.deepEqual(walk.newer(), { text: 'Half a thought' });
});

test('scenario: Editing a recalled prompt makes it the draft', () => {
  const walk = new PromptWalk(sent('Older', 'Summarize this note'));
  assert.deepEqual(walk.older(''), { text: 'Summarize this note' });
  // The user edits the recalled prompt: the view ends the walk on the input event.
  walk.end();
  // Down keeps the edited text (the walk is at the draft).
  assert.equal(walk.newer(), 'default');
  // The next Up recalls the newest prompt, and Down past it brings back the edit.
  assert.deepEqual(walk.older('Summarize this note in German'), { text: 'Summarize this note' });
  assert.deepEqual(walk.newer(), { text: 'Summarize this note in German' });
});

test('scenario: Repeated prompts are recalled once', () => {
  const walk = new PromptWalk(sent('Start', 'Continue', 'Continue', 'Continue'));
  assert.deepEqual(walk.older(''), { text: 'Continue' });
  assert.deepEqual(walk.older('Continue'), { text: 'Start' });
});

// ── slash-menu 1.1: a saved system message is not a prompt ──

test('history: fromThreads ignores a saved system message', () => {
  const system = { id: 'sys', role: 'system', content: '**Plugin**', timestamp: 15 };
  const history = PromptHistory.fromThreads([thread('a', [user('A1', 10), system, reply('R1', 16), user('A2', 20)])]);
  assert.deepEqual([...history.entries], ['A2', 'A1']);
});
