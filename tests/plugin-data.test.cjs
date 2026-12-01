// Writes to the plugin data file (data.json): plugin options and chat history
// share one file and one serialized write path (fix-settings-overwrite).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  // The write diff's CodeMirror view (vault-write-tools); renderer tests load the real one.
  './diff-view': { mountDiffView: () => ({ destroy() {} }) },
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, ItemView: class {}, Notice: class {},
  },
  '@microsoft/copilot-sdk': { CopilotClient: class {}, RuntimeConnection: {} },
  './core/chat-session/session-manager': { ChatSessionManager: class {} },
  './chatTypes': { VIEW_TYPE_COPILOT_CHAT: 'copilot-chat', DEFAULT_CHAT_SETTINGS: {} },
  './spinnerPlugin': {},
  './requestPositionTracker': {},
  './inlineEditPopup': {},
  './inlineDiffView': {},
  './sessionPolicy': {},
  './core/turn/run-turn': {},
  fs: { existsSync: () => false, mkdirSync: () => {} },
};

const { CopilotChatView } = loadSource('chatView.ts', mocks);
mocks['./chatView'] = { CopilotChatView, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' };
const Plugin = loadSource('main.ts', mocks).default;

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A plugin whose loadData/saveData work on an in-memory "file"; loads take a tick, like real I/O. */
async function createPlugin(initial) {
  const plugin = Object.create(Plugin.prototype);
  const file = { data: initial === undefined ? null : structuredClone(initial), writes: 0, failNext: null };
  plugin.loadData = async () => {
    await tick();
    return file.data === null ? null : structuredClone(file.data);
  };
  plugin.saveData = async (data) => {
    await tick();
    if (file.failNext) {
      const error = file.failNext;
      file.failNext = null;
      throw error;
    }
    file.data = structuredClone(data);
    file.writes++;
  };
  await plugin.loadSettings();
  return { plugin, file };
}

// ── Harness: how a plugin option and the conversations are changed and saved ──

const SECTION_OF = { cliPathOverride: 'runtime', cliPath: 'runtime', defaultModel: 'actions', actions: 'actions' };

/** Changes one plugin option as the settings tab does, and saves it. */
function setOption(plugin, key, value) {
  const section = SECTION_OF[key];
  plugin.settingsStore.get(section)[key] = value;
  return plugin.settingsStore.save(section);
}

/** The options a save of `cliPathOverride`'s section writes. */
function runtimeOptions(plugin) {
  return { ...plugin.settingsStore.get('runtime') };
}

/** Replaces the chat data as the chat view does when it saves conversations. */
function saveChat(plugin, chatData) {
  Object.assign(plugin.settingsStore.get('chat'), structuredClone(chatData));
  return plugin.settingsStore.save('chat');
}

// Chat data in the shape of settings version 2 (the chat default model is a plugin option).
const savedChat = { threads: [{ id: 't1', messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 1 }], model: 'auto', created: 1, updated: 1 }], currentThreadId: 't1', autoIncludeContext: true };

test('saving plugin options keeps the saved conversations', async () => {
  const { plugin, file } = await createPlugin({ defaultModel: 'auto', chatSettings: savedChat });
  await setOption(plugin, 'cliPathOverride', true);
  assert.equal(file.data.cliPathOverride, true);
  assert.deepEqual(file.data.chatSettings, savedChat);
});

test('saving plugin options on an empty file writes just the options', async () => {
  const { plugin, file } = await createPlugin();
  await setOption(plugin, 'cliPath', '');
  assert.deepEqual(file.data, { ...runtimeOptions(plugin), settingsVersion: 3 });
});

test('saving conversations keeps the plugin options', async () => {
  const { plugin, file } = await createPlugin({ defaultModel: 'gpt-x', cliPathOverride: true, cliPath: '/bin/copilot', actions: [] });
  await saveChat(plugin, savedChat);
  assert.equal(file.data.defaultModel, 'gpt-x');
  assert.equal(file.data.cliPath, '/bin/copilot');
  assert.deepEqual(file.data.chatSettings, savedChat);
});

test('the chat view saves through the plugin and keeps the plugin options', async () => {
  const { plugin, file } = await createPlugin({ defaultModel: 'gpt-x', actions: [] });
  const chat = Object.create(CopilotChatView.prototype);
  chat.plugin = plugin;
  await chat.loadSettings();
  Object.assign(chat.settings, structuredClone(savedChat));
  await chat.saveSettings();
  assert.equal(file.data.defaultModel, 'gpt-x');
  assert.deepEqual(file.data.chatSettings, savedChat);
});

test('a conversation save and an options save started together are both kept', async () => {
  const { plugin, file } = await createPlugin({ defaultModel: 'auto', actions: [] });
  const both = Promise.all([saveChat(plugin, savedChat), setOption(plugin, 'defaultModel', 'gpt-new')]);
  await both;
  assert.equal(file.data.defaultModel, 'gpt-new');
  assert.deepEqual(file.data.chatSettings, savedChat);
  assert.equal(file.writes, 2);

  // The other order as well.
  const newerChat = { ...savedChat, currentThreadId: null };
  await Promise.all([setOption(plugin, 'defaultModel', 'gpt-newer'), saveChat(plugin, newerChat)]);
  assert.equal(file.data.defaultModel, 'gpt-newer');
  assert.deepEqual(file.data.chatSettings, newerChat);
});

test('a failed write rejects its caller and the next write still runs', async () => {
  const { plugin, file } = await createPlugin({ defaultModel: 'auto', actions: [] });
  file.failNext = new Error('disk full');
  const failing = saveChat(plugin, savedChat);
  const next = setOption(plugin, 'cliPath', '/x');
  await assert.rejects(failing, /disk full/);
  await next;
  assert.equal(file.data.defaultModel, 'auto');
  assert.equal(file.data.chatSettings, undefined, 'the failed chat save wrote nothing');
  await saveChat(plugin, savedChat);
  assert.deepEqual(file.data.chatSettings, savedChat);
});

// ── cli-environment-and-discovery task 6.3: "Environment variables" stay out of data.json and the log ──

const { ObsidianSecretStore } = loadSource('adapters/obsidian/secret-store.ts', mocks);
const { useRecordingLogger } = require('./helpers/recording-log.cjs');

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
