// The conversation store on an in-memory port (conversation-store, design.md
// Decisions 4, 5, 6 and 8): loading, skipped and newer files, the list, the
// current conversation, the write queue and session ids.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { memoryConversationStorage } = require('./helpers/memory-conversation-storage.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');

const { ConversationStore } = loadSource('core/conversation-history/store.ts');
const { serializeConversation, serializeIndex } = loadSource('core/conversation-history/format.ts');

const message = (id, role, content) => ({ id, role, content, timestamp: 1 });
const thread = (id, extra = {}) => ({ id, model: 'auto', created: 1, updated: 1, messages: [message(`${id}-m`, 'user', `text of ${id}`)], ...extra });
const file = (t) => serializeConversation(t);
const indexOf = (threads, currentThreadId) => serializeIndex({ threads, currentThreadId });

/** Opens a store on `storage` with a recording log; `entries` are its lines. */
async function open(storage, options) {
  const { logger, entries } = recordingLogger();
  const { store, report } = await ConversationStore.open(storage, logger.forSource('conversation-history'), options);
  await store.whenIdle();
  return { store, report, entries };
}

const ids = (store) => store.data.threads.map((t) => t.id);
const lines = (entries, text) => entries.filter((e) => e.text.startsWith(text));

// ── Loading (tasks.md 2.2) ────────────────────────────────────────────────────

test('loads every conversation and the current one from the list, in the list\'s order', async () => {
  const a = thread('1', { created: 5 });
  const b = thread('2', { created: 3 });
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: file(b) }, index: indexOf([a, b], '2') });
  const { store, report } = await open(storage);
  assert.deepEqual(ids(store), ['1', '2']);
  assert.equal(store.data.currentThreadId, '2');
  assert.deepEqual(report, { skipped: 0, newer: 0 });
  assert.deepEqual(storage.calls.filter(([m]) => m.startsWith('write')), [], 'nothing is written when the list matches');
});

test('a broken file is skipped, kept on disk, never written, and counted in the report', async () => {
  const a = thread('1');
  const c = thread('3');
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: '{oops', 3: file(c) }, index: indexOf([a, thread('2'), c], '1') });
  const { store, report } = await open(storage);
  assert.deepEqual(ids(store), ['1', '3']);
  assert.equal(report.skipped, 1);
  await store.save('1');
  await store.save('3');
  await store.save('2');
  assert.equal(storage.files.get('2'), '{oops');
  assert.ok(!storage.written.includes('2'));
  assert.ok(!storage.calls.some(([m, id]) => m === 'removeConversation' && id === '2'));
});

test('a file that cannot be read is skipped as unreadable', async () => {
  const storage = memoryConversationStorage({ files: { 1: file(thread('1')), 2: file(thread('2')) } });
  storage.fail('readConversation', { id: '2', error: new Error('EACCES') });
  const { store, report, entries } = await open(storage);
  assert.deepEqual(ids(store), ['1']);
  assert.equal(report.skipped, 1);
  assert.match(lines(entries, 'Conversation skipped')[0].text, /"reason":"unreadable"/);
});

test('a conversation from a newer version is shown, counted, and never written; its list line is', async () => {
  const newer = { formatVersion: 2, ...thread('1'), future: true };
  const storage = memoryConversationStorage({ files: { 1: JSON.stringify(newer), 2: file(thread('2')) }, index: indexOf([thread('1'), thread('2')], '1') });
  const { store, report } = await open(storage);
  assert.deepEqual(ids(store), ['1', '2']);
  assert.equal(report.newer, 1);
  store.data.threads[0].messages.push(message('x', 'user', 'new'));
  store.data.threads[0].updated = 9;
  await store.save('1');
  assert.ok(!storage.written.includes('1'));
  assert.equal(storage.files.get('1'), JSON.stringify(newer));
  assert.equal(JSON.parse(storage.index).conversations[0].messageCount, 2, 'the list follows memory');
});

test('a malformed message is dropped and the others kept in order', async () => {
  const t = thread('1', { messages: [message('a', 'user', 'x'), message('b', 'robot', 'y'), message('c', 'assistant', 'z'), message('d', 'user', 'w')] });
  const { store } = await open(memoryConversationStorage({ files: { 1: file(t) }, index: indexOf([t], '1') }));
  assert.deepEqual(store.data.threads[0].messages.map((m) => m.id), ['a', 'c', 'd']);
});

test('a missing list is rebuilt from the conversations and written at once; the most recently updated is current', async () => {
  const storage = memoryConversationStorage({ files: { 1: file(thread('1', { created: 1, updated: 50 })), 2: file(thread('2', { created: 2, updated: 10 })) } });
  const { store, entries } = await open(storage);
  assert.deepEqual(ids(store), ['1', '2'], 'ordered by creation');
  assert.equal(store.data.currentThreadId, '1');
  const written = JSON.parse(storage.index);
  assert.equal(written.currentId, '1');
  assert.deepEqual(written.conversations.map((c) => c.id), ['1', '2']);
  const warn = lines(entries, 'Conversation list missing or unreadable; rebuilt');
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, 'warn');
  assert.match(warn[0].text, /"reason":"missing"/);
  const debug = lines(entries, 'Conversation list rebuilt');
  assert.equal(debug[0].level, 'debug');
  assert.match(debug[0].text, /"conversations":2/);
  assert.match(debug[0].text, /"current":"1"/);
});

test('a list that is not JSON, has a bad shape, or cannot be read is rebuilt, with the reason', async () => {
  for (const [index, reason, fail] of [['{x', 'not-json'], ['{"formatVersion":1}', 'invalid'], [null, 'unreadable', true]]) {
    const storage = memoryConversationStorage({ files: { 1: file(thread('1')) }, index });
    if (fail) storage.fail('readIndex');
    const { store, entries } = await open(storage);
    assert.equal(store.data.currentThreadId, '1', reason);
    assert.equal(JSON.parse(storage.index).currentId, '1', reason);
    assert.match(lines(entries, 'Conversation list missing')[0].text, new RegExp(`"reason":"${reason}"`));
  }
});

test('list entries without a conversation are dropped and conversations without an entry added; the debug line lists both', async () => {
  const a = thread('1');
  const storage = memoryConversationStorage({ files: { 1: file(a), 3: file(thread('3', { created: 9 })) }, index: indexOf([a, thread('2')], '1') });
  const { store, entries } = await open(storage);
  assert.deepEqual(ids(store), ['1', '3']);
  assert.deepEqual(JSON.parse(storage.index).conversations.map((c) => c.id), ['1', '3']);
  const debug = lines(entries, 'Conversation list rebuilt')[0].text;
  assert.match(debug, /"dropped":\["2"\]/);
  assert.match(debug, /"added":\["3"\]/);
});

test('G1: a current id that names no loaded conversation gives the most recently updated, then created, then last', async () => {
  const files = {
    1: file(thread('1', { created: 1, updated: 5 })),
    2: file(thread('2', { created: 4, updated: 5 })),
    3: file(thread('3', { created: 2, updated: 3 })),
  };
  const storage = memoryConversationStorage({ files, index: JSON.stringify({ formatVersion: 1, currentId: 'missing', conversations: [{ id: '1' }, { id: '2' }, { id: '3' }] }) });
  const { store, entries } = await open(storage);
  assert.equal(store.data.currentThreadId, '2');
  assert.equal(JSON.parse(storage.index).currentId, '2', 'the list is written with the new current id');
  const warn = lines(entries, 'Current conversation not found; using the most recently updated');
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, 'warn');
  assert.match(warn[0].text, /"missing":"missing"/);
  assert.match(warn[0].text, /"current":"2"/);
});

test('G1: with no loaded conversation the current id is null', async () => {
  const storage = memoryConversationStorage({ files: { 1: '{oops' }, index: indexOf([thread('1')], '1') });
  const { store } = await open(storage);
  assert.deepEqual(store.data, { threads: [], currentThreadId: null });
});

test('an empty folder loads no conversation and writes nothing', async () => {
  const storage = memoryConversationStorage();
  const { store, entries } = await open(storage);
  assert.deepEqual(store.data, { threads: [], currentThreadId: null });
  assert.deepEqual(storage.calls.filter(([m]) => m.startsWith('write')), []);
  assert.equal(lines(entries, 'Conversation list missing').length, 0, 'nothing to rebuild');
});

test('a newer list: its current id is used, and the list is never written in this session', async () => {
  const storage = memoryConversationStorage({ files: { 1: file(thread('1')), 2: file(thread('2')) }, index: '{"formatVersion":2,"currentId":"2"}' });
  const { store } = await open(storage);
  assert.equal(store.data.currentThreadId, '2');
  await store.save('1');
  assert.deepEqual(storage.written, ['1']);
  assert.ok(!storage.calls.some(([m]) => m === 'writeIndex'));
});

test('the settings store is not involved: its issue stays null', async () => {
  const settings = storeWith({ settingsVersion: 4, cliPath: '/x' });
  const storage = memoryConversationStorage({ files: { 1: '{oops', 2: JSON.stringify({ formatVersion: 9, ...thread('2') }) } });
  await open(storage);
  assert.equal(settings.issue, null);
});

test('log: "Conversations loaded" with counts; "Conversation skipped" with the reason and size, never the file text or parser message', async () => {
  const secret = '{"id":"2","messages":[{"content":"my secret prompt"';
  const storage = memoryConversationStorage({ files: { 1: file(thread('1')), 2: secret, 3: JSON.stringify({ formatVersion: 2, ...thread('3') }) } });
  const { entries } = await open(storage);
  const loaded = lines(entries, 'Conversations loaded');
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].level, 'info');
  assert.equal(loaded[0].source, 'conversation-history');
  assert.match(loaded[0].text, /"conversations":2/);
  assert.match(loaded[0].text, /"skipped":1/);
  assert.match(loaded[0].text, /"newer":1/);
  assert.match(loaded[0].text, /"durationMs":\d+/);
  const skipped = lines(entries, 'Conversation skipped');
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].level, 'warn');
  assert.match(skipped[0].text, /"id":"2"/);
  assert.match(skipped[0].text, /"reason":"not-json"/);
  assert.match(skipped[0].text, new RegExp(`"bytes":${secret.length}`));
  for (const e of entries) {
    assert.ok(!e.text.includes('secret prompt'), e.text);
    assert.ok(!/Unexpected|JSON at position|Unterminated/.test(e.text), e.text);
    assert.ok(!e.text.includes('text of'), e.text);
  }
});

// ── Saving (tasks.md 2.3) ─────────────────────────────────────────────────────

async function loaded(count = 3) {
  const threads = Array.from({ length: count }, (_, i) => thread(String(i + 1)));
  const files = Object.fromEntries(threads.map((t) => [t.id, file(t)]));
  const storage = memoryConversationStorage({ files, index: indexOf(threads, '1') });
  const result = await open(storage);
  storage.calls.length = 0;
  return { storage, ...result };
}

test('a save writes exactly that conversation and the list, and no other conversation', async () => {
  const { store, storage } = await loaded(5);
  store.data.threads[2].messages.push(message('n', 'assistant', 'reply'));
  await store.save('3');
  assert.deepEqual(storage.calls, [['writeConversation', '3'], ['writeIndex']]);
  assert.equal(JSON.parse(storage.files.get('3')).messages.length, 2);
  assert.equal(JSON.parse(storage.index).conversations[2].messageCount, 2);
});

test('the conversation\'s text is taken when the save is asked for', async () => {
  const { store, storage } = await loaded();
  const t = store.data.threads[0];
  t.model = 'first';
  const saving = store.save('1');
  t.model = 'changed after the save was asked for';
  await saving;
  assert.equal(JSON.parse(storage.files.get('1')).model, 'first');
});

test('a waiting write of the same conversation is replaced by the newer text: a burst writes once', async () => {
  const { store, storage } = await loaded();
  const release = storage.hold();
  const t = store.data.threads[1];
  const first = store.save('1'); // starts and waits on the hold
  t.model = 'a';
  const s1 = store.save('2');
  t.model = 'b';
  const s2 = store.save('2');
  t.model = 'c';
  const s3 = store.save('2');
  release();
  await Promise.all([first, s1, s2, s3]);
  assert.deepEqual(storage.written, ['1', '2']);
  assert.equal(JSON.parse(storage.files.get('2')).model, 'c');
  assert.equal(storage.calls.filter(([m]) => m === 'writeIndex').length, 1, 'the list is written once too');
});

test('writes run one after another in the order they were asked for', async () => {
  const { store, storage } = await loaded();
  await Promise.all([store.save('2'), store.save('1'), store.saveIndex(), store.save('3')]);
  assert.deepEqual(storage.calls, [['writeConversation', '2'], ['writeIndex'], ['writeConversation', '1'], ['writeConversation', '3']]);
});

test('the list is serialised when its write starts, so it reflects every conversation saved before it', async () => {
  const { store, storage } = await loaded();
  const release = storage.hold();
  const saving = store.save('1');
  store.data.threads[1].updated = 77;
  store.data.currentThreadId = '2';
  release();
  await saving;
  const index = JSON.parse(storage.index);
  assert.equal(index.currentId, '2');
  assert.equal(index.conversations[1].updated, 77);
});

test('a failing write rejects only its caller, and the next write still runs', async () => {
  const { store, storage } = await loaded();
  storage.fail('writeConversation', { id: '1', error: new Error('disk full'), times: 1 });
  const failing = store.save('1');
  const next = store.save('2');
  await assert.rejects(failing, /disk full/);
  await next;
  assert.ok(storage.written.includes('2'));
  await store.save('1');
  assert.equal(storage.written.filter((id) => id === '1').length, 2, 'a later save of the same conversation runs');
});

test('saveIndex writes only the list', async () => {
  const { store, storage } = await loaded();
  store.data.currentThreadId = '3';
  await store.saveIndex();
  assert.deepEqual(storage.calls, [['writeIndex']]);
  assert.equal(JSON.parse(storage.index).currentId, '3');
});

test('a new conversation pushed into memory is written by its save', async () => {
  const { store, storage } = await loaded(1);
  store.data.threads.push(thread('99'));
  store.data.currentThreadId = '99';
  await store.save('99');
  assert.ok(storage.files.has('99'));
  assert.equal(JSON.parse(storage.index).currentId, '99');
});

test('whenIdle resolves after every queued write, also a failed one', async () => {
  const { store, storage } = await loaded();
  storage.fail('writeConversation', { id: '2', times: 1 });
  store.save('1');
  store.save('2').catch(() => {});
  store.save('3');
  await store.whenIdle();
  assert.deepEqual(storage.written, ['1', '2', '3']);
});

test('recordSession appends the id without duplicates, in order, and saves the conversation', async () => {
  const { store, storage } = await loaded();
  await store.recordSession('2', 'sess-a');
  await store.recordSession('2', 'sess-b');
  await store.recordSession('2', 'sess-a');
  assert.deepEqual(store.data.threads[1].sessionIds, ['sess-a', 'sess-b']);
  assert.deepEqual(JSON.parse(storage.files.get('2')).sessionIds, ['sess-a', 'sess-b']);
  assert.deepEqual(storage.written, ['2', '2']);
});

test('recordSession for an unknown conversation does nothing', async () => {
  const { store, storage } = await loaded();
  await store.recordSession('nope', 's');
  assert.deepEqual(storage.calls, []);
});

test('log: "Conversation written", "Conversation list written" and "Session recorded" at debug, without content', async () => {
  const { store, entries } = await loaded();
  entries.length = 0;
  await store.recordSession('1', 'sess-1');
  const written = lines(entries, 'Conversation written');
  assert.equal(written.length, 1);
  assert.equal(written[0].level, 'debug');
  assert.match(written[0].text, /"id":"1"/);
  assert.match(written[0].text, /"bytes":\d+/);
  assert.match(written[0].text, /"durationMs":\d+/);
  const list = lines(entries, 'Conversation list written');
  assert.equal(list[0].level, 'debug');
  assert.match(list[0].text, /"conversations":3/);
  assert.match(list[0].text, /"bytes":\d+/);
  const session = lines(entries, 'Session recorded');
  assert.equal(session[0].level, 'debug');
  assert.match(session[0].text, /"conversation":"1"/);
  assert.match(session[0].text, /"session":"sess-1"/);
  assert.match(session[0].text, /"sessions":1/);
  assert.ok(entries.every((e) => !e.text.includes('text of')));
});

// ── Opening with the conversations of data.json (used by the move, Decision 7) ──

test('with legacy conversations: the union, and for the same id the newer copy wins (the folder on a tie)', async () => {
  const storage = memoryConversationStorage({ files: {
    1: file(thread('1', { updated: 10, model: 'folder' })),
    2: file(thread('2', { updated: 5, model: 'folder' })),
  } });
  const legacy = { threads: [thread('1', { updated: 10, model: 'legacy' }), thread('2', { updated: 6, model: 'legacy' }), thread('3', { model: 'legacy' })], currentThreadId: '3' };
  const { store } = await open(storage, { legacy });
  assert.deepEqual(store.data.threads.map((t) => [t.id, t.model]), [['1', 'folder'], ['2', 'legacy'], ['3', 'legacy']]);
  assert.equal(store.data.currentThreadId, '3');
  assert.ok(!storage.written.length, 'opening does not write conversations');
});

test('preferCurrent wins over the list\'s current id when it names a loaded conversation', async () => {
  const storage = memoryConversationStorage({ files: { 1: file(thread('1')), 2: file(thread('2')) }, index: indexOf([thread('1'), thread('2')], '1') });
  const { store } = await open(storage, { preferCurrent: '2' });
  assert.equal(store.data.currentThreadId, '2');
  assert.equal(JSON.parse(storage.index).currentId, '2');
});

// ── conversation-list (tasks.md 3.1): summaries and rename ────────────────────

test('summaries: conversations with messages, most recent activity first, with title, count and model', async () => {
  const a = thread('1', { updated: 5, created: 1, model: 'gpt' });
  const b = thread('2', { updated: 9, created: 2, title: 'Named' });
  const c = thread('3', { updated: 5, created: 3 });
  const empty = thread('4', { updated: 20, messages: [] });
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: file(b), 3: file(c), 4: file(empty) }, index: indexOf([a, b, c, empty], '4') });
  const { store } = await open(storage);
  const summaries = store.summaries();
  assert.deepEqual(summaries.map((s) => s.id), ['2', '3', '1'], 'by updated, then created; empty left out (also when current)');
  assert.deepEqual(summaries[0], { id: '2', title: 'Named', created: 2, updated: 9, messageCount: 1, model: 'auto' });
  assert.equal(summaries[2].title, 'text of 1');
  assert.equal(summaries[2].model, 'gpt');
});

test('rename: sets the name, saves the conversation and the list, keeps updated, logs without the name', async () => {
  const a = thread('1', { updated: 7 });
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: indexOf([a], '1') });
  const { store, entries } = await open(storage);
  assert.equal(await store.rename('1', '  Meeting notes  '), true);
  await store.whenIdle();
  const saved = JSON.parse(storage.files.get('1'));
  assert.equal(saved.title, 'Meeting notes');
  assert.equal(saved.updated, 7, 'renaming is not activity');
  assert.equal(JSON.parse(storage.index).conversations[0].title, 'Meeting notes');
  const line = lines(entries, 'Renamed conversation');
  assert.equal(line.length, 1);
  assert.equal(line[0].level, 'info');
  assert.match(line[0].text, /"id":"1"/);
  assert.match(line[0].text, /"named":true/);
  assert.ok(!line[0].text.includes('Meeting'), 'the name is not logged');
});

test('rename: an empty name removes the given name, so the derived title shows again', async () => {
  const a = thread('1', { title: 'Old name' });
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: indexOf([a], '1') });
  const { store, entries } = await open(storage);
  assert.equal(await store.rename('1', '   '), true);
  await store.whenIdle();
  assert.equal('title' in JSON.parse(storage.files.get('1')), false);
  assert.equal(JSON.parse(storage.index).conversations[0].title, 'text of 1');
  assert.match(lines(entries, 'Renamed conversation')[0].text, /"named":false/);
});

test('rename: a name is cut to 200 characters', async () => {
  const a = thread('1');
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: indexOf([a], '1') });
  const { store } = await open(storage);
  await store.rename('1', 'n'.repeat(300));
  assert.equal(store.data.threads[0].title.length, 200);
});

test('rename: a conversation saved by a newer version, or an unknown id, is not renamed or written', async () => {
  const newer = { formatVersion: 2, ...thread('1') };
  const storage = memoryConversationStorage({ files: { 1: JSON.stringify(newer) }, index: indexOf([thread('1')], '1') });
  const { store, entries } = await open(storage);
  assert.equal(await store.rename('1', 'x'), false);
  assert.equal(await store.rename('nope', 'x'), false);
  await store.whenIdle();
  assert.equal('title' in store.data.threads[0], false);
  assert.ok(!storage.written.includes('1'));
  assert.deepEqual(lines(entries, 'Renamed conversation'), []);
});

// ── Delete (conversation-delete, design.md Decisions 2 and 6) ─────────────────

test('delete: removes the conversation from memory and disk, adds its sessions to the list to delete, writes the list, logs', async () => {
  const a = thread('1', { sessionIds: ['s-1', 's-2'] });
  const b = thread('2');
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: file(b) }, index: indexOf([a, b], '2') });
  const { store, entries } = await open(storage);
  storage.calls.length = 0;
  assert.equal(await store.delete('1'), true);
  assert.deepEqual(ids(store), ['2']);
  assert.equal(storage.files.has('1'), false, 'the file is gone');
  assert.deepEqual(storage.calls.map(([m, id]) => id ? `${m} ${id}` : m), ['removeConversation 1', 'writeIndex']);
  const index = JSON.parse(storage.index);
  assert.deepEqual(index.conversations.map((c) => c.id), ['2']);
  assert.deepEqual(index.sessionsToDelete, [{ id: 's-1', attempts: 0 }, { id: 's-2', attempts: 0 }]);
  assert.deepEqual(store.pendingSessions(), [{ id: 's-1', attempts: 0 }, { id: 's-2', attempts: 0 }]);
  const line = lines(entries, 'Conversation deleted');
  assert.equal(line.length, 1);
  assert.equal(line[0].level, 'info');
  assert.match(line[0].text, /"id":"1"/);
  assert.match(line[0].text, /"sessions":2/);
  assert.ok(!JSON.stringify(line).includes('text of 1'), 'no message text');
});

test('delete: an unknown id resolves false and writes nothing', async () => {
  const storage = memoryConversationStorage({ files: { 1: file(thread('1')) }, index: indexOf([thread('1')], '1') });
  const { store } = await open(storage);
  storage.calls.length = 0;
  assert.equal(await store.delete('nope'), false);
  assert.deepEqual(storage.calls, []);
});

test('delete: a waiting write of that conversation is dropped, so the file is never written again', async () => {
  const a = thread('1');
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: file(thread('2')) }, index: indexOf([a, thread('2')], '2') });
  const { store } = await open(storage);
  storage.calls.length = 0;
  const release = storage.hold();
  const running = store.save('2'); // runs first and waits at the gate
  await new Promise((r) => setImmediate(r));
  const waiting = store.save('1');
  const deleted = store.delete('1');
  release();
  await Promise.all([running, waiting, deleted]);
  assert.equal(storage.written.includes('1'), false, 'the waiting write became the removal');
  assert.equal(storage.files.has('1'), false);
});

test('delete: the current conversation clears the current id; sessions already listed are not added twice', async () => {
  const a = thread('1', { sessionIds: ['s-1'] });
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: serializeIndex({ threads: [a], currentThreadId: '1' }, [{ id: 's-1', attempts: 1 }]) });
  const { store } = await open(storage);
  await store.delete('1');
  assert.equal(store.data.currentThreadId, null);
  assert.deepEqual(store.pendingSessions(), [{ id: 's-1', attempts: 1 }]);
});

test('pending sessions: read at load; sessionDeleted removes one; sessionDeleteFailed counts and drops at the limit', async () => {
  const a = thread('1');
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: serializeIndex({ threads: [a], currentThreadId: '1' }, [{ id: 's-1', attempts: 0 }, { id: 's-2', attempts: 1 }]) });
  const { store } = await open(storage);
  assert.deepEqual(store.pendingSessions().map((p) => p.id), ['s-1', 's-2']);
  store.sessionDeleted('s-1');
  assert.equal(store.sessionDeleteFailed('s-2', 3), 2);
  assert.deepEqual(store.pendingSessions(), [{ id: 's-2', attempts: 2 }]);
  assert.equal(store.sessionDeleteFailed('s-2', 3), 3);
  assert.deepEqual(store.pendingSessions(), [], 'dropped at the limit');
  await store.saveIndex();
  assert.equal('sessionsToDelete' in JSON.parse(storage.index), false);
});

test('empty conversations: removed at load except the current one and newer-version ones; the list is written; debug count', async () => {
  const full = thread('1');
  const empty = (id) => thread(id, { messages: [] });
  const newer = JSON.stringify({ ...JSON.parse(file(empty('4'))), formatVersion: 99 });
  const storage = memoryConversationStorage({ files: { 1: file(full), 2: file(empty('2')), 3: file(empty('3')), 4: newer }, index: indexOf([full, empty('2'), empty('3')], '3') });
  const { store, entries } = await open(storage);
  assert.deepEqual(ids(store).sort(), ['1', '3', '4']);
  assert.equal(storage.files.has('2'), false);
  assert.ok(storage.files.has('3') && storage.files.has('4'));
  assert.deepEqual(JSON.parse(storage.index).conversations.map((c) => c.id).sort(), ['1', '3', '4']);
  const line = lines(entries, 'Empty conversations removed');
  assert.equal(line.length, 1);
  assert.equal(line[0].level, 'debug');
  assert.match(line[0].text, /"count":1/);
});

test('empty conversations: kept while the legacy move runs', async () => {
  const storage = memoryConversationStorage({ files: { 2: file(thread('2', { messages: [] })) } });
  const { store } = await open(storage, { legacy: { threads: [thread('1')], currentThreadId: '1' } });
  assert.deepEqual(ids(store).sort(), ['1', '2']);
  assert.ok(storage.files.has('2'));
});

// message-edit (task 4.3, design.md Decision 6): recording the new session clears newSessionNext.
test('recordSession clears newSessionNext, keeps the old id and saves both changes', async () => {
  const { store, storage } = await loaded();
  await store.recordSession('2', 'sess-old');
  store.data.threads[1].newSessionNext = true;
  await store.save('2');
  assert.equal(JSON.parse(storage.files.get('2')).newSessionNext, true, 'saved with the flag');
  await store.recordSession('2', 'sess-new');
  assert.deepEqual(store.data.threads[1].sessionIds, ['sess-old', 'sess-new']);
  assert.equal('newSessionNext' in store.data.threads[1], false);
  const saved = JSON.parse(storage.files.get('2'));
  assert.deepEqual(saved.sessionIds, ['sess-old', 'sess-new']);
  assert.equal('newSessionNext' in saved, false);
});

test('recordSession without the flag leaves the conversation as before', async () => {
  const { store } = await loaded();
  await store.recordSession('1', 'sess-a');
  assert.equal('newSessionNext' in store.data.threads[0], false);
});

// ── deleteMany and isWritable (conversation-retention, design.md Decision 4) ──

test('deleteMany: the conversations leave the list at once; sessions join the pending list once each; removals first, then one list write; debug per id, no info', async () => {
  const a = thread('1', { sessionIds: ['s-1'] });
  const b = thread('2', { sessionIds: ['s-1', 's-2'] });
  const c = thread('3');
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: file(b), 3: file(c) }, index: indexOf([a, b, c], '3') });
  const { store, entries } = await open(storage);
  storage.calls.length = 0;
  entries.length = 0;
  const done = store.deleteMany(['1', '2']);
  assert.deepEqual(ids(store), ['3'], 'gone from memory before any write ran');
  assert.deepEqual(store.pendingSessions().map((p) => p.id), ['s-1', 's-2']);
  assert.deepEqual(await done, { deleted: 2, sessions: 2 });
  assert.deepEqual(storage.calls.map(([m, id]) => id ? `${m} ${id}` : m), ['removeConversation 1', 'removeConversation 2', 'writeIndex']);
  assert.deepEqual(JSON.parse(storage.index).sessionsToDelete, [{ id: 's-1', attempts: 0 }, { id: 's-2', attempts: 0 }]);
  const debug = lines(entries, 'Conversation deleted');
  assert.equal(debug.length, 2);
  assert.ok(debug.every((e) => e.level === 'debug' && /"reason":"retention"/.test(e.text)));
  assert.ok(entries.every((e) => !(e.text.startsWith('Conversation deleted') && e.level === 'info')));
});

test('deleteMany: unknown and read-only ids are left alone', async () => {
  const a = thread('1');
  const newer = { ...thread('2'), formatVersion: 99 };
  const storage = memoryConversationStorage({ files: { 1: file(a), 2: JSON.stringify({ ...JSON.parse(file(a)), id: '2', formatVersion: 99 }) }, index: indexOf([a, newer], '1') });
  const { store } = await open(storage);
  storage.calls.length = 0;
  assert.equal(store.isWritable('1'), true);
  assert.equal(store.isWritable('2'), false);
  assert.equal(store.isWritable('nope'), false);
  assert.deepEqual(await store.deleteMany(['2', 'nope']), { deleted: 0, sessions: 0 });
  assert.deepEqual(ids(store), ['1', '2']);
  assert.deepEqual(storage.calls, []);
});

test('deleteMany: rejects when a write fails', async () => {
  const a = thread('1');
  const storage = memoryConversationStorage({ files: { 1: file(a) }, index: indexOf([a], '1') });
  const { store } = await open(storage);
  storage.fail('removeConversation', { error: new Error('disk full') });
  await assert.rejects(store.deleteMany(['1']), /disk full/);
});

// ── slash-menu 3.2: command blocks do not count ──

const helpBlock = (id) => ({ id, role: 'system', content: '- /new', timestamp: 2, items: [{ kind: 'command', id: `${id}-c`, name: 'help', source: 'plugin', typed: '/help', markdown: '- /new', at: 2 }] });

test('empty conversations: a help-only conversation that is not current is removed at load', async () => {
  const full = thread('1');
  const helpOnly = thread('2', { messages: [helpBlock('b')] });
  const current = thread('3');
  const storage = memoryConversationStorage({ files: { 1: file(full), 2: file(helpOnly), 3: file(current) }, index: indexOf([full, helpOnly, current], '3') });
  const { store } = await open(storage);
  assert.deepEqual(ids(store).sort(), ['1', '3']);
  assert.equal(storage.files.has('2'), false);
});

test('summaries: a help-only conversation is left out; blocks are not counted in the summary or in the written list', async () => {
  const mixed = thread('1', { messages: [message('p', 'user', 'plan'), message('r', 'assistant', 'ok'), helpBlock('b')] });
  const helpOnly = thread('2', { messages: [helpBlock('c')] });
  const storage = memoryConversationStorage({ files: { 1: file(mixed), 2: file(helpOnly) }, index: indexOf([mixed, helpOnly], '1') });
  const { store } = await open(storage);
  await store.save('1');
  const summaries = store.summaries();
  assert.deepEqual(summaries.map((s) => s.id), ['1']);
  assert.equal(summaries[0].messageCount, 2);
  const written = JSON.parse(storage.index).conversations.find((c) => c.id === '1');
  assert.equal(written.messageCount, 2);
});
