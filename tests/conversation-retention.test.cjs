// Conversation retention (conversation-retention, design.md Decisions 2, 3, 5, 6, 8):
// the setting, the due set on an injected clock, and the run.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { memoryConversationStorage } = require('./helpers/memory-conversation-storage.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const {
  conversationRetentionSection, conversationRetentionTabSection, RETENTION_CHOICES, DEFAULT_RETENTION_DAYS,
  dueConversations, lastActivity, ConversationRetention,
} = loadSource('core/conversation-history/retention.ts');
const { ConversationStore } = loadSource('core/conversation-history/store.ts');
const { serializeConversation, serializeIndex } = loadSource('core/conversation-history/format.ts');

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 3);
const ago = (days) => NOW - days * DAY;

// ── The setting (Decision 2) ──────────────────────────────────────────────────

test('setting: default 90, the allowed values, anything else reads as 90, unknown keys are kept', () => {
  assert.equal(DEFAULT_RETENTION_DAYS, 90);
  assert.deepEqual([...RETENTION_CHOICES], [0, 30, 90, 180, 365]);
  const read = (data) => conversationRetentionSection.read(data).conversationRetentionDays;
  assert.equal(read({}), 90);
  for (const days of [0, 30, 90, 180, 365]) assert.equal(read({ conversationRetentionDays: days }), days);
  for (const bad of [7, -1, 91, '30', null, NaN, true, 30.5]) assert.equal(read({ conversationRetentionDays: bad }), 90);
  assert.deepEqual(conversationRetentionSection.keys, ['conversationRetentionDays']);
  assert.deepEqual(conversationRetentionSection.write({ conversationRetentionDays: 30 }), { conversationRetentionDays: 30 });
});

test('tab section: Conversations, between Chat (200) and Vault tools (250)', () => {
  assert.deepEqual({ ...conversationRetentionTabSection }, { id: 'conversation-history', heading: 'Conversations', order: 225 });
});

// ── lastActivity and dueConversations (Decisions 5, 6) ────────────────────────

const msg = (timestamp) => ({ id: `m${timestamp}`, role: 'user', content: 'x', timestamp });
const thr = (id, { updated, messages = [], created = updated } = {}) => ({ id, model: 'auto', created, updated, messages });
const options = (days, extra = {}) => ({ now: NOW, days, protectedIds: new Set(), isWritable: () => true, ...extra });

test('lastActivity is the later of updated and the newest message', () => {
  assert.equal(lastActivity(thr('a', { updated: ago(40), messages: [msg(ago(50))] })), ago(40));
  assert.equal(lastActivity(thr('a', { updated: ago(40), messages: [msg(ago(50)), msg(ago(10))] })), ago(10));
  assert.equal(lastActivity(thr('a', { updated: ago(40) })), ago(40));
});

test('due: old ones are due, recent ones are not; the limit is strict', () => {
  const threads = [thr('old', { updated: ago(120) }), thr('recent', { updated: ago(30) }), thr('edge', { updated: ago(90) }), thr('past', { updated: ago(90) - 1 })];
  assert.deepEqual(dueConversations(threads, options(90)), ['old', 'past']);
});

test('due: an edit counts as activity (updated is newer than the messages)', () => {
  const edited = thr('e', { updated: ago(10), messages: [msg(ago(40))] });
  assert.deepEqual(dueConversations([edited], options(30)), []);
});

test('due: an interrupted reply counts (the newest message is newer than updated)', () => {
  const interrupted = thr('i', { updated: ago(40), messages: [msg(ago(40)), msg(ago(10))] });
  assert.deepEqual(dueConversations([interrupted], options(30)), []);
});

test('due: a rename does not count (a title changes nothing)', () => {
  const renamed = { ...thr('r', { updated: ago(40), messages: [msg(ago(40))] }), title: 'new name' };
  assert.deepEqual(dueConversations([renamed], options(30)), ['r']);
});

test('due: protected and read-only conversations are never due; a future time is never due; Never gives none', () => {
  const threads = [thr('a', { updated: ago(200) }), thr('b', { updated: ago(200) }), thr('c', { updated: ago(200) }), thr('future', { updated: NOW + 5 * DAY })];
  assert.deepEqual(dueConversations(threads, options(90, { protectedIds: new Set(['a']), isWritable: (id) => id !== 'b' })), ['c']);
  assert.deepEqual(dueConversations(threads, options(0)), []);
});

// ── ConversationRetention (Decisions 3, 6, 8) ─────────────────────────────────

const stored = (id, updated, extra = {}) => ({ id, model: 'auto', created: updated, updated, messages: [msg(updated)], ...extra });

async function setup(threads, { days = 90, protectedIds = [], storageSetup } = {}) {
  const storage = memoryConversationStorage({
    files: Object.fromEntries(threads.map((t) => [t.id, serializeConversation(t)])),
    index: serializeIndex({ threads, currentThreadId: threads[0]?.id ?? null }),
  });
  storageSetup?.(storage);
  const { logger, entries } = recordingLogger();
  const log = logger.forSource('conversation-history');
  const { store } = await ConversationStore.open(storage, log);
  await store.whenIdle();
  const events = [];
  const state = { days, protectedIds: new Set(protectedIds) };
  const retention = new ConversationRetention({
    store,
    now: () => NOW,
    limitDays: () => state.days,
    protectedIds: () => state.protectedIds,
    beforeDelete: async (ids) => { events.push(['before', [...ids], store.data.threads.map((t) => t.id)]); },
    afterDelete: async () => { events.push(['after']); },
    log,
  });
  entries.length = 0;
  storage.calls.length = 0;
  return { retention, store, storage, entries, events, state };
}

const lines = (entries, text) => entries.filter((e) => e.text.startsWith(text));

test('run: deletes the due conversations through the store; beforeDelete sees them still listed; afterDelete once; one info line', async () => {
  const t = [stored('keep', ago(5)), stored('old1', ago(200), { sessionIds: ['s1'] }), stored('old2', ago(100), { sessionIds: ['s2', 's3'] })];
  const { retention, store, events, entries } = await setup(t);
  await retention.run('load');
  await store.whenIdle();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(store.data.threads.map((x) => x.id), ['keep']);
  assert.deepEqual(events[0][0], 'before');
  assert.deepEqual(events[0][1], ['old1', 'old2']);
  assert.deepEqual(events[0][2], ['keep', 'old1', 'old2'], 'before the store deleted them');
  assert.deepEqual(events.slice(1), [['after']]);
  assert.deepEqual(store.pendingSessions().map((p) => p.id), ['s1', 's2', 's3']);
  const info = lines(entries, 'Old conversations deleted');
  assert.equal(info.length, 1);
  assert.equal(info[0].level, 'info');
  assert.match(info[0].text, /"count":2/);
  assert.match(info[0].text, /"days":90/);
  assert.match(info[0].text, /"sessions":3/);
  assert.match(info[0].text, /"trigger":"load"/);
});

test('run: the line counts only the sessions newly queued, not ones already waiting', async () => {
  const t = [stored('gone', ago(300), { sessionIds: ['s1'] }), stored('old', ago(200), { sessionIds: ['s1', 's2'] })];
  const { retention, store, entries } = await setup(t, { protectedIds: [] });
  await store.deleteMany(['gone']);
  entries.length = 0;
  await retention.run('load');
  await store.whenIdle();
  await new Promise((r) => setImmediate(r));
  const info = lines(entries, 'Old conversations deleted');
  assert.equal(info.length, 1);
  assert.match(info[0].text, /"count":1/);
  assert.match(info[0].text, /"sessions":1/, 's1 was already queued by the earlier delete');
});

test('run: the info line comes when the writes have settled, not when the conversations left the list', async () => {
  const { logger, entries } = recordingLogger();
  let settle;
  const store = { data: { threads: [stored('old', ago(200))] }, isWritable: () => true, deleteMany: () => new Promise((resolve) => { settle = () => resolve({ deleted: 1, sessions: 0 }); }) };
  const events = [];
  const retention = new ConversationRetention({
    store, now: () => NOW, limitDays: () => 90, protectedIds: () => new Set(),
    beforeDelete: async () => {}, afterDelete: async () => { events.push('after'); }, log: logger.forSource('conversation-history'),
  });
  await retention.run('load');
  assert.deepEqual(events, ['after'], 'the run does not wait for the writes');
  assert.deepEqual(lines(entries, 'Old conversations deleted'), [], 'nothing is logged while the writes run');
  settle();
  await new Promise((r) => setImmediate(r));
  assert.equal(lines(entries, 'Old conversations deleted').length, 1);
});

test('run: nothing due logs nothing, calls nothing and writes nothing', async () => {
  const { retention, events, entries, storage } = await setup([stored('a', ago(5))]);
  await retention.run('setting');
  assert.deepEqual(events, []);
  assert.deepEqual(lines(entries, 'Old conversations deleted'), []);
  assert.deepEqual(storage.calls, []);
});

test('run: Never deletes nothing', async () => {
  const { retention, store, state } = await setup([stored('a', ago(900))], { days: 0 });
  await retention.run('load');
  assert.equal(store.data.threads.length, 1);
  assert.equal(state.days, 0);
});

test('run: protected conversations stay at any age', async () => {
  const { retention, store } = await setup([stored('cur', ago(900)), stored('old', ago(900))], { protectedIds: ['cur'] });
  await retention.run('setting');
  assert.deepEqual(store.data.threads.map((x) => x.id), ['cur']);
});

test('run: a failed write logs the error with count and days, and run resolves', async () => {
  const { retention, entries } = await setup([stored('old', ago(200))], { storageSetup: (s) => s.fail('removeConversation', { error: new Error('disk full') }) });
  await retention.run('load');
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const error = lines(entries, 'Could not delete old conversations');
  assert.equal(error.length, 1);
  assert.equal(error[0].level, 'error');
  assert.match(error[0].text, /"count":1/);
  assert.match(error[0].text, /"days":90/);
});

test('run: anything thrown inside (beforeDelete) is caught and logged the same way', async () => {
  const { logger, entries } = recordingLogger();
  const store = { data: { threads: [stored('old', ago(200))] }, isWritable: () => true, deleteMany: async () => ({ deleted: 1, sessions: 0 }) };
  const retention = new ConversationRetention({
    store, now: () => NOW, limitDays: () => 90, protectedIds: () => new Set(),
    beforeDelete: async () => { throw new Error('boom'); }, afterDelete: async () => {}, log: logger.forSource('conversation-history'),
  });
  await retention.run('load');
  assert.equal(lines(entries, 'Could not delete old conversations').length, 1);
});

test('dueCount and run use the same set', async () => {
  const { retention, store, state } = await setup([stored('a', ago(5)), stored('b', ago(60)), stored('c', ago(200)), stored('p', ago(200))], { days: 365, protectedIds: ['p'] });
  assert.equal(retention.dueCount(365), 0);
  assert.equal(retention.dueCount(90), 1);
  assert.equal(retention.dueCount(30), 2);
  assert.equal(retention.dueCount(0), 0);
  state.days = 30;
  await retention.run('setting');
  assert.deepEqual(store.data.threads.map((t) => t.id), ['a', 'p']);
});

// ── slash-menu 3.2: a command block is not activity ──

test('lastActivity: a /help block 10 days ago does not keep a 40-day-old conversation at a 30-day limit', () => {
  const block = { id: 'b', role: 'system', content: 'x', timestamp: ago(10) };
  const t = thr('old', { updated: ago(40), messages: [msg(ago(40)), block] });
  assert.equal(lastActivity(t), ago(40));
  assert.deepEqual(dueConversations([t], { now: NOW, days: 30, protectedIds: new Set(), isWritable: () => true }), ['old']);
});
