// CLI discovery (runtime-connection "The plugin finds the Copilot CLI", "A missing
// CLI is reported and nothing starts") through initializeCopilotClient(), with
// the file system, child processes and the platform stubbed.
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
const clients = [];
class CopilotClient {
  constructor(options) {
    this.options = options;
    clients.push(this);
  }
  async start() {}
  async listModels() { return [{ id: 'auto', name: 'Auto' }]; }
}

/** Files that exist, and the answers of `which`/`where`/PowerShell, per test. */
const world = { files: new Set(), commands: new Map(), ran: [] };
const fsStub = {
  existsSync: (file) => world.files.has(file),
  mkdirSync: () => {},
};
const childProcessStub = {
  exec(command, options, callback) {
    const done = typeof options === 'function' ? options : callback;
    const key = [...world.commands.keys()].find((prefix) => command.startsWith(prefix));
    world.ran.push(command);
    if (key === undefined) {
      done(new Error(`not found: ${command}`));
    } else {
      done(null, { stdout: world.commands.get(key), stderr: '' });
    }
  },
};

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, ItemView: class {}, Notice,
  },
  '@microsoft/copilot-sdk': {
    CopilotClient,
    RuntimeConnection: { forSpawnedStdio: (options) => options, forSpawnedTcp: (options) => options },
  },
  './chatSession': {},
  './chatTypes': { VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  './spinnerPlugin': {},
  './requestPositionTracker': {},
  './inlineEditPopup': {},
  './inlineDiffView': {},
  './turnRunner': {},
  './chatView': { CopilotChatView: class {}, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  fs: fsStub,
  child_process: childProcessStub,
};
mocks['./sessionPolicy'] = loadSource('sessionPolicy.ts', mocks);
const Plugin = loadSource('main.ts', mocks).default;

function createPlugin() {
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  plugin.settingsStore = storeWith({ cliPathOverride: false, cliPath: '' });
  plugin.copilotClient = null;
  plugin.availableModels = [];
  plugin.app = { workspace: { getLeavesOfType: () => [] } };
  return plugin;
}

async function onPlatform(platform, run) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    return await run();
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
}

function reset() {
  notices.length = 0;
  clients.length = 0;
  world.files = new Set();
  world.commands = new Map();
  world.ran = [];
}

test('macOS: a CLI in /opt/homebrew/bin is used without asking the PATH', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  world.commands.set('which copilot', '/elsewhere/copilot\n');
  const plugin = createPlugin();
  await onPlatform('darwin', () => plugin.initializeCopilotClient());
  assert.equal(clients.length, 1);
  assert.equal(clients[0].options.runtime.path, '/opt/homebrew/bin/copilot');
  assert.deepEqual(world.ran, []);
});

test('macOS: without a well-known CLI, the one from `which copilot` is used', async () => {
  reset();
  world.files.add('/Users/me/.local/bin/copilot');
  world.commands.set('which copilot', '/Users/me/.local/bin/copilot\n');
  const plugin = createPlugin();
  await onPlatform('darwin', () => plugin.initializeCopilotClient());
  assert.equal(clients.length, 1);
  assert.equal(clients[0].options.runtime.path, '/Users/me/.local/bin/copilot');
  assert.deepEqual(world.ran, ['which copilot']);
});

test('Linux: no CLI anywhere gives the not-found notice and starts nothing', async () => {
  reset();
  const plugin = createPlugin();
  await onPlatform('linux', () => plugin.initializeCopilotClient());
  assert.equal(clients.length, 0);
  assert.equal(plugin.copilotClient, null);
  assert.ok(notices.some((message) => message.includes('GitHub Copilot CLI not found')));
});

// ── diagnostics-logging "Messages the plugin already reports are logged" (task 6.1) ──

const has = (entries, level, text) => entries.some((e) => e.level === level && e.source === 'runtime-connection' && e.text === text);

test('log: startup on macOS logs the found path and start at info, progress at debug', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const plugin = createPlugin();
  const entries = useRecordingLogger(plugin);
  await onPlatform('darwin', () => plugin.initializeCopilotClient());
  assert.ok(has(entries, 'debug', 'Attempting to locate GitHub Copilot CLI...'));
  assert.ok(has(entries, 'info', 'Found Copilot CLI at: /opt/homebrew/bin/copilot'));
  assert.ok(has(entries, 'info', 'Initializing Copilot SDK client with path: /opt/homebrew/bin/copilot'));
  assert.ok(has(entries, 'debug', 'Unix/macOS detected - using stdio mode'));
  assert.ok(has(entries, 'debug', 'Starting Copilot client...'));
  assert.ok(has(entries, 'info', 'Copilot client started successfully'));
  assert.ok(has(entries, 'info', 'Successfully fetched models: 1'));
});

test('log: the PATH fallback logs its result at info', async () => {
  reset();
  world.files.add('/Users/me/.local/bin/copilot');
  world.commands.set('which copilot', '/Users/me/.local/bin/copilot\n');
  const plugin = createPlugin();
  const entries = useRecordingLogger(plugin);
  await onPlatform('darwin', () => plugin.initializeCopilotClient());
  assert.ok(has(entries, 'info', 'Found Copilot CLI via PATH: /Users/me/.local/bin/copilot'));
});

test('log: a missing CLI is logged at error, with the same text as the notice', async () => {
  reset();
  const plugin = createPlugin();
  const entries = useRecordingLogger(plugin);
  await onPlatform('linux', () => plugin.initializeCopilotClient());
  assert.ok(has(entries, 'error', 'Copilot CLI not found in PATH'));
  assert.ok(has(entries, 'error', 'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.'));
});
