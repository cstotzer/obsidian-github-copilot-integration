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

const titleOf = (content, extra) => conversationTitle(thread([msg('user', content)], extra));

test('title: scenario "A first message with picked links": every link shows its label, or its note\'s name', () => {
  assert.equal(titleOf('[[Projects/Plan|Plan]] compare with [[Archive/Old Plan]]'), 'Plan compare with Old Plan');
  assert.equal(titleOf('Tidy [[Projects/Plan]] please'), 'Tidy Plan please', 'a link in the middle');
});

test('title: each form of a link (gap-cleanup-1, Decision 6)', () => {
  const cases = [
    ['[[A]]', 'A'], ['[[Folder/A]]', 'A'], ['[[Folder/A.md]]', 'A'],
    ['[[A|L]]', 'L'], ['[[Folder/A|L]]', 'L'], ['[[A| L ]]', 'L'],
    ['[[A#H]]', 'A > H'], ['[[Folder/A#H]]', 'A > H'], ['[[A#H|L]]', 'L'], ['[[#H]]', 'H'],
    ['![[A]]', 'A'], ['![[A|L]]', 'L'],
    ['[[A\\|L]]', 'L'], ['[[Folder/A\\|L]]', 'L'],
  ];
  for (const [written, shown] of cases) assert.equal(titleOf(written), shown, written);
});

test('title: scenario "A link to a heading" and "Brackets that are not a link"', () => {
  assert.equal(titleOf('Check [[Projects/Plan#Goals]]'), 'Check Plan > Goals');
  for (const text of ['Why does [[Plan stay open', 'Plan]] is odd', 'empty [[]] link']) assert.equal(titleOf(text), text, text);
});

test('title: a code span is never a link', () => {
  assert.equal(titleOf('what does `[[A]]` mean for [[B]]'), 'what does `[[A]]` mean for B');
});

test('title: the cut counts the labels the user sees, not the link syntax', () => {
  const link = '[[Some/Very/Long/Folder/Path/Of/Notes/Plan|Plan]]';
  const title = titleOf(`${link} ${'word '.repeat(10)}end`);
  assert.equal(title, `Plan ${'word '.repeat(10)}end`, 'about 55 visible characters fit without a cut');
  const long = titleOf(`${link} ${'word '.repeat(20)}`);
  assert.ok(long.startsWith('Plan word word') && long.endsWith('…'));
  assert.ok(long.length <= TITLE_MAX + 1);
});

test('title: a given name keeps its links as typed', () => {
  assert.equal(titleOf('Hello [[A]]', { title: 'My [[Folder/A|a]] chat' }), 'My [[Folder/A|a]] chat');
});

test('title: index.json takes the title with labels', () => {
  const { serializeIndex } = loadSource('core/conversation-history/format.ts');
  const t = thread([msg('user', '[[Projects/Plan|Plan]] and [[Archive/Old Plan]]')]);
  const index = JSON.parse(serializeIndex({ threads: [t], currentThreadId: t.id }));
  assert.equal(index.conversations[0].title, 'Plan and Old Plan');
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

// ── slash-menu 3.2: command blocks are ignored ──

test('titles and counts ignore a command block', () => {
  const block = { id: 'b', role: 'system', content: '/help result', timestamp: 3 };
  const t = { id: '9', model: 'gpt', created: 1, updated: 2, messages: [block, { id: 'u', role: 'user', content: 'Plan it', timestamp: 4 }, block] };
  assert.equal(conversationTitle(t), 'Plan it');
  assert.equal(summarize(t).messageCount, 1);
});
