// The move of the conversations out of data.json (settings 4 → 5) and opening
// both stores (conversation-store, design.md Decision 7): one test per path.
// Each failure path checks that data.json is unchanged, the chat shows the
// union, an option save keeps the conversations in data.json, and the next
// open finishes the move.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { memoryConversationStorage } = require('./helpers/memory-conversation-storage.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { sections } = require('./helpers/settings-store.cjs');

const { openStores, BACKUP_NAME } = loadSource('core/conversation-history/open.ts');
const { serializeConversation } = loadSource('core/conversation-history/format.ts');

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** data.json in memory, with its backups and injectable failures. */
function settingsFile(initial) {
  const file = {
    data: structuredClone(initial),
    backups: new Map(),
    writes: 0,
    failLoad: null,
    failBackup: null,
    /** Called before each load; a test can change the file "meanwhile". */
    beforeLoad: null,
    loads: 0,
    async load() {
      file.loads++;
      await tick();
      file.beforeLoad?.(file.loads);
      if (file.failLoad) throw file.failLoad;
      return file.data === null ? null : structuredClone(file.data);
    },
    async save(data) {
      await tick();
      file.data = structuredClone(data);
      file.writes++;
    },
    async backup(name) {
      await tick();
      if (file.failBackup) throw file.failBackup;
      if (!file.backups.has(name)) file.backups.set(name, JSON.stringify(file.data));
    },
    failRemoveBackup: null,
    async removeBackup(name) {
      await tick();
      if (file.failRemoveBackup) throw file.failRemoveBackup;
      return file.backups.delete(name);
    },
  };
  return file;
}

async function open(file, folder) {
  const { logger, entries } = recordingLogger();
  const opened = await openStores({
    settingsStorage: file,
    sections,
    conversationStorage: folder,
    log: logger.forSource('conversation-history'),
  });
  await opened.conversations.whenIdle();
  return { ...opened, entries };
}

const message = (id, role, content) => ({ id, role, content, timestamp: 1 });
const tool = { kind: 'tool', id: 'tc', name: 'view', title: 'Viewing', summary: 'a note', status: 'denied', startedAt: 0 };
const reply = (id) => ({ ...message(id, 'assistant', 'answer'), items: [{ kind: 'text', id: `${id}-0`, markdown: 'answer', streaming: false, at: 0 }, tool], turn: { status: 'completed' } });
const thread = (id, extra = {}) => ({ id, model: 'auto', created: Number(id) || 1, updated: 10, messages: [message(`${id}-u`, 'user', `q ${id}`), reply(`${id}-r`)], ...extra });

const v4 = (threads = [thread('1'), thread('2'), thread('3')], currentThreadId = '2') => ({
  settingsVersion: 4, cliPathOverride: true, cliPath: '/opt/copilot', futureOption: { x: 1 },
  chatSettings: { threads, currentThreadId, autoIncludeContext: false },
});

const ids = (store) => store.data.threads.map((t) => t.id);
const lines = (entries, text) => entries.filter((e) => e.text.startsWith(text));

/** The checks every failure path makes (tasks.md 3.2). */
async function assertRolledBack(result, file, folder, original, step, union) {
  assert.notEqual(result.move, 'committed');
  assert.deepEqual(file.data, original, 'data.json is unchanged');
  assert.equal(file.writes, 0);
  assert.deepEqual(ids(result.conversations), union, 'the chat shows the union');
  const failed = lines(result.entries, 'Conversation move failed; using the conversations in the data file');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].level, 'error');
  assert.match(failed[0].text, new RegExp(`"step":"${step}"`));

  // An option change in this session is saved without removing the conversations.
  await result.settings.update('runtime', (r) => { r.cliPath = '/changed'; });
  assert.equal(file.data.settingsVersion, 4);
  assert.equal(file.data.cliPath, '/changed');
  assert.deepEqual(file.data.chatSettings.threads.map((t) => t.id), original.chatSettings.threads.map((t) => t.id));
  assert.equal(file.data.chatSettings.currentThreadId, original.chatSettings.currentThreadId);

  // The next load, with everything working, finishes the move.
  file.failBackup = null;
  file.beforeLoad = null;
  folder.calls.length = 0;
  const next = await open(file, folder);
  assert.equal(next.move, 'committed');
  assert.equal(file.data.settingsVersion, 5);
  assert.equal('threads' in file.data.chatSettings, false);
  assert.equal(file.data.cliPath, '/changed');
  for (const id of original.chatSettings.threads.map((t) => t.id)) assert.ok(folder.files.has(id), `${id} is in the folder`);
}

// ── Paths ─────────────────────────────────────────────────────────────────────

test('success: a backup, one file per conversation and the list; data.json at version 5 without them; same current one', async () => {
  const original = v4();
  const file = settingsFile(original);
  const folder = memoryConversationStorage();
  const result = await open(file, folder);

  assert.equal(result.move, 'committed');
  assert.equal(file.backups.get(BACKUP_NAME), JSON.stringify(original), 'the backup is data.json as it was');
  assert.equal(BACKUP_NAME, 'data.json.bak-v4');
  assert.deepEqual([...folder.files.keys()].sort(), ['1', '2', '3']);
  assert.deepEqual(JSON.parse(folder.files.get('2')), JSON.parse(serializeConversation(thread('2'))));
  assert.equal(JSON.parse(folder.index).currentId, '2');
  assert.deepEqual(file.data, { settingsVersion: 5, cliPathOverride: true, cliPath: '/opt/copilot', futureOption: { x: 1 }, chatSettings: { autoIncludeContext: false } });
  assert.equal(file.writes, 1, 'the commit is the one write on load');

  assert.deepEqual(ids(result.conversations), ['1', '2', '3']);
  assert.equal(result.conversations.data.currentThreadId, '2');
  const shown = result.conversations.data.threads[1].messages[1];
  assert.equal(shown.items[1].status, 'denied', 'tool blocks are kept');
  assert.equal(result.settings.get('runtime').cliPathOverride, true);
  assert.equal(result.settings.issue, null);

  await result.settings.update('runtime', (r) => { r.cliPath = '/x'; });
  assert.equal(file.data.settingsVersion, 5);
  assert.equal('threads' in file.data.chatSettings, false, 'later saves write version 5');

  const started = lines(result.entries, 'Conversation move started');
  assert.equal(started[0].level, 'info');
  assert.match(started[0].text, /"conversations":3/);
  assert.match(started[0].text, /"bytes":\d+/);
  const finished = lines(result.entries, 'Conversation move finished');
  assert.equal(finished[0].level, 'info');
  assert.match(finished[0].text, /"written":3/);
  assert.match(finished[0].text, /"kept":0/);
  assert.match(finished[0].text, /"durationMs":\d+/);
  assert.equal(lines(result.entries, 'Conversation list missing').length, 0, 'an empty folder without a list is expected');
  assert.ok(result.entries.every((e) => !e.text.includes('q 2') && !e.text.includes('answer')), 'no content in the log');
});

test('success: a second load moves nothing and writes nothing', async () => {
  const file = settingsFile(v4());
  const folder = memoryConversationStorage();
  await open(file, folder);
  const writes = file.writes;
  folder.calls.length = 0;
  const again = await open(file, folder);
  assert.equal(again.move, 'none');
  assert.equal(file.writes, writes);
  assert.deepEqual(folder.calls.filter(([m]) => m.startsWith('write')), []);
  assert.equal(again.conversations.data.currentThreadId, '2');
  assert.equal(lines(again.entries, 'Conversation move').length, 0);
});

test('nothing to move: no backup, nothing written on load, and the next save writes version 5', async () => {
  const file = settingsFile({ settingsVersion: 4, cliPath: '/x', chatSettings: { threads: [], currentThreadId: null, autoIncludeContext: true } });
  const folder = memoryConversationStorage();
  const result = await open(file, folder);
  assert.equal(result.move, 'none');
  assert.equal(file.backups.size, 0);
  assert.equal(file.writes, 0);
  assert.deepEqual(folder.calls.filter(([m]) => m.startsWith('write')), []);
  await result.settings.update('runtime', (r) => { r.cliPath = '/y'; });
  assert.equal(file.data.settingsVersion, 5);
  assert.equal('threads' in file.data.chatSettings, false, 'the empty keys are dropped');
});

test('nothing to move: no data.json at all (first install)', async () => {
  const file = settingsFile(null);
  const result = await open(file, memoryConversationStorage());
  assert.equal(result.move, 'none');
  assert.equal(file.writes, 0);
  assert.deepEqual(result.conversations.data, { threads: [], currentThreadId: null });
});

test('the backup fails: nothing is moved, and the move is retried', async () => {
  const original = v4();
  const file = settingsFile(original);
  file.failBackup = new Error('EACCES');
  const folder = memoryConversationStorage();
  const result = await open(file, folder);
  assert.equal(result.move, 'failed');
  assert.deepEqual(folder.calls.filter(([m]) => m.startsWith('write')), [], 'no conversation is written before the backup');
  await assertRolledBack(result, file, folder, original, 'backup', ['1', '2', '3']);
});

test('a write fails: data.json stays, the chat shows them all, and the retry finishes', async () => {
  const original = v4();
  const file = settingsFile(original);
  const folder = memoryConversationStorage();
  folder.fail('writeConversation', { id: '2', error: new Error('ENOSPC'), times: 1 });
  const result = await open(file, folder);
  assert.equal(result.move, 'failed');
  assert.equal(result.conversations.data.currentThreadId, '2');
  await assertRolledBack(result, file, folder, original, 'write', ['1', '2', '3']);
});

test('the verify fails: only the files this run wrote and could not verify are removed', async () => {
  const original = v4([thread('1'), thread('2'), thread('3')], '1');
  const file = settingsFile(original);
  // An earlier run moved conversation 1 and the commit did not happen.
  const folder = memoryConversationStorage({ files: { 1: serializeConversation(thread('1')) } });
  const write = folder.writeConversation;
  let corrupt = true;
  folder.writeConversation = async (id, text) => write(id, id === '2' && corrupt ? text.slice(0, 40) : text);
  const result = await open(file, folder);
  assert.equal(result.move, 'failed');
  assert.deepEqual(folder.calls.filter(([m]) => m === 'removeConversation'), [['removeConversation', '2']]);
  assert.ok(folder.files.has('1'), 'the earlier run\'s file stays');
  assert.ok(folder.files.has('3'), 'a verified file stays');
  assert.ok(!folder.files.has('2'));
  corrupt = false;
  await assertRolledBack(result, file, folder, original, 'verify', ['1', '2', '3']);
});

test('the commit finds a conversation the move did not see: nothing written; the next load moves it', async () => {
  const original = v4();
  const file = settingsFile(original);
  const folder = memoryConversationStorage();
  const unseen = thread('9');
  // Another device's Sync wrote data.json between the move's read and the commit's.
  file.beforeLoad = (n) => { if (n === 2) file.data.chatSettings.threads.push(unseen); };
  const result = await open(file, folder);
  assert.equal(result.move, 'held');
  const withUnseen = structuredClone(original);
  withUnseen.chatSettings.threads.push(unseen);
  assert.deepEqual(file.data, withUnseen);
  assert.equal(file.writes, 0);
  assert.deepEqual(ids(result.conversations), ['1', '2', '3']);
  assert.match(lines(result.entries, 'Conversation move failed')[0].text, /"step":"commit"/);

  await result.settings.update('runtime', (r) => { r.cliPath = '/changed'; });
  assert.equal(file.data.settingsVersion, 4, 'option saves hold at version 4');
  file.beforeLoad = null;
  const next = await open(file, folder);
  assert.equal(next.move, 'committed');
  assert.ok(folder.files.has('9'));
  assert.equal('threads' in file.data.chatSettings, false);
});

test('a retry keeps a newer folder copy: the conversation shows the newer reply', async () => {
  const older = thread('1', { updated: 10 });
  const newer = thread('1', { updated: 50, messages: [...older.messages, message('late', 'user', 'saved after the failed move')] });
  const file = settingsFile(v4([older, thread('2')], '1'));
  const folder = memoryConversationStorage({ files: { 1: serializeConversation(newer) } });
  const result = await open(file, folder);
  assert.equal(result.move, 'committed');
  assert.ok(!folder.written.includes('1'), 'the newer copy is not overwritten');
  assert.equal(result.conversations.data.threads.find((t) => t.id === '1').messages.length, 3);
  assert.match(lines(result.entries, 'Conversation move finished')[0].text, /"written":1,"kept":1/);
});

test('an id that cannot be a file name is left out of the move, logged, and kept in the backup', async () => {
  const bad = thread('../evil');
  const original = v4([thread('1'), bad], '1');
  const file = settingsFile(original);
  const folder = memoryConversationStorage();
  const result = await open(file, folder);
  assert.equal(result.move, 'committed');
  assert.deepEqual(ids(result.conversations), ['1']);
  assert.deepEqual([...folder.files.keys()], ['1']);
  assert.ok(file.backups.get(BACKUP_NAME).includes('../evil'));
  const left = lines(result.entries, 'Conversation left out of the move');
  assert.equal(left.length, 1);
  assert.equal(left[0].level, 'warn');
  assert.match(left[0].text, /"reason":"id-not-a-file-name"/);
});

test('a malformed legacy conversation is left out as invalid and does not hold the commit', async () => {
  const original = v4([thread('1'), { id: '5', model: 'auto' }], '1');
  const file = settingsFile(original);
  const result = await open(file, memoryConversationStorage());
  assert.equal(result.move, 'committed');
  assert.match(lines(result.entries, 'Conversation left out of the move')[0].text, /"reason":"invalid"/);
});

test('a legacy conversation whose folder file cannot be read is left out, and the broken file is not overwritten', async () => {
  const file = settingsFile(v4([thread('1'), thread('2')], '1'));
  const folder = memoryConversationStorage({ files: { 2: '{oops' } });
  const result = await open(file, folder);
  assert.equal(result.move, 'committed');
  assert.equal(folder.files.get('2'), '{oops');
  assert.deepEqual(ids(result.conversations), ['1']);
  assert.match(lines(result.entries, 'Conversation left out of the move')[0].text, /"reason":"file-unreadable"/);
});

test('an unreadable data.json: settings read-only with defaults, conversations from the folder, nothing written', async () => {
  const file = settingsFile(v4());
  file.failLoad = new SyntaxError('Unexpected token');
  const folder = memoryConversationStorage({ files: { 7: serializeConversation(thread('7')) } });
  const result = await open(file, folder);
  assert.equal(result.move, 'none');
  assert.equal(result.settings.issue.kind, 'unreadable');
  assert.equal(result.settings.get('runtime').cliPathOverride, false);
  assert.deepEqual(ids(result.conversations), ['7']);
  assert.equal(file.backups.size, 0);
  await result.conversations.save('7');
  await result.settings.update('runtime', (r) => { r.cliPath = '/x'; });
  assert.equal(file.writes, 0);
});

test('a newer data.json: nothing is moved; conversations load and save from the folder', async () => {
  const newer = { ...v4(), settingsVersion: 6 };
  const file = settingsFile(newer);
  const folder = memoryConversationStorage({ files: { 7: serializeConversation(thread('7')) } });
  const result = await open(file, folder);
  assert.equal(result.move, 'none');
  assert.equal(result.settings.issue.kind, 'newer-version');
  assert.deepEqual(ids(result.conversations), ['7']);
  result.conversations.data.threads[0].messages.push(message('n', 'user', 'new'));
  await result.conversations.save('7');
  assert.equal(JSON.parse(folder.files.get('7')).messages.length, 3);
  assert.deepEqual(file.data, newer);
  assert.equal(file.backups.size, 0);
});

test('version 3 data is migrated to 4 in memory and moved', async () => {
  const original = { settingsVersion: 3, vaultToolsEnabled: true, chatSettings: { threads: [thread('1')], currentThreadId: '1', autoIncludeContext: true } };
  const file = settingsFile(original);
  const result = await open(file, memoryConversationStorage());
  assert.equal(result.move, 'committed');
  assert.equal(file.data.settingsVersion, 5);
  assert.equal(file.data.vaultWriteToolsEnabled, true);
  assert.equal('vaultToolsEnabled' in file.data, false);
  assert.deepEqual(ids(result.conversations), ['1']);
});

// ── conversation-delete: the backup goes once the move is done (design.md Decision 7) ──

test('backup: kept on the load that commits the move; removed on the next load, with one info line', async () => {
  const file = settingsFile(v4());
  const folder = memoryConversationStorage();
  const first = await open(file, folder);
  assert.equal(first.move, 'committed');
  assert.ok(file.backups.has(BACKUP_NAME), 'kept on the load that moved');
  const second = await open(file, folder);
  assert.equal(file.backups.has(BACKUP_NAME), false, 'removed once data.json is at version 5');
  const line = lines(second.entries, 'Removed the backup of the plugin data');
  assert.equal(line.length, 1);
  assert.equal(line[0].level, 'info');
  assert.deepEqual(second.conversations.data.threads.map((t) => t.id).sort(), ['1', '2', '3'], 'the conversations still show');
  const third = await open(file, folder);
  assert.equal(lines(third.entries, 'Removed the backup').length, 0, 'no line when there is no backup');
});

test('backup: kept when data.json cannot be read, and when the move failed', async () => {
  const unreadable = settingsFile({ settingsVersion: 5 });
  unreadable.backups.set(BACKUP_NAME, 'old');
  unreadable.failLoad = new Error('EACCES');
  await open(unreadable, memoryConversationStorage());
  assert.ok(unreadable.backups.has(BACKUP_NAME));

  const failed = settingsFile(v4());
  const folder = memoryConversationStorage();
  folder.fail('writeConversation', { id: '2' });
  const result = await open(failed, folder);
  assert.equal(result.move, 'failed');
  assert.ok(failed.backups.has(BACKUP_NAME));
});

test('backup: a failed removal warns, and the next load tries again', async () => {
  const file = settingsFile({ settingsVersion: 5 });
  file.backups.set(BACKUP_NAME, 'old');
  file.failRemoveBackup = new Error('EBUSY');
  const first = await open(file, memoryConversationStorage());
  const warn = lines(first.entries, 'Could not remove the backup of the plugin data');
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, 'warn');
  file.failRemoveBackup = null;
  await open(file, memoryConversationStorage());
  assert.equal(file.backups.has(BACKUP_NAME), false);
});
