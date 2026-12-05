// Writes to the plugin data file (data.json) and to the conversation storage:
// plugin options and conversations are saved apart since conversation-store
// (ADR 0025), each without touching the other.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');
const { activeNoteMocks } = require('./helpers/active-note-stub.cjs');
const { pluginDisk } = require('./helpers/plugin-disk.cjs');
const { serializeConversation, serializeIndex } = loadSource('core/conversation-history/format.ts');

const notices = [];
const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  ...activeNoteMocks,
  // The write diff's CodeMirror view (vault-write-tools); renderer tests load the real one.
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, SuggestModal: class {}, ItemView: class {},
    Notice: class { constructor(message) { notices.push(message); } },
  },
  '@microsoft/copilot-sdk': { CopilotClient: class {}, RuntimeConnection: {} },
  './core/chat-session/session-manager': { ChatSessionManager: class {} },
  './ui/editor/spinner-plugin': {},
  './ui/editor/change-highlights': { changeHighlights: () => ({ extension: {}, refresh() {} }) },
  './ui/editor/request-position-tracker': {},
  './inline-edit-popup': {},
  './ui/editor/inline-diff-view': {},
  './core/turn/run-turn': {},
  fs: { existsSync: () => false, mkdirSync: () => {} },
};
// editor-actions.ts imports the editor modules by their own paths and main.ts by ui/editor/...; loadSource matches the specifier as written, so one stub sits under each.
mocks['./spinner-plugin'] = mocks['./ui/editor/spinner-plugin'];
mocks['./change-highlights'] = mocks['./ui/editor/change-highlights'];
mocks['./request-position-tracker'] = mocks['./ui/editor/request-position-tracker'];
mocks['./inline-diff-view'] = mocks['./ui/editor/inline-diff-view'];
mocks['../../core/turn/run-turn'] = mocks['./core/turn/run-turn'];

const { CopilotChatView } = loadSource('ui/chat/chat-view.ts', mocks);
mocks['./ui/chat/chat-view'] = { CopilotChatView, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' };
mocks['./chat-view'] = mocks['./ui/chat/chat-view'];
const Plugin = loadSource('main.ts', mocks).default;
const { useRecordingLogger } = require('./helpers/recording-log.cjs');

/** A plugin on an in-memory data.json and conversation folder (tests/helpers/plugin-disk.cjs). */
async function createPlugin(initial, disk = pluginDisk(initial)) {
  const plugin = Object.create(Plugin.prototype);
  plugin.logged = useRecordingLogger(plugin);
  notices.length = 0;
  await plugin.loadSettings(disk.ports);
  await plugin.conversations.whenIdle();
  disk.conversations.calls.length = 0;
  return { plugin, file: disk };
}

// ── Harness: how a plugin option and the conversations are changed and saved ──

const SECTION_OF = { cliPathOverride: 'runtime', cliPath: 'runtime', defaultModel: 'actions', actions: 'actions' };

/** Changes one plugin option as the settings tab does, and saves it. */
function setOption(plugin, key, value) {
  const section = SECTION_OF[key];
  plugin.settingsStore.get(section)[key] = value;
  return plugin.settingsStore.save(section);
}

/** A chat view of `plugin`, as far as saving goes. */
async function chatView(plugin) {
  plugin.chatViewsInstance ??= { shownElsewhere: () => false }; // no workspace in this test's app
  const chat = new CopilotChatView({}, plugin.chatViewHost());
  await chat.loadSettings();
  return chat;
}

const conversation = (id, text = 'hi') => ({ id, messages: [{ id: `${id}-m`, role: 'user', content: text, timestamp: 1 }], model: 'auto', created: Number(id), updated: Number(id) });

/** A disk with `count` saved conversations at version 5. */
function diskWith(count, options = {}) {
  const disk = pluginDisk({ settingsVersion: 5, defaultModel: 'gpt-x', cliPath: '/bin/copilot', chatSettings: { autoIncludeContext: true }, ...options });
  const threads = Array.from({ length: count }, (_, i) => conversation(String(i + 1)));
  for (const t of threads) disk.conversations.files.set(t.id, serializeConversation(t));
  disk.conversations.index = serializeIndex({ threads, currentThreadId: '1' });
  return disk;
}

const writes = (disk) => disk.conversations.calls.filter(([m]) => m.startsWith('write'));

// ── conversation-history: "Saving a conversation leaves the others and the plugin options untouched" ──

test('a reply in one of 200 conversations writes only that conversation and the list, never data.json', async () => {
  const { plugin, file } = await createPlugin(undefined, diskWith(200));
  const chat = await chatView(plugin);
  const before = structuredClone(file.data);
  const t = plugin.chatData.threads.find((x) => x.id === '57');
  t.messages.push({ id: 'r', role: 'assistant', content: 'reply', timestamp: 2 });
  await chat.conversations.save('57');
  assert.deepEqual(writes(file), [['writeConversation', '57'], ['writeIndex']]);
  assert.equal(file.writes, 0);
  assert.deepEqual(file.data, before);
});

test('an option change with conversations saved writes no conversation', async () => {
  const { plugin, file } = await createPlugin(undefined, diskWith(3));
  await setOption(plugin, 'cliPathOverride', true);
  assert.equal(file.data.cliPathOverride, true);
  assert.deepEqual(file.conversations.calls, []);
});

test('the plugin data file holds no message, prompt or reply text after a reply is saved', async () => {
  const { plugin, file } = await createPlugin(undefined, diskWith(1));
  const chat = await chatView(plugin);
  plugin.chatData.threads[0].messages.push({ id: 'r', role: 'assistant', content: 'SECRET REPLY', timestamp: 2 });
  await chat.conversations.save('1');
  await setOption(plugin, 'cliPath', '/x');
  assert.ok(!JSON.stringify(file.data).includes('SECRET REPLY'));
  assert.ok(!JSON.stringify(file.data).includes('"content"'));
  assert.ok(file.conversations.files.get('1').includes('SECRET REPLY'));
});

// ── plugin-settings ───────────────────────────────────────────────────────────

test('saving plugin options on an empty file writes just the options', async () => {
  const { plugin, file } = await createPlugin();
  await setOption(plugin, 'cliPath', '');
  assert.deepEqual(file.data, { ...plugin.settingsStore.get('runtime'), settingsVersion: 5 });
});

test('a conversation save and an options save started together are both kept', async () => {
  const { plugin, file } = await createPlugin(undefined, diskWith(1));
  const chat = await chatView(plugin);
  plugin.chatData.threads[0].model = 'gpt-new';
  await Promise.all([chat.conversations.save('1'), setOption(plugin, 'defaultModel', 'gpt-new')]);
  assert.equal(file.data.defaultModel, 'gpt-new');
  assert.equal(JSON.parse(file.conversations.files.get('1')).model, 'gpt-new');
  assert.equal(file.writes, 1);
});

test('a failed options write rejects its caller; conversation saves are not affected', async () => {
  const { plugin, file } = await createPlugin(undefined, diskWith(1));
  const chat = await chatView(plugin);
  file.failNextSave = new Error('disk full');
  const failing = setOption(plugin, 'cliPath', '/x');
  const conversationSave = chat.conversations.save('1');
  await assert.rejects(failing, /disk full/);
  await conversationSave;
  assert.deepEqual(writes(file).map(([m]) => m), ['writeConversation', 'writeIndex']);
  assert.deepEqual(notices, [], 'no conversation save failed');
});

// ── conversation-history: "A save that fails is reported once per run" (tasks.md 5.2) ──

test('two failed saves from two chat views show one notice; both are logged; a new load shows it again', async () => {
  const disk = diskWith(2);
  disk.conversations.fail('writeConversation', { error: new Error('ENOSPC: disk full') });
  const { plugin } = await createPlugin(undefined, disk);
  const first = await chatView(plugin);
  const second = await chatView(plugin);
  await first.conversations.save('1');
  await second.conversations.save('2');
  const shown = notices.filter((n) => /could not save a conversation/.test(n));
  assert.equal(shown.length, 1);
  assert.match(shown[0], /See the log/);
  const logged = plugin.logged.filter((e) => e.text.startsWith('Could not save the conversation'));
  assert.equal(logged.length, 2);
  assert.ok(logged.every((e) => e.level === 'error' && e.source === 'conversation-history'));
  assert.match(logged[0].text, /"id":"1"/);
  assert.match(logged[1].text, /"id":"2"/);
  assert.match(logged[0].text, /ENOSPC/);

  // The next run (a new plugin load) reports its first failure again.
  const { plugin: next } = await createPlugin(undefined, disk);
  await (await chatView(next)).conversations.save('1');
  assert.equal(notices.filter((n) => /could not save a conversation/.test(n)).length, 1);
});

test('a session id recorded for a conversation is saved with it', async () => {
  const disk = diskWith(1);
  const { plugin } = await createPlugin(undefined, disk);
  await plugin.conversations.recordSession('1', 'sess-1');
  assert.deepEqual(JSON.parse(disk.conversations.files.get('1')).sessionIds, ['sess-1']);
});

// ── conversation-history: notices on load (design.md Decision 11) ─────────────

test('a load with an unreadable and a newer conversation shows one notice each', async () => {
  const disk = diskWith(2);
  disk.conversations.files.set('3', '{oops');
  disk.conversations.files.set('4', '{oops too');
  disk.conversations.files.set('5', JSON.stringify({ formatVersion: 2, ...conversation('5') }));
  await createPlugin(undefined, disk);
  assert.deepEqual(notices, [
    'Copilot Agents could not read 2 saved conversations. They were left as they are; see the log.',
    '1 conversation was saved by a newer version of Copilot Agents. Changes to it will not be saved until you update.',
  ]);
  notices.length = 0;
  disk.conversations.files.delete('4');
  await createPlugin(undefined, disk);
  assert.equal(notices[0], 'Copilot Agents could not read 1 saved conversation. It was left as it is; see the log.');
});

test('a load without a plugin folder keeps conversations in memory and logs one error', async () => {
  const plugin = Object.create(Plugin.prototype);
  const logged = useRecordingLogger(plugin);
  const disk = pluginDisk(null);
  await plugin.loadSettings({ settingsStorage: disk.settingsStorage });
  const errors = logged.filter((e) => e.level === 'error' && e.source === 'conversation-history');
  assert.equal(errors.length, 1);
  assert.match(errors[0].text, /kept in memory/);
  plugin.chatData.threads.push(conversation('1'));
  await plugin.conversations.save('1');
  assert.deepEqual(plugin.chatData.threads.map((t) => t.id), ['1']);
});

// ── cli-environment-and-discovery task 6.3: "Environment variables" stay out of data.json and the log ──

const { ObsidianSecretStore } = loadSource('adapters/obsidian/secret-store.ts', mocks);

function secretStorage() {
  const secrets = new Map();
  return { secrets, setSecret: (id, v) => secrets.set(id, v), getSecret: (id) => secrets.get(id) ?? null, listSecrets: () => [...secrets.keys()] };
}

test('environment variables are kept in secret storage: the saved data has no value, and the log masks it', async () => {
  const { plugin, file } = await createPlugin({ settingsVersion: 2 });
  const entries = useRecordingLogger(plugin);
  const storage = secretStorage();
  plugin.useSecretStore(new ObsidianSecretStore({ secretStorage: storage }));
  const context = plugin.createSettingTab().context;
  assert.equal(context.environmentVariables.available(), true);
  context.environmentVariables.set('MY_API_KEY=s3cr3t-value\nSHORT=abc');
  await setOption(plugin, 'cliPath', '/x');
  assert.equal(storage.secrets.get('copilot-agents-cli-environment'), 'MY_API_KEY=s3cr3t-value\nSHORT=abc');
  assert.ok(!JSON.stringify(file.data).includes('s3cr3t-value'), 'no value in data.json');
  assert.equal(context.environmentVariables.get(), 'MY_API_KEY=s3cr3t-value\nSHORT=abc');
  plugin.logger.forSource('runtime-connection').debug('value s3cr3t-value in a line');
  assert.ok(!entries.some((e) => e.text.includes('s3cr3t-value')), 'the value is masked in the log');
});

test('values already in secret storage are registered as log secrets when the store is attached', async () => {
  const { plugin } = await createPlugin({ settingsVersion: 2 });
  const entries = useRecordingLogger(plugin);
  const storage = secretStorage();
  storage.setSecret('copilot-agents-cli-environment', 'TOKEN=already-there-1234');
  plugin.useSecretStore(new ObsidianSecretStore({ secretStorage: storage }));
  plugin.logger.forSource('runtime-connection').info('TOKEN is already-there-1234');
  assert.ok(!entries.some((e) => e.text.includes('already-there-1234')));
});

test('a change of the variables notifies the runtime manager', async () => {
  const { plugin } = await createPlugin({ settingsVersion: 2 });
  let notified = 0;
  plugin.runtime = { notifyLaunchInputChanged: () => { notified++; } };
  plugin.useSecretStore(new ObsidianSecretStore({ secretStorage: secretStorage() }));
  plugin.createSettingTab().context.environmentVariables.set('A=1');
  assert.equal(notified, 1);
});

test('without secret storage (Obsidian before 1.11.4) the setting is unavailable and empty', async () => {
  const { plugin } = await createPlugin({ settingsVersion: 2 });
  plugin.useSecretStore(new ObsidianSecretStore({}));
  const context = plugin.createSettingTab().context;
  assert.equal(context.environmentVariables.available(), false);
  assert.equal(context.environmentVariables.get(), '');
});
