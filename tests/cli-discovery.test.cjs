// CLI discovery (runtime-connection "The plugin finds the Copilot CLI", "The CLI
// path override replaces discovery", "A missing CLI is reported and nothing
// starts") through the NodeCliLauncher, with the file system, child processes
// and the platform stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { useRecordingLogger, recordingLogger } = require('./helpers/recording-log.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');
const { activeNoteMocks } = require('./helpers/active-note-stub.cjs');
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
  async getStatus() { return { version: '1.0.117', protocolVersion: 4 }; }
  async getAuthStatus() { return { isAuthenticated: true, authType: 'user', login: 'octo' }; }
}

/** Files that exist (the fake probe reads them), per test. */
const world = { files: new Set(), env: { PATH: '/usr/bin:/bin' } };
const fsStub = { existsSync: () => false, mkdirSync: () => {} };

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  ...activeNoteMocks,
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, SuggestModal: class {}, ItemView: class {}, Notice,
  },
  '@microsoft/copilot-sdk': {
    CopilotClient,
    RuntimeConnection: { forSpawnedStdio: (options) => options, forSpawnedTcp: (options) => options },
  },
  './core/chat-session/session-manager': {},
  './ui/editor/spinner-plugin': {},
  './ui/editor/change-highlights': { changeHighlights: () => ({ extension: {}, refresh() {} }) },
  './ui/editor/request-position-tracker': {},
  './inline-edit-popup': {},
  './ui/editor/inline-diff-view': {},
  './core/turn/run-turn': {},
  './ui/chat/chat-view': { CopilotChatView: class {}, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  './chat-view': { CopilotChatView: class {}, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  fs: fsStub,
};
// editor-actions.ts imports the editor modules by their own paths and main.ts by ui/editor/...; loadSource matches the specifier as written, so one stub sits under each.
mocks['./spinner-plugin'] = mocks['./ui/editor/spinner-plugin'];
mocks['./change-highlights'] = mocks['./ui/editor/change-highlights'];
mocks['./request-position-tracker'] = mocks['./ui/editor/request-position-tracker'];
mocks['./inline-diff-view'] = mocks['./ui/editor/inline-diff-view'];
mocks['../../core/turn/run-turn'] = mocks['./core/turn/run-turn'];
const Plugin = loadSource('main.ts', mocks).default;
const { NodeCliLauncher, CLI_NOT_FOUND_MESSAGE } = loadSource('adapters/node/cli-launch.ts', mocks);
const { fakeLauncherDeps } = require('./helpers/fake-launcher.cjs');

/** Launcher dependencies for `platform` over world.files and world.env (the resolved environment). */
function depsFor(platform) {
  const win = platform === 'win32';
  const deps = fakeLauncherDeps({
    platform,
    home: win ? 'C:\\Users\\me' : platform === 'linux' ? '/home/me' : '/Users/me',
    env: world.env,
    processEnv: world.env,
    arch: win ? 'x64' : 'arm64',
  });
  deps.probe.files = world.files;
  return deps;
}

/** The launcher with recorded log lines; `settings` are the runtime settings. */
const runtimeDefaults = { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' };
let lastDeps = null;
function createLauncher(settings = {}, logLevel = 'info') {
  const { logger, entries } = recordingLogger();
  const runtime = { ...runtimeDefaults, ...settings };
  const launcher = {
    prepare: (platform) => {
      lastDeps = depsFor(platform);
      return new NodeCliLauncher({ pluginId: 'kinetic', runtimeSettings: () => runtime, logLevel: () => logLevel, log: logger.forSource('runtime-connection'), ...lastDeps.options }).prepare();
    },
  };
  return { launcher, entries };
}

/** Prepares a launch on `platform`; resolves with the plan. */
const prepareOn = (platform, launcher) => launcher.prepare(platform);

function createPlugin() {
  const plugin = Object.create(Plugin.prototype);
  plugin.manifest = require('../manifest.json');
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
  world.env = { PATH: '/usr/bin:/bin' };
}

const launchPath = (plan) => (plan.kind === 'launch' ? plan.launch.cliPath : null);

test('macOS: a CLI in /opt/homebrew/bin is used when the resolved PATH has none before it', async () => {
  // Changed on purpose (tasks 1.2): the resolved PATH comes before the known folders.
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const plan = await prepareOn('darwin', createLauncher().launcher);
  assert.equal(launchPath(plan), '/opt/homebrew/bin/copilot');
  assert.equal(plan.foundBy, 'known location');
  world.env = { PATH: '/opt/homebrew/bin:/usr/bin' };
  assert.equal((await prepareOn('darwin', createLauncher().launcher)).foundBy, 'PATH');
});

test('macOS: a CLI that only the shell PATH has is used (no which runs)', async () => {
  reset();
  world.files.add('/Users/me/.volta/bin/copilot');
  world.env = { PATH: '/Users/me/.volta/bin:/usr/bin' };
  const plan = await prepareOn('darwin', createLauncher().launcher);
  assert.equal(launchPath(plan), '/Users/me/.volta/bin/copilot');
  assert.equal(plan.foundBy, 'PATH');
});

test('Linux: no CLI anywhere gives the not-found reason and starts nothing', async () => {
  reset();
  const plan = await prepareOn('linux', createLauncher().launcher);
  assert.equal(plan.kind, 'missing');
  assert.equal(plan.reason, CLI_NOT_FOUND_MESSAGE);
  assert.ok(CLI_NOT_FOUND_MESSAGE.includes('GitHub Copilot CLI not found'));
});

test('the launch carries the resolved CLI environment, the working directory and the mapped log level', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  world.env = { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/me', LANG: 'de_CH.UTF-8' };
  const plan = await prepareOn('darwin', createLauncher(undefined, 'warn').launcher);
  assert.deepEqual(plan.launch.env, { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/me', LANG: 'de_CH.UTF-8' });
  assert.match(plan.launch.workingDirectory, /kinetic[\\/]workspace$/);
  assert.equal(plan.launch.logLevel, 'warning');
});

// ── diagnostics-logging "Messages the plugin already reports are logged" (task 6.1) ──

const has = (entries, level, text) => entries.some((e) => e.level === level && e.source === 'runtime-connection' && e.text === text);

test('log: startup on macOS logs the located path with how it was found, and the path the client starts with', async () => {
  reset();
  world.files.add('/opt/homebrew/bin/copilot');
  const { launcher, entries } = createLauncher();
  await prepareOn('darwin', launcher);
  assert.ok(has(entries, 'debug', 'Attempting to locate GitHub Copilot CLI...'));
  assert.ok(has(entries, 'info', 'Found Copilot CLI at: /opt/homebrew/bin/copilot (known location)'));
  assert.ok(has(entries, 'info', 'Initializing Copilot SDK client with path: /opt/homebrew/bin/copilot'));
});

test('log: a CLI found on the PATH is logged at info with (PATH)', async () => {
  reset();
  world.files.add('/Users/me/.local/bin/copilot');
  world.env = { PATH: '/Users/me/.local/bin' };
  const { launcher, entries } = createLauncher();
  await prepareOn('darwin', launcher);
  assert.ok(has(entries, 'info', 'Found Copilot CLI at: /Users/me/.local/bin/copilot (PATH)'));
});

test('log: a missing CLI is logged at error, with the same text as the notice; fallbacks are no errors', async () => {
  reset();
  const { launcher, entries } = createLauncher();
  await prepareOn('linux', launcher);
  assert.ok(has(entries, 'error', 'GitHub Copilot CLI not found. Please install it using winget, npm, or your package manager.'));
  assert.deepEqual(entries.filter((e) => e.level === 'error').length, 1, 'only the not-found error');
});

// ── runtime-manager task group 1: baseline tests before the lifecycle moves ──

test('override: a path with spaces around it is started trimmed, and nothing is searched', async () => {
  reset();
  world.files.add('/usr/bin/copilot');
  world.files.add('/custom/bin/copilot');
  const plan = await prepareOn('darwin', createLauncher({ cliPathOverride: true, cliPath: '  /custom/bin/copilot  ' }).launcher);
  assert.equal(launchPath(plan), '/custom/bin/copilot');
  assert.equal(plan.foundBy, 'override');
  assert.ok(!lastDeps.probe.checked.includes('/usr/bin/copilot'), 'no candidate was checked');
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
  world.env = { Path: 'C:\\Windows', APPDATA: appData, LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', USERPROFILE: 'C:\\Users\\me' };
  const plan = await prepareOn('win32', createLauncher().launcher);
  assert.equal(launchPath(plan), `${appData}\\npm\\copilot.cmd`);
});

test('Linux: a CLI on the login shell PATH is used', async () => {
  reset();
  world.files.add('/home/me/.npm-global/bin/copilot');
  world.env = { PATH: '/home/me/.npm-global/bin:/usr/bin' };
  const plan = await prepareOn('linux', createLauncher().launcher);
  assert.equal(launchPath(plan), '/home/me/.npm-global/bin/copilot');
});

test('Reconnect with a new path stops the old CLI and starts the one at the new path', async () => {
  reset();
  const plugin = createPlugin();
  plugin.settingsStore = storeWith({ cliPathOverride: true, cliPath: '/first/copilot' });
  clients.length = 0;
  world.files.add('/first/copilot');
  world.files.add('/second/copilot');
  plugin.runtime = plugin.createRuntime({ launcherOptions: depsFor('darwin').options });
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

// ── cli-environment-and-discovery task 1.1 (retargeted in group 4) ──

test('Windows: a CLI on the registry Path is found with PATHEXT, without PowerShell or where', async () => {
  reset();
  const exe = 'C:\\Tools\\copilot\\copilot.exe';
  world.files.add(exe);
  world.env = { Path: 'C:\\Windows;C:\\Tools\\copilot', PATHEXT: '.COM;.EXE;.BAT;.CMD', APPDATA: 'C:\\Users\\me\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local', USERPROFILE: 'C:\\Users\\me' };
  const { launcher, entries } = createLauncher();
  const plan = await prepareOn('win32', launcher);
  assert.equal(launchPath(plan), exe);
  assert.equal(plan.foundBy, 'PATH');
  assert.ok(!entries.some((e) => /PowerShell|not found in PATH/.test(e.text)));
});
