// The stored chat data with saved timelines (chat-transcript, design.md
// Decision 7): items read one by one, and a reply saved while it ran shown as
// interrupted (known gaps F14).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

// Conversations are read by the conversation store's format since conversation-store (tasks.md 5.2).
const { readThread } = loadSource('core/conversation-history/format.ts');

const read = (messages) => readThread({ id: 't', model: 'auto', messages, created: 0, updated: 0 }).messages;

const tool = (id, status, extra = {}) => ({ kind: 'tool', id, name: 'bash', status, summary: 'ls', startedAt: 0, ...extra });

test('a reply saved while it streamed loads as interrupted: Markdown text, stopped blocks, the note', () => {
  const [m] = read([{
    id: 'r', role: 'assistant', content: 'A paragraph.', timestamp: 7, streaming: true,
    items: [
      { kind: 'text', id: 'm1', markdown: 'A paragraph.', streaming: true, at: 1 },
      tool('done', 'succeeded'),
      tool('busy', 'running'),
      { kind: 'subagent', id: 's', agentId: 'c', name: 'helper', status: 'running', startedAt: 0, items: [tool('inner', 'running')] },
    ],
  }]);
  assert.equal(m.streaming, false);
  assert.deepEqual(m.turn, { status: 'interrupted' });
  assert.equal(m.content, 'A paragraph.', 'Copy and Insert still have the text');
  assert.deepEqual(m.items.map((i) => [i.kind, i.status ?? i.streaming ?? i.notice]), [
    ['text', false], ['tool', 'succeeded'], ['tool', 'stopped'], ['subagent', 'stopped'], ['notice', 'interrupted'],
  ]);
  assert.equal(m.items[3].items[0].status, 'stopped');
  assert.equal(m.items[4].text, 'The reply was interrupted');
});

test('a streaming reply without items (saved before version 3, not migrated) becomes text plus the note', () => {
  const [m] = read([{ id: 'r', role: 'assistant', content: 'Half a reply', timestamp: 3, streaming: true }]);
  assert.deepEqual(m.items.map((i) => i.kind), ['text', 'notice']);
  assert.equal(m.items[0].markdown, 'Half a reply');
});

test('a malformed item is dropped and the others kept; an unknown kind is kept; a bad turn is dropped', () => {
  const [m] = read([{
    id: 'r', role: 'assistant', content: 'x', timestamp: 0, turn: 'bad',
    items: [{ kind: 'text', id: 'a', markdown: 'x', streaming: false, at: 0 }, { kind: 'tool', id: 'broken' }, { kind: 'future', id: 'f', payload: 1 }],
  }]);
  assert.deepEqual(m.items.map((i) => i.id), ['a', 'f']);
  assert.equal('turn' in m, false);
});

test('items that are not a list are dropped; a finished reply and user messages are unchanged', () => {
  const user = { id: 'u', role: 'user', content: 'hi', timestamp: 0 };
  const finished = { id: 'r', role: 'assistant', content: 'ok', timestamp: 0, turn: { status: 'completed', durationMs: 5 }, items: [{ kind: 'text', id: 'a', markdown: 'ok', streaming: false, at: 0 }] };
  const [u, r, bad] = read([user, finished, { id: 'b', role: 'assistant', content: 'x', timestamp: 0, items: 'nope' }]);
  assert.deepEqual(u, user);
  assert.deepEqual(r, finished);
  assert.equal('items' in bad, false);
});
