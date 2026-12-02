// conversation-list: titles, summaries and the history filter
// (design.md Decisions 2, 4 and 5). Requirement "A conversation has a title".
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { conversationTitle, summarize, filterSummaries, NEW_CONVERSATION_TITLE, TITLE_MAX } = loadSource('core/conversation-history/titles.ts');

const msg = (role, content, timestamp = 1) => ({ id: `${role}-${timestamp}`, role, content, timestamp });
const thread = (messages, extra = {}) => ({ id: '1', model: 'auto', created: 1, updated: 2, messages, ...extra });

test('title: scenario "Title from the first message": the first line of the first user message', () => {
  const t = thread([msg('user', 'Summarise the meeting notes from Monday\nand list the actions'), msg('assistant', 'Sure')]);
  assert.equal(conversationTitle(t), 'Summarise the meeting notes from Monday');
});

test('title: blank leading lines are skipped and runs of whitespace collapse', () => {
  const t = thread([msg('user', '\n   \n  Plan   the\tgarden  \nmore')]);
  assert.equal(conversationTitle(t), 'Plan the garden');
});

test('title: the first user message counts, not a reply before it', () => {
  const t = thread([msg('assistant', 'Hello'), msg('user', 'Weekly review', 2)]);
  assert.equal(conversationTitle(t), 'Weekly review');
});

test('title: scenario "A long first line is cut": at a word boundary near the limit, with an ellipsis', () => {
  const words = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau';
  const title = conversationTitle(thread([msg('user', words)]));
  assert.ok(title.endsWith('…'));
  const body = title.slice(0, -1);
  assert.ok(body.length <= TITLE_MAX, `${body.length} <= ${TITLE_MAX}`);
  assert.ok(body.length >= TITLE_MAX - 15, 'cut near the limit');
  assert.ok(words.startsWith(body), 'the start of the line');
  assert.ok(words[body.length] === ' ', 'cut at a word boundary');
});

test('title: a long line without a space near the limit is cut at the limit', () => {
  const title = conversationTitle(thread([msg('user', 'x'.repeat(200))]));
  assert.equal(title, `${'x'.repeat(TITLE_MAX)}…`);
});

test('title: a line of exactly the limit is not cut', () => {
  const line = 'y'.repeat(TITLE_MAX);
  assert.equal(conversationTitle(thread([msg('user', line)])), line);
});

test('title: scenario "An empty conversation": no messages, or only replies, is "New conversation"', () => {
  assert.equal(NEW_CONVERSATION_TITLE, 'New conversation');
  assert.equal(conversationTitle(thread([])), 'New conversation');
  assert.equal(conversationTitle(thread([msg('assistant', 'Hi')])), 'New conversation');
  assert.equal(conversationTitle(thread([msg('user', '   \n ')])), 'New conversation');
});

test('title: a given name wins, trimmed; a blank name is ignored', () => {
  const messages = [msg('user', 'Summarise the meeting notes from Monday')];
  assert.equal(conversationTitle(thread(messages, { title: '  Meeting notes ' })), 'Meeting notes');
  assert.equal(conversationTitle(thread(messages, { title: '   ' })), 'Summarise the meeting notes from Monday');
});

test('title: wikilinks stay as typed', () => {
  assert.equal(conversationTitle(thread([msg('user', 'Tidy [[Projects/Plan]] please')])), 'Tidy [[Projects/Plan]] please');
});

test('summarize: id, title, times, message count and model', () => {
  const t = thread([msg('user', 'Plan the garden'), msg('assistant', 'Ok')], { id: '7', model: 'gpt', created: 10, updated: 20 });
  assert.deepEqual(summarize(t), { id: '7', title: 'Plan the garden', created: 10, updated: 20, messageCount: 2, model: 'gpt' });
});

const summaries = [
  { id: 'a', title: 'Weekly review', created: 1, updated: 3, messageCount: 2, model: 'auto' },
  { id: 'b', title: 'Plan the garden', created: 1, updated: 2, messageCount: 2, model: 'auto' },
  { id: 'c', title: 'Garden: Review the beds', created: 1, updated: 1, messageCount: 2, model: 'auto' },
];

test('filter: scenario "Filter by title": every word must appear, ignoring case', () => {
  assert.deepEqual(filterSummaries(summaries, 'garden').map((s) => s.id), ['b', 'c']);
  assert.deepEqual(filterSummaries(summaries, 'REVIEW garden').map((s) => s.id), ['c']);
  assert.deepEqual(filterSummaries(summaries, 'nothing').map((s) => s.id), []);
});

test('filter: the order is kept; an empty or blank query keeps all', () => {
  assert.deepEqual(filterSummaries(summaries, 'review').map((s) => s.id), ['a', 'c']);
  assert.deepEqual(filterSummaries(summaries, '').map((s) => s.id), ['a', 'b', 'c']);
  assert.deepEqual(filterSummaries(summaries, '   ').map((s) => s.id), ['a', 'b', 'c']);
});
