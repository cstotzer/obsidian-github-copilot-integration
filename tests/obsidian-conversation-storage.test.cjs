// The Obsidian adapter of the ConversationStorage port (conversation-store,
// design.md Decisions 2 and 4) on a DataAdapter fake over node:fs in a temp
// folder. The fake mirrors probe 2: `write` is not atomic (fs.writeFile), and
// `rename` throws when the target exists. Also ObsidianSettingsStorage.backup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { ObsidianConversationStorage, InMemoryConversationStorage } = loadSource('adapters/obsidian/conversation-storage.ts');
const { ObsidianSettingsStorage } = loadSource('adapters/obsidian/settings-storage.ts');

const DIR = '.obsidian/plugins/copilot-agents';
const FOLDER = `${DIR}/conversations`;

/** A DataAdapter over a temp folder, with vault-relative '/' paths, as Obsidian's desktop adapter behaves. */
function fsAdapter(base) {
  const full = (p) => path.join(base, ...p.split('/'));
  const adapter = {
    calls: [],
    failures: [],
    fail(method, error, times = 1) { adapter.failures.push({ method, error, times }); },
    check(method) {
      const f = adapter.failures.find((x) => x.method === method && x.times > 0);
      if (f) { f.times--; throw f.error; }
    },
    async exists(p) { return fs.existsSync(full(p)); },
    async read(p) { adapter.calls.push(['read', p]); return fs.promises.readFile(full(p), 'utf8'); },
    async write(p, text) { adapter.calls.push(['write', p]); adapter.check('write'); await fs.promises.writeFile(full(p), text, 'utf8'); },
    async mkdir(p) { adapter.calls.push(['mkdir', p]); await fs.promises.mkdir(full(p), { recursive: true }); },
    async list(p) {
      const names = await fs.promises.readdir(full(p), { withFileTypes: true });
      return {
        files: names.filter((n) => n.isFile()).map((n) => `${p}/${n.name}`),
        folders: names.filter((n) => n.isDirectory()).map((n) => `${p}/${n.name}`),
      };
    },
    async rename(from, to) {
      adapter.calls.push(['rename', from, to]);
      adapter.check('rename');
      if (fs.existsSync(full(to))) throw new Error('Destination file already exists!');
      await fs.promises.rename(full(from), full(to));
    },
    async remove(p) { adapter.calls.push(['remove', p]); adapter.check('remove'); await fs.promises.unlink(full(p)); },
  };
  return adapter;
}

async function setup() {
  const base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'conversation-storage-'));
  await fs.promises.mkdir(path.join(base, ...DIR.split('/')), { recursive: true });
  const adapter = fsAdapter(base);
  const { logger, entries } = recordingLogger();
  const storage = new ObsidianConversationStorage(adapter, DIR, logger.forSource('conversation-history'), { retryDelayMs: 1 });
  const onDisk = (name) => {
    const p = path.join(base, ...FOLDER.split('/'), name);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  };
  const put = (name, text) => {
    fs.mkdirSync(path.join(base, ...FOLDER.split('/')), { recursive: true });
    fs.writeFileSync(path.join(base, ...FOLDER.split('/'), name), text);
  };
  return { base, adapter, storage, entries, onDisk, put, cleanup: () => fs.promises.rm(base, { recursive: true, force: true }) };
}

test('a missing folder lists no conversation and reads no list; nothing is created by reading', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  assert.deepEqual(await s.storage.listConversations(), []);
  assert.equal(await s.storage.readIndex(), null);
  assert.equal(await s.storage.readConversation('1'), null);
  assert.equal(fs.existsSync(path.join(s.base, ...FOLDER.split('/'))), false);
});

test('round trip: the first write creates the folder; conversations and the list read back; index.json is not a conversation', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  await s.storage.writeConversation('1764670000000', '{"a":1}');
  await s.storage.writeConversation('2', '{"b":2}');
  await s.storage.writeIndex('{"list":true}');
  assert.ok(s.adapter.calls.some(([m, p]) => m === 'mkdir' && p === FOLDER));
  assert.deepEqual((await s.storage.listConversations()).sort(), ['1764670000000', '2']);
  assert.equal(await s.storage.readConversation('2'), '{"b":2}');
  assert.equal(await s.storage.readIndex(), '{"list":true}');
  await s.storage.writeConversation('2', '{"b":3}');
  assert.equal(await s.storage.readConversation('2'), '{"b":3}', 'an existing file is replaced');
  assert.equal(s.onDisk('2.json.tmp'), null, 'no temporary file is left');
  await s.storage.removeConversation('2');
  assert.deepEqual(await s.storage.listConversations(), ['1764670000000']);
});

test('the replace writes a temporary file, removes the old one, then renames', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  await s.storage.writeConversation('1', 'old');
  s.adapter.calls.length = 0;
  await s.storage.writeConversation('1', 'new');
  const steps = s.adapter.calls.filter(([m]) => ['write', 'remove', 'rename'].includes(m));
  assert.deepEqual(steps, [['write', `${FOLDER}/1.json.tmp`], ['remove', `${FOLDER}/1.json`], ['rename', `${FOLDER}/1.json.tmp`, `${FOLDER}/1.json`]]);
});

test('crash during the temporary write: the old file is kept, the partial one removed (kept: old)', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  s.put('1.json', 'whole old');
  s.put('1.json.tmp', 'partial ne');
  assert.deepEqual(await s.storage.listConversations(), ['1']);
  assert.equal(await s.storage.readConversation('1'), 'whole old');
  assert.equal(s.onDisk('1.json.tmp'), null);
  const warn = s.entries.filter((e) => e.text.startsWith('Interrupted conversation write resolved'));
  assert.equal(warn.length, 1);
  assert.equal(warn[0].level, 'warn');
  assert.match(warn[0].text, /"kept":"old"/);
  assert.match(warn[0].text, /1\.json/);
});

test('crash between remove and rename: the temporary file becomes the conversation (kept: new)', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  s.put('1.json.tmp', 'whole new');
  assert.equal(await s.storage.readConversation('1'), 'whole new');
  assert.equal(s.onDisk('1.json'), 'whole new');
  assert.equal(s.onDisk('1.json.tmp'), null);
  assert.match(s.entries.find((e) => e.text.startsWith('Interrupted')).text, /"kept":"new"/);
});

test('leftovers are settled when listing, so a conversation that only has its temporary file is listed', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  s.put('1.json.tmp', 'whole new');
  s.put('2.json', 'two');
  assert.deepEqual((await s.storage.listConversations()).sort(), ['1', '2']);
  assert.equal(s.onDisk('1.json'), 'whole new');
});

test('the list\'s leftovers are settled too', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  s.put('index.json.tmp', '{"new":1}');
  assert.equal(await s.storage.readIndex(), '{"new":1}');
  assert.equal(s.onDisk('index.json'), '{"new":1}');
});

test('remove and rename are retried once (Windows locks a just-written file); a second failure rejects', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  await s.storage.writeConversation('1', 'a');
  s.adapter.fail('remove', Object.assign(new Error('EBUSY'), { code: 'EBUSY' }));
  s.adapter.fail('rename', Object.assign(new Error('EPERM'), { code: 'EPERM' }));
  await s.storage.writeConversation('1', 'b');
  assert.equal(s.onDisk('1.json'), 'b');
  s.adapter.fail('rename', new Error('EPERM'), 2);
  await assert.rejects(s.storage.writeConversation('1', 'c'), /EPERM/);
  // The cut-off replace is settled on the next read: the new text was whole.
  assert.equal(await s.storage.readConversation('1'), 'c');
});

test('a failed temporary write rejects and leaves the old file whole', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  await s.storage.writeConversation('1', 'old');
  s.adapter.fail('write', new Error('ENOSPC'));
  await assert.rejects(s.storage.writeConversation('1', 'new'), /ENOSPC/);
  assert.equal(await s.storage.readConversation('1'), 'old');
});

test('other files in the folder are not conversations', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  s.put('1.json', 'x');
  s.put('notes.txt', 'y');
  s.put('index.json', '{}');
  assert.deepEqual(await s.storage.listConversations(), ['1']);
});

test('the in-memory fallback keeps conversations for the session', async () => {
  const storage = new InMemoryConversationStorage();
  assert.deepEqual(await storage.listConversations(), []);
  await storage.writeConversation('1', 'a');
  await storage.writeIndex('i');
  assert.deepEqual(await storage.listConversations(), ['1']);
  assert.equal(await storage.readConversation('1'), 'a');
  assert.equal(await storage.readIndex(), 'i');
  await storage.removeConversation('1');
  assert.equal(await storage.readConversation('1'), null);
});

// ── ObsidianSettingsStorage.backup ────────────────────────────────────────────

test('backup copies data.json\'s exact text, and a second call keeps the first backup', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  const dataPath = path.join(s.base, ...DIR.split('/'), 'data.json');
  const backupPath = path.join(s.base, ...DIR.split('/'), 'data.json.bak-v4');
  fs.writeFileSync(dataPath, '{\n  "settingsVersion": 4,\n  "x": "é"\n}');
  const settings = new ObsidianSettingsStorage({ manifest: { dir: DIR }, app: { vault: { adapter: s.adapter } } });
  await settings.backup('data.json.bak-v4');
  assert.equal(fs.readFileSync(backupPath, 'utf8'), '{\n  "settingsVersion": 4,\n  "x": "é"\n}');
  fs.writeFileSync(dataPath, '{"changed":true}');
  await settings.backup('data.json.bak-v4');
  assert.equal(fs.readFileSync(backupPath, 'utf8'), '{\n  "settingsVersion": 4,\n  "x": "é"\n}', 'the first backup is kept');
});

test('backup rejects without a plugin folder or without data.json', async (t) => {
  const s = await setup();
  t.after(s.cleanup);
  await assert.rejects(new ObsidianSettingsStorage({ manifest: {}, app: { vault: { adapter: s.adapter } } }).backup('b'));
  await assert.rejects(new ObsidianSettingsStorage({ manifest: { dir: DIR }, app: { vault: { adapter: s.adapter } } }).backup('b'));
});
