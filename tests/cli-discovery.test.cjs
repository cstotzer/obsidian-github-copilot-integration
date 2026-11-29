// CLI discovery (runtime-connection "The plugin finds the Copilot CLI", "The CLI
// path override replaces discovery", "A missing CLI is reported and nothing
// starts") through the NodeCliLauncher, with the file system, child processes
// and the platform stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { useRecordingLogger, recordingLogger } = require('./helpers/recording-log.cjs');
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
const { NodeCliLauncher, CLI_NOT_FOUND_MESSAGE } = loadSource('adapters/node/cli-launch.ts', mocks);

/** The launcher with recorded log lines; `settings` are the runtime settings. */
function createLauncher(settings = { cliPathOverride: false, cliPath: '' }, logLevel = 'info') {
  const { logger, entries } = recordingLogger();
  const launcher = new NodeCliLauncher({
    runtimeSettings: () => settings,
    logLevel: () => logLevel,
    log: logger.forSource('runtime-connection'),
  });
  return { launcher, entries };
}

/** Prepares a launch on `platform`; resolves with the plan. */
const prepareOn = (platform, launcher) => onPlatform(platform, () => launcher.prepare());

function createPlugin() {
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  plugin.settingsStore = storeWith({ cliPathOverride: false, cliPath: '' });
  plugin.runtime = null;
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

async function withEnv(vars, run) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return await run();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

const launchPath = (plan) => (plan.kind === 'launch' ? plan.launch.cliPath : null);

test('macOS: a CLI in /opt/homebrew/bin is used without asking the PATH', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  world.commands.set('which copilot', '/elsewhere/copilot\n');
  const plan = await prepareOn('darwin', createLauncher().launcher);
  assert.equal(launchPath(plan), '/opt/homebrew/bin/copilot');
  assert.equal(plan.foundBy, 'known location');
  assert.deepEqual(world.ran, []);
});

test('macOS: without a well-known CLI, the one from `which copilot` is used', async () => {
  reset();
  world.files.add('/Users/me/.local/bin/copilot');
  world.commands.set('which copilot', '/Users/me/.local/bin/copilot\n');
  const plan = await prepareOn('darwin', createLauncher().launcher);
  assert.equal(launchPath(plan), '/Users/me/.local/bin/copilot');
  assert.equal(plan.foundBy, 'PATH');
  assert.deepEqual(world.ran, ['which copilot']);
});

test('Linux: no CLI anywhere gives the not-found reason and starts nothing', async () => {
  reset();
  const plan = await prepareOn('linux', createLauncher().launcher);
  assert.deepEqual(plan, { kind: 'missing', reason: CLI_NOT_FOUND_MESSAGE });
  assert.ok(CLI_NOT_FOUND_MESSAGE.includes('GitHub Copilot CLI not found'));
});

test('the launch carries the CLI environment, the working directory and the mapped log level', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const plan = await prepareOn('darwin', createLauncher(undefined, 'warn').launcher);
  assert.deepEqual(plan.launch.env, { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' });
  assert.match(plan.launch.workingDirectory, /copilot-agents[\\/]workspace$/);
  assert.equal(plan.launch.logLevel, 'warning');
});

// ── diagnostics-logging "Messages the plugin already reports are logged" (task 6.1) ──

const has = (entries, level, text) => entries.some((e) => e.level === level && e.source === 'runtime-connection' && e.text === text);

test('log: startup on macOS logs the located path and the path the client starts with', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const { launcher, entries } = createLauncher();
  await prepareOn('darwin', launcher);
  assert.ok(has(entries, 'debug', 'Attempting to locate GitHub Copilot CLI...'));
  assert.ok(has(entries, 'info', 'Found Copilot CLI at: /opt/homebrew/bin/copilot'));
  assert.ok(has(entries, 'info', 'Initializing Copilot SDK client with path: /opt/homebrew/bin/copilot'));
});

test('log: the PATH fallback logs its result at info', async () => {
  reset();
  world.files.add('/Users/me/.local/bin/copilot');
  world.commands.set('which copilot', '/Users/me/.local/bin/copilot\n');
  const { launcher, entries } = createLauncher();
  await prepareOn('darwin', launcher);
  assert.ok(has(entries, 'info', 'Found Copilot CLI via PATH: /Users/me/.local/bin/copilot'));
});

test('log: a missing CLI is logged at error, with the same text as the notice', async () => {
  reset();
  const { launcher, entries } = createLauncher();
  await prepareOn('linux', launcher);
  assert.ok(has(entries, 'error', 'Copilot CLI not found in PATH'));
  assert.ok(has(entries, 'error', 'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.'));
});

// ── runtime-manager task group 1: baseline tests before the lifecycle moves ──

test('override: a path with spaces around it is started trimmed, and nothing is searched', async () => {
  reset();
  world.commands.set('which copilot', '/elsewhere/copilot\n');
  const plan = await prepareOn('darwin', createLauncher({ cliPathOverride: true, cliPath: '  /custom/bin/copilot  ' }).launcher);
  assert.equal(launchPath(plan), '/custom/bin/copilot');
  assert.equal(plan.foundBy, 'override');
  assert.deepEqual(world.ran, []);
});

test('override: on with an empty path searches as if it were off', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const plan = await prepareOn('darwin', createLauncher({ cliPathOverride: true, cliPath: '   ' }).launcher);
  assert.equal(launchPath(plan), '/opt/homebrew/bin/copilot');
});

test('Windows: an npm global CLI in %APPDATA%\\npm is used', async () => {
  reset();
  const appData = 'C:\\Users\\me\\AppData\\Roaming';
  world.files.add(`${appData}\\npm\\copilot.cmd`);
  const plan = await withEnv({ APPDATA: appData, LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', USERPROFILE: 'C:\\Users\\me' }, () =>
    prepareOn('win32', createLauncher().launcher));
  assert.equal(launchPath(plan), `${appData}\\npm\\copilot.cmd`);
  assert.deepEqual(world.ran, [], 'no PATH lookup when a known location has the CLI');
});

test('Linux: without a well-known CLI, the one from `which copilot` is used', async () => {
  reset();
  world.files.add('/home/me/.local/bin/copilot');
  world.commands.set('which copilot', '/home/me/.local/bin/copilot\n');
  const plan = await prepareOn('linux', createLauncher().launcher);
  assert.equal(launchPath(plan), '/home/me/.local/bin/copilot');
});

test('Reconnect with a new path stops the old CLI and starts the one at the new path', async () => {
  reset();
  const plugin = createPlugin();
  plugin.settingsStore = storeWith({ cliPathOverride: true, cliPath: '/first/copilot' });
  clients.length = 0;
  plugin.runtime = plugin.createRuntime();
  await onPlatform('darwin', () => plugin.runtime.start());
  let stops = 0;
  clients[0].stop = async () => { stops++; };
  plugin.settingsStore.get('runtime').cliPath = '/second/copilot';
  await plugin.settingsStore.save('runtime');
  await onPlatform('darwin', () => plugin.createSettingTab().context.reconnect());
  assert.equal(stops, 1);
  assert.equal(clients.length, 2);
  assert.equal(clients[1].options.runtime.path, '/second/copilot');
  await plugin.runtime.shutdown();
});
