const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { useRecordingLogger } = require('./helpers/recording-log.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');

const notices = [];
class Notice {
  constructor(message) {
    notices.push(message);
  }
}
let nextClient;
let lastClientOptions;
class CopilotClient {
  constructor(options) {
    lastClientOptions = options;
    return nextClient;
  }
}

// Tests never touch the real file system.
const createdDirectories = [];
let mkdirError = null;
const fsStub = {
  existsSync: () => false,
  mkdirSync: (dir, options) => {
    if (mkdirError) throw mkdirError;
    createdDirectories.push({ dir, options });
  },
};

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, ItemView: class {}, Notice, FileSystemAdapter: class {},
  },
  '@microsoft/copilot-sdk': {
    CopilotClient,
    RuntimeConnection: {
      forSpawnedStdio: (options) => options,
      forSpawnedTcp: (options) => options,
    },
  },
  './chatSession': {},
  './chatTypes': { VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  './spinnerPlugin': {},
  './requestPositionTracker': {},
  './inlineEditPopup': {},
  './inlineDiffView': {},
  // Turns are covered in turn-runner and chat-turns tests; here a turn just ends.
  './turnRunner': { runTurn: async () => ({ status: 'failed', text: '', error: 'stub turn' }) },
  fs: fsStub,
};
const sessionPolicy = loadSource('sessionPolicy.ts', mocks);
mocks['./sessionPolicy'] = sessionPolicy;
const { CopilotChatView } = loadSource('chatView.ts', mocks);
mocks['./chatView'] = { CopilotChatView, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' };
const Plugin = loadSource('main.ts', mocks).default;

function createPlugin() {
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  plugin.settingsStore = storeWith({ cliPathOverride: true, cliPath: '/test/copilot' });
  plugin.copilotClient = null;
  plugin.availableModels = [];
  const chat = Object.create(CopilotChatView.prototype);
  chat.plugin = plugin;
  chat.settings = { currentThreadId: null, threads: [], defaultChatModel: 'auto' };
  chat.modelSelect = {
    options: [],
    value: '',
    empty() { this.options = []; },
    createEl(_tag, option) {
      const element = { value: option.value, text: option.text };
      this.options.push(element);
      return element;
    },
  };
  chat.destroyedSessions = [];
  chat.sessionManager = {
    destroySession: async (threadId) => { chat.destroyedSessions.push(threadId); },
    destroyAllSessions: async () => { chat.destroyedSessions.push('*'); },
  };
  chat.saveCount = 0;
  chat.saveSettings = async () => { chat.saveCount++; };
  plugin.app = { workspace: { getLeavesOfType: () => [{ view: chat }] } };
  return { plugin, chat };
}

test('a failed startup catalog fetch can be retried and updates open chat', async () => {
  notices.length = 0;
  let attempts = 0;
  nextClient = {
    start: async () => {},
    listModels: async () => {
      if (++attempts === 1) throw new Error('network unavailable');
      return [
        { id: 'auto', name: 'Auto' },
        { id: 'disabled', name: 'Disabled', policy: { state: 'disabled' } },
      ];
    },
  };
  const { plugin, chat } = createPlugin();
  await plugin.initializeCopilotClient();
  assert.deepEqual(plugin.availableModels, []);
  assert.ok(notices.some((message) => message.includes('network unavailable')));

  await plugin.fetchModels();
  assert.deepEqual(plugin.availableModels, [{ id: 'auto', name: 'Auto' }]);
  assert.deepEqual(chat.modelSelect.options, [{ value: 'auto', text: 'Auto' }]);
  assert.equal(chat.modelSelect.value, 'auto');
});

test('a response from an old connection cannot replace the current catalog', async () => {
  const { plugin, chat } = createPlugin();
  let resolveModels;
  plugin.copilotClient = {
    listModels: () => new Promise((resolve) => { resolveModels = resolve; }),
  };
  const pending = plugin.fetchModels();
  plugin.copilotClient = {};
  plugin.availableModels = [{ id: 'new', name: 'New' }];
  resolveModels([{ id: 'old', name: 'Old' }]);
  await assert.rejects(pending, /connection changed/);
  assert.deepEqual(plugin.availableModels, [{ id: 'new', name: 'New' }]);
  assert.deepEqual(chat.modelSelect.options, []);
});

test('an empty catalog is reported as an error and does not erase existing models', async () => {
  const { plugin } = createPlugin();
  plugin.copilotClient = { listModels: async () => [] };
  plugin.availableModels = [{ id: 'existing', name: 'Existing' }];
  await assert.rejects(plugin.fetchModels(), /No available models/);
  assert.deepEqual(plugin.availableModels, [{ id: 'existing', name: 'Existing' }]);
});

test('a refreshed catalog without the thread model closes its session and saves the fallback', async () => {
  const { plugin, chat } = createPlugin();
  chat.settings.threads = [{ id: 't1', model: 'gone', messages: [] }];
  chat.settings.currentThreadId = 't1';
  chat.currentThreadId = 't1';
  plugin.copilotClient = { listModels: async () => [{ id: 'auto', name: 'Auto' }] };
  await plugin.fetchModels();
  assert.equal(chat.settings.threads[0].model, 'auto');
  assert.deepEqual(chat.destroyedSessions, ['t1']);
  assert.equal(chat.saveCount, 1);
});

test('a refreshed catalog that still has the thread model keeps its session', async () => {
  const { plugin, chat } = createPlugin();
  chat.settings.threads = [{ id: 't1', model: 'auto', messages: [] }];
  chat.settings.currentThreadId = 't1';
  chat.currentThreadId = 't1';
  plugin.copilotClient = { listModels: async () => [{ id: 'auto', name: 'Auto' }] };
  await plugin.fetchModels();
  assert.deepEqual(chat.destroyedSessions, []);
  assert.equal(chat.saveCount, 0);
});

test('reconnecting closes chat sessions before stopping the old client', async () => {
  const { plugin, chat } = createPlugin();
  const order = [];
  chat.sessionManager.destroyAllSessions = async () => { order.push('sessions closed'); };
  plugin.copilotClient = { stop: async () => { order.push('client stopped'); } };
  nextClient = { start: async () => {}, listModels: async () => [{ id: 'auto', name: 'Auto' }] };
  await plugin.initializeCopilotClient();
  assert.deepEqual(order, ['sessions closed', 'client stopped']);
  assert.equal(plugin.copilotClient, nextClient);
});

test('the CLI process starts in the plugin-owned working directory', async () => {
  createdDirectories.length = 0;
  mkdirError = null;
  nextClient = { start: async () => {}, listModels: async () => [{ id: 'auto', name: 'Auto' }] };
  const { plugin } = createPlugin();
  await plugin.initializeCopilotClient();
  assert.equal(createdDirectories.length, 1);
  const { dir, options } = createdDirectories[0];
  assert.match(dir, /copilot-agents[\\/]workspace$/);
  assert.deepEqual(options, { recursive: true });
  assert.equal(lastClientOptions.runtime.workingDirectory, dir);
  assert.equal(plugin.workspaceDirectory, dir);
});

test('a working directory that cannot be created stops the start', async () => {
  notices.length = 0;
  mkdirError = new Error('EACCES: permission denied');
  lastClientOptions = undefined;
  nextClient = { start: async () => { throw new Error('must not start'); } };
  const { plugin } = createPlugin();
  try {
    await plugin.initializeCopilotClient();
  } finally {
    mkdirError = null;
  }
  assert.equal(plugin.copilotClient, null);
  assert.equal(plugin.workspaceDirectory, null);
  assert.equal(lastClientOptions, undefined);
  assert.ok(notices.some((message) =>
    message.includes('copilot-agents') && message.includes('EACCES')));
});

test('chat sessions deny tools and run in the plugin-owned working directory', async () => {
  const { ChatSessionManager } = loadSource('chatSession.ts', mocks);
  const createdWith = [];
  const plugin = {
    workspaceDirectory: '/state/copilot-agents/workspace',
    copilotClient: {
      createSession: async (config) => {
        createdWith.push(config);
        return { on: () => () => {} };
      },
    },
  };
  const manager = new ChatSessionManager(plugin, { error() {}, warn() {}, info() {}, debug() {} });
  await manager.getOrCreateSession({ id: 't1', model: 'auto', messages: [] });
  assert.equal(createdWith.length, 1);
  assert.equal(createdWith[0].permissions.onRequest, sessionPolicy.denyAllTools);
  assert.equal(createdWith[0].workingDirectory, '/state/copilot-agents/workspace');
});

test('editor-action sessions deny tools and run in the plugin-owned working directory', async () => {
  const createdWith = [];
  const tracker = mocks['./requestPositionTracker'];
  Object.assign(tracker, {
    trackSelectionRange: () => null,
    getTrackedRange: () => null,
    releaseTrackedRange: () => {},
  });
  const { plugin } = createPlugin();
  plugin.workspaceDirectory = '/state/copilot-agents/workspace';
  plugin.abortControllers = [];
  plugin.app.workspace.updateOptions = () => {};
  plugin.copilotClient = {
    createSession: async (config) => {
      createdWith.push(config);
      return { on: () => () => {}, sendAndWait: async () => undefined, disconnect: async () => {} };
    },
  };
  const editor = {
    getSelection: () => 'some text',
    getCursor: () => ({ line: 0, ch: 0 }),
    posToOffset: () => 0,
    replaceRange: () => { throw new Error('nothing should be inserted'); },
    cm: { plugin: () => undefined },
  };
  await plugin.executeAction(editor, { name: 'Generate code', icon: '', system: 'sys', prompt: 'p', replaceSelection: false });
  assert.equal(createdWith.length, 1);
  assert.equal(createdWith[0].permissions.onRequest, sessionPolicy.denyAllTools);
  assert.equal(createdWith[0].workingDirectory, '/state/copilot-agents/workspace');
});

// ── Baseline next to the replaced console calls (diagnostics-logging, task 1.2) ──
// "A missing CLI is reported and nothing starts" is covered in cli-discovery.test.cjs,
// which stubs the PATH lookup.

test('a failed CLI start shows the error and loads no catalog', async () => {
  notices.length = 0;
  let listed = 0;
  nextClient = {
    start: async () => { throw new Error('spawn EACCES'); },
    listModels: async () => { listed++; return [{ id: 'auto', name: 'Auto' }]; },
  };
  const { plugin } = createPlugin();
  await plugin.initializeCopilotClient();
  assert.ok(notices.some((message) => message === 'Copilot failed to initialize: spawn EACCES'));
  assert.equal(listed, 0);
  assert.deepEqual(plugin.availableModels, []);
});

test('a catalog that fails at start is reported with a hint to retry in the settings', async () => {
  notices.length = 0;
  nextClient = { start: async () => {}, listModels: async () => { throw new Error('offline'); } };
  const { plugin } = createPlugin();
  await plugin.initializeCopilotClient();
  assert.ok(notices.some((message) => message.includes('offline') && message.includes('Retry in plugin settings')));
  assert.equal(plugin.copilotClient, nextClient);
});

test('unloading the plugin stops the CLI', async () => {
  const { plugin } = createPlugin();
  let stops = 0;
  plugin.abortControllers = [];
  plugin.copilotClient = { stop: async () => { stops++; } };
  plugin.onunload();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stops, 1);
});

// ── runtime-connection "The CLI starts with the plugin's log level" (task 5.2) ──

const startedClient = () => ({ start: async () => {}, stop: async () => {}, listModels: async () => [{ id: 'auto', name: 'Auto' }] });

test('the CLI starts with log level info by default', async () => {
  nextClient = startedClient();
  const { plugin } = createPlugin();
  await plugin.initializeCopilotClient();
  assert.deepEqual(lastClientOptions.observability, { logLevel: 'info' });
});

test('"Log level" warn starts the CLI with warning', async () => {
  nextClient = startedClient();
  const { plugin } = createPlugin();
  plugin.settingsStore.get('diagnostics').logLevel = 'warn';
  await plugin.initializeCopilotClient();
  assert.deepEqual(lastClientOptions.observability, { logLevel: 'warning' });
});

test('a level change alone keeps the running CLI; Reconnect starts the new one with the new level', async () => {
  let stops = 0;
  const first = { ...startedClient(), stop: async () => { stops++; } };
  nextClient = first;
  const { plugin } = createPlugin();
  plugin.manifest = { id: 'copilot-agents' };
  plugin.app.vault = { getName: () => 'Vault', adapter: {} };
  plugin.startDiagnostics();
  await plugin.initializeCopilotClient();
  const optionsAtStart = lastClientOptions;

  await plugin.settingsStore.update('diagnostics', (d) => { d.logLevel = 'debug'; });
  assert.equal(plugin.logger.level, 'debug', 'the plugin uses the new level at once');
  assert.equal(lastClientOptions, optionsAtStart, 'no new client');
  assert.equal(stops, 0, 'the running CLI is not stopped');
  assert.equal(plugin.copilotClient, first);

  nextClient = startedClient();
  await plugin.initializeCopilotClient();
  assert.equal(stops, 1);
  assert.deepEqual(lastClientOptions.observability, { logLevel: 'debug' });
  await plugin.diagnostics.close();
});

// ── diagnostics-logging "Messages the plugin already reports are logged" (task 6.1) ──


test('log: a failed start is logged at error with the error as a detail, redacted', async () => {
  const token = 'ghp_' + 'T'.repeat(36);
  nextClient = { start: async () => { throw new Error(`spawn failed for ${token}`); }, listModels: async () => [] };
  const { plugin } = createPlugin();
  const entries = useRecordingLogger(plugin);
  await plugin.initializeCopilotClient();
  const entry = entries.find((e) => e.text.startsWith('Failed to initialize Copilot SDK client:'));
  assert.equal(entry.level, 'error');
  assert.equal(entry.source, 'runtime-connection');
  assert.match(entry.text, /^Failed to initialize Copilot SDK client: Error: spawn failed for \[REDACTED\]/);
  assert.ok(!entry.text.includes(token));
});

test('log: a catalog that fails at start is logged at error; a loaded one at info with the count', async () => {
  nextClient = { start: async () => {}, listModels: async () => { throw new Error('offline'); } };
  const { plugin } = createPlugin();
  const entries = useRecordingLogger(plugin);
  await plugin.initializeCopilotClient();
  assert.ok(entries.some((e) => e.level === 'error' && e.text.startsWith('Failed to fetch available models: Error: offline')));
  plugin.copilotClient.listModels = async () => [{ id: 'auto', name: 'Auto' }, { id: 'x', name: 'X' }];
  await plugin.fetchModels();
  assert.ok(entries.some((e) => e.level === 'info' && e.source === 'runtime-connection' && e.text === 'Successfully fetched models: 2'));
});
