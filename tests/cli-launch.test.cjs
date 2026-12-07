// NodeCliLauncher.prepare() (runtime-connection; design.md of
// cli-environment-and-discovery, Decisions 2–8, 10 and 11): environment source
// by OS and setting, the merge, the override or the candidates, the native
// binary, unusable loaders and .ps1, the sandbox reason, and the log points.
// The file system and the environment source are faked
// (tests/helpers/fake-launcher.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeLauncherDeps, fakePidFile, fakeProcessTable } = require('./helpers/fake-launcher.cjs');

const { NodeCliLauncher } = loadSource('adapters/node/cli-launch.ts');
const { CLI_NOT_FOUND_MESSAGE, SANDBOX_UNSUPPORTED } = loadSource('core/runtime/discovery.ts');

const defaults = { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' };

function launcher(depsInput = {}, settings = {}) {
  const deps = fakeLauncherDeps({ ensureDirectory: () => {}, ...depsInput });
  const { logger, entries } = recordingLogger();
  const runtime = { ...defaults, ...settings };
  const l = new NodeCliLauncher({ pluginId: 'kinetic', runtimeSettings: () => runtime, logLevel: () => 'debug', log: logger.forSource('runtime-connection'), ...deps.options });
  const lines = (level) => entries.filter((e) => e.source === 'runtime-connection' && (!level || e.level === level)).map((e) => e.text);
  return { launcher: l, deps, entries, lines, runtime, logger };
}

const LOADER = '/opt/homebrew/lib/node_modules/@github/copilot/npm-loader.js';
const NATIVE = '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot';

// ── Environment source ───────────────────────────────────────────────────────

test('macOS: the login shell environment, merged (denylist, extra PATH, variables), is what the CLI gets', async () => {
  const { launcher: l } = launcher({
    files: ['/opt/homebrew/bin/copilot'],
    env: { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/me', ELECTRON_RUN_AS_NODE: '1', GH_TOKEN: 'gho_abc' },
    environmentVariables: () => 'HTTPS_PROXY=http://proxy.example:8080',
  }, { extraPathEntries: '~/tools' });
  const plan = await l.prepare();
  assert.equal(plan.kind, 'launch');
  assert.deepEqual(plan.launch.env, {
    PATH: '/Users/me/tools:/opt/homebrew/bin:/usr/bin', HOME: '/Users/me', GH_TOKEN: 'gho_abc', HTTPS_PROXY: 'http://proxy.example:8080',
  });
  assert.deepEqual(plan.environment, { source: 'login-shell', shell: 'zsh', durationMs: 42 });
});

test('the source by OS and setting: login shell on macOS and Linux, registry on Windows, none with the login shell off', async () => {
  for (const [platform, settings, expected] of [
    ['darwin', {}, ['login-shell']],
    ['linux', {}, ['login-shell']],
    ['win32', {}, ['windows-registry']],
    ['darwin', { useLoginShellEnvironment: false }, []],
    ['win32', { useLoginShellEnvironment: false }, ['windows-registry']],
  ]) {
    const { launcher: l, deps } = launcher({ platform }, settings);
    await l.prepare();
    assert.deepEqual(deps.sources, expected, `${platform} ${JSON.stringify(settings)}`);
  }
});

test('login shell off: Obsidian\'s environment with the known folders that exist first on PATH', async () => {
  const { launcher: l, lines } = launcher({
    files: ['/opt/homebrew/bin/copilot'],
    dirs: ['/opt/homebrew/bin', '/Users/me/.local/bin'],
    processEnv: { PATH: '/usr/bin:/bin', HOME: '/Users/me', NODE_OPTIONS: '--x' },
  }, { useLoginShellEnvironment: false });
  const plan = await l.prepare();
  assert.deepEqual(plan.launch.env, { PATH: '/opt/homebrew/bin:/Users/me/.local/bin:/usr/bin:/bin', HOME: '/Users/me' });
  assert.deepEqual(plan.environment, { source: 'process', durationMs: 0, loginShellOff: true });
  assert.ok(lines('info').includes("CLI environment: Obsidian's environment (login shell off)"));
});

test('a failed lookup falls back to Obsidian\'s environment with the known folders, and keeps the reason', async () => {
  const { launcher: l, lines } = launcher({
    files: ['/opt/homebrew/bin/copilot'],
    dirs: ['/opt/homebrew/bin'],
    resolution: { ok: false, source: 'login-shell', shell: 'zsh', reason: 'the login shell took longer than 10 s', durationMs: 10000 },
  });
  const plan = await l.prepare();
  assert.equal(plan.launch.env.PATH, '/opt/homebrew/bin:/usr/bin:/bin');
  assert.deepEqual(plan.environment, { source: 'process', shell: 'zsh', durationMs: 10000, fallbackReason: 'the login shell took longer than 10 s' });
  assert.ok(lines('info').includes("CLI environment: Obsidian's environment (the login shell took longer than 10 s)"));
});

test('the environment is read again at each prepare (each start, Reconnect and settings restart)', async () => {
  const { launcher: l, deps } = launcher({ files: ['/usr/bin/copilot'] });
  await l.prepare();
  await l.prepare();
  assert.equal(deps.source.calls, 2);
});

// ── Discovery ────────────────────────────────────────────────────────────────

test('the resolved PATH comes first: a CLI earlier on the shell PATH wins over /opt/homebrew/bin', async () => {
  const { launcher: l } = launcher({ files: ['/Users/me/.volta/bin/copilot', '/opt/homebrew/bin/copilot'], env: { PATH: '/Users/me/.volta/bin:/usr/bin' } });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], ['/Users/me/.volta/bin/copilot', 'PATH']);
});

test('a known location is used when the PATH has none', async () => {
  const { launcher: l, lines } = launcher({ files: ['/Users/me/.local/bin/copilot'], env: { PATH: '/usr/bin' } });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], ['/Users/me/.local/bin/copilot', 'known location']);
  assert.deepEqual(lines('error'), [], 'a fallback is no error');
  assert.ok(lines('info').includes('Found Copilot CLI at: /Users/me/.local/bin/copilot (known location)'));
});

test('a file that is not executable is skipped', async () => {
  const { launcher: l, lines } = launcher({ files: ['/usr/bin/copilot', '/opt/homebrew/bin/copilot'], notExecutable: ['/usr/bin/copilot'], env: { PATH: '/usr/bin' } });
  const plan = await l.prepare();
  assert.equal(plan.launch.cliPath, '/opt/homebrew/bin/copilot');
  assert.ok(lines('debug').includes('Checking /usr/bin/copilot: not executable'));
});

test('Windows: WinGet\'s GitHubCopilotCLI copilot.exe found through the registry Path', async () => {
  const exe = 'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.exe';
  const { launcher: l } = launcher({
    platform: 'win32', home: 'C:\\Users\\me', files: [exe],
    env: { Path: 'C:\\Windows;C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI', PATHEXT: '.COM;.EXE;.BAT;.CMD', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
    processEnv: { Path: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
  });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], [exe, 'PATH']);
});

test('Windows: the npm prefix from %USERPROFILE%\\.npmrc is a known location', async () => {
  const cmd = 'C:\\npm\\prefix\\copilot.cmd';
  const { launcher: l } = launcher({
    platform: 'win32', home: 'C:\\Users\\me', files: [cmd],
    texts: { 'C:\\Users\\me\\.npmrc': 'prefix=C:\\npm\\prefix\n' },
    env: { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\me', APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
  });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], [cmd, 'known location']);
});

test('not found: missing with the not-found reason, logged at error; in Flatpak with the sandbox sentence and a warn', async () => {
  const plain = launcher({ platform: 'linux', home: '/home/me', env: { PATH: '/usr/bin' } });
  const plan = await plain.launcher.prepare();
  assert.deepEqual([plan.kind, plan.reason], ['missing', CLI_NOT_FOUND_MESSAGE]);
  assert.deepEqual(plain.lines('error'), [CLI_NOT_FOUND_MESSAGE]);

  const flatpak = launcher({ platform: 'linux', home: '/home/me', env: { PATH: '/usr/bin' }, processEnv: { FLATPAK_ID: 'md.obsidian.Obsidian' } });
  const sandboxed = await flatpak.launcher.prepare();
  assert.equal(sandboxed.reason, `${CLI_NOT_FOUND_MESSAGE} ${SANDBOX_UNSUPPORTED}`);
  assert.equal(sandboxed.sandbox, 'flatpak');
  assert.ok(flatpak.lines('warn').includes('Obsidian runs as flatpak; the Copilot CLI on the host is not reachable from it'));
});

// ── Override and native binary ───────────────────────────────────────────────

test('override: trimmed and used without searching', async () => {
  const { launcher: l, deps } = launcher({ files: ['/custom/copilot', '/usr/bin/copilot'] }, { cliPathOverride: true, cliPath: '  /custom/copilot ' });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], ['/custom/copilot', 'override']);
  assert.ok(!deps.probe.checked.includes('/usr/bin/copilot'), 'nothing searched');
});

test('macOS npm install: the loader symlink on PATH starts the native binary beside it', async () => {
  const { launcher: l, lines } = launcher({
    files: ['/opt/homebrew/bin/copilot', NATIVE], links: { '/opt/homebrew/bin/copilot': LOADER }, env: { PATH: '/opt/homebrew/bin' },
  });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], [NATIVE, 'PATH, native binary behind npm loader']);
  assert.ok(lines('info').includes(`Found Copilot CLI at: ${NATIVE} (PATH, native binary behind npm loader)`));
  assert.ok(lines('info').includes(`Initializing Copilot SDK client with path: ${NATIVE}`));
});

test('override at an npm shim on Windows starts the native copilot.exe of that installation', async () => {
  const shim = 'C:\\Users\\me\\AppData\\Roaming\\npm\\copilot.cmd';
  const exe = 'C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\@github\\copilot\\node_modules\\@github\\copilot-win32-x64\\copilot.exe';
  const { launcher: l } = launcher({ platform: 'win32', arch: 'x64', home: 'C:\\Users\\me', files: [shim, exe], env: { Path: 'C:\\Windows' } }, { cliPathOverride: true, cliPath: shim });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], [exe, 'override, native binary behind npm shim']);
});

test('a .cmd shim without a native binary is started, with a warn', async () => {
  const shim = 'C:\\Program Files (x86)\\npm\\copilot.cmd';
  const { launcher: l, lines } = launcher({ platform: 'win32', arch: 'x64', home: 'C:\\Users\\me', files: [shim], env: { Path: 'C:\\Program Files (x86)\\npm' } });
  const plan = await l.prepare();
  assert.equal(plan.launch.cliPath, shim);
  assert.ok(lines('warn').includes(`No native Copilot CLI binary beside ${shim}; starting the shim`));
});

test('a .ps1 without a native binary is unusable', async () => {
  const ps1 = 'C:\\tools\\copilot.ps1';
  const { launcher: l } = launcher({ platform: 'win32', home: 'C:\\Users\\me', files: [ps1], env: { Path: 'C:\\tools' } }, { cliPathOverride: true, cliPath: ps1 });
  const plan = await l.prepare();
  assert.deepEqual(plan, {
    kind: 'unusable', cliPath: ps1,
    reason: "PowerShell scripts can't be started; choose copilot.exe or copilot.cmd",
    environment: { source: 'windows-registry', durationMs: 42 },
  });
});

test('the override at the loader script without a native binary is unusable: nothing is started', async () => {
  const { launcher: l } = launcher({ files: [LOADER] }, { cliPathOverride: true, cliPath: LOADER });
  const plan = await l.prepare();
  assert.equal(plan.kind, 'unusable');
  assert.match(plan.reason, /npm-loader\.js is the npm loader script, which Obsidian can't start \(it needs Node\.js\)\. Install the CLI's native binary/);
});

test('a POSIX loader symlink without a native binary is started as today, with a warn', async () => {
  const { launcher: l, lines } = launcher({ files: ['/opt/homebrew/bin/copilot'], links: { '/opt/homebrew/bin/copilot': LOADER }, env: { PATH: '/opt/homebrew/bin' } });
  const plan = await l.prepare();
  assert.equal(plan.launch.cliPath, '/opt/homebrew/bin/copilot');
  assert.ok(lines('warn').includes('No native Copilot CLI binary beside the npm loader /opt/homebrew/bin/copilot; starting the loader, which needs Node.js on PATH'));
});

// ── Log points ───────────────────────────────────────────────────────────────

test('log: source and duration at info; candidates, variable names and PATH entries at debug; values never', async () => {
  const { launcher: l, entries, lines, logger } = launcher({
    files: ['/opt/homebrew/bin/copilot'],
    env: { PATH: '/usr/bin:/opt/homebrew/bin', HOME: '/Users/me', GH_TOKEN: 'gho_secretvalue123' },
    environmentVariables: () => 'MY_API_KEY=s3cr3t-value',
  });
  logger.addSecret('s3cr3t-value'); // main.ts registers each variable value
  await l.prepare();
  assert.ok(lines('info').includes('CLI environment: login shell zsh in 42 ms'));
  assert.ok(lines('debug').includes('Checking /usr/bin/copilot: missing'));
  assert.ok(lines('debug').includes('Checking /opt/homebrew/bin/copilot: found'));
  assert.ok(lines('debug').includes('CLI environment variables: GH_TOKEN, HOME, MY_API_KEY, PATH'));
  assert.ok(lines('debug').some((t) => t.startsWith('CLI PATH entries:') && t.includes('/usr/bin') && t.includes('/opt/homebrew/bin')));
  const all = entries.map((e) => e.text).join('\n');
  assert.ok(!all.includes('s3cr3t-value'), 'a variable value is not logged');
  assert.ok(!all.includes('gho_secretvalue123'), 'a token value is not logged');
  assert.ok(!all.includes('PowerShell'), 'no PowerShell lookup');
});

test('log: Windows source line', async () => {
  const { launcher: l, lines } = launcher({ platform: 'win32', home: 'C:\\Users\\me', env: { Path: 'C:\\Windows' } });
  await l.prepare();
  assert.ok(lines('info').includes('CLI environment: Windows environment with registry Path in 42 ms'));
});

// ── runtime-health-checks: override that does not exist, WinGet package folder (task 4.4) ──

const { OVERRIDE_MISSING_MESSAGE } = loadSource('adapters/node/cli-launch.ts');

test('an override that does not exist → missing in the plugin\'s words; nothing names COPILOT_CLI_PATH', async () => {
  const { launcher: l, entries } = launcher({ files: [] }, { cliPathOverride: true, cliPath: ' /nonexistent/copilot-check ' });
  const plan = await l.prepare();
  assert.deepEqual([plan.kind, plan.reason], ['missing', "The CLI path set in 'Path to Copilot executable' does not exist: /nonexistent/copilot-check"]);
  assert.equal(OVERRIDE_MISSING_MESSAGE('/x'), "The CLI path set in 'Path to Copilot executable' does not exist: /x");
  assert.ok(entries.some((e) => e.level === 'error' && e.text === plan.reason));
  assert.ok(!entries.some((e) => e.text.includes('COPILOT_CLI_PATH')));
});

test('an override that is not executable → unusable with the plugin\'s words', async () => {
  const { launcher: l } = launcher({ files: ['/custom/copilot'], notExecutable: ['/custom/copilot'] }, { cliPathOverride: true, cliPath: '/custom/copilot' });
  const plan = await l.prepare();
  assert.deepEqual([plan.kind, plan.reason], ['unusable', "The CLI path set in 'Path to Copilot executable' is not an executable file: /custom/copilot"]);
});

test('Windows: the newest WinGet package folder is a known location, logged at debug with the others', async () => {
  const local = 'C:\\Users\\me\\AppData\\Local';
  const packages = `${local}\\Microsoft\\WinGet\\Packages`;
  const exe = `${packages}\\GitHub.Copilot_new\\copilot.exe`;
  const { launcher: l, lines } = launcher({
    platform: 'win32', home: 'C:\\Users\\me', files: [exe],
    env: { Path: 'C:\\Windows', LOCALAPPDATA: local, USERPROFILE: 'C:\\Users\\me' },
    processEnv: { Path: 'C:\\Windows', LOCALAPPDATA: local },
    listings: { [packages]: [
      { name: 'GitHub.Copilot_old', mtimeMs: 1, isDirectory: true },
      { name: 'GitHub.Copilot_new', mtimeMs: 9, isDirectory: true },
    ] },
  });
  const plan = await l.prepare();
  assert.deepEqual([plan.launch.cliPath, plan.foundBy], [exe, 'known location']);
  assert.ok(lines('debug').includes('WinGet package folders: GitHub.Copilot_new (chosen), GitHub.Copilot_old'));
});

test('probeVersion runs the CLI\'s --version through the injected execFile', async () => {
  const { launcher: l } = launcher({});
  l.options.execFile = async () => ({ stdout: 'GitHub Copilot CLI 1.0.90.\n', stderr: '' });
  assert.equal(await l.probeVersion({ cliPath: '/c', env: {}, workingDirectory: '/w', logLevel: 'info' }), '1.0.90');
});

// ── runtime-crash-recovery: the leftover sweep (task 4.3; ADR 0018) ──────────

const NOW = Date.parse('2026-11-30T21:00:00.000Z');
const leftover = (pid, extra = {}) => ({ pid, startedAt: '2026-11-30T20:57:00.000Z', image: 'copilot', cliPath: '/opt/homebrew/bin/copilot', vaultId: 'bef1e6', ...extra });

function sweepLauncher({ entries, processes, platform = 'darwin' } = {}) {
  const pidFile = fakePidFile(entries);
  const processTable = fakeProcessTable(processes);
  const files = platform === 'win32' ? [] : ['/opt/homebrew/bin/copilot'];
  const l = launcher({ files, env: { PATH: '/opt/homebrew/bin:/usr/bin', HOME: '/Users/me' }, platform });
  l.launcher.options.pidFile = pidFile;
  l.launcher.options.processTable = processTable;
  l.launcher.options.now = () => NOW;
  return { ...l, pidFile, processTable };
}

test('sweep: a recorded CLI that matches image and start time is ended and removed, logged at info', async () => {
  const { launcher: l, pidFile, processTable, lines } = sweepLauncher({
    entries: [leftover(27964)],
    processes: { 27964: { image: '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot', startedAt: '2026-11-30T20:57:01.000Z' } },
  });
  await l.prepare();
  assert.deepEqual(processTable.ended, [27964]);
  assert.deepEqual(pidFile.entries, []);
  assert.ok(lines('info').includes('Ended a Copilot CLI left behind by an earlier instance (pid 27964, started 3 min ago)'), lines('info').join(' | '));
  assert.ok(lines('debug').some((t) => t.startsWith('Checking pid 27964: ') && t.endsWith('→ end')), lines('debug').join(' | '));
});

test('sweep: a mismatch is kept running, logged at warn with the reason, and removed from the file', async () => {
  const { launcher: l, pidFile, processTable, lines } = sweepLauncher({
    entries: [leftover(600), leftover(601)],
    processes: {
      600: { image: '/bin/sleep', startedAt: '2026-11-30T20:57:00.000Z' },
      601: { image: 'copilot', startedAt: '2026-11-30T19:00:00.000Z' },
    },
  });
  await l.prepare();
  assert.deepEqual(processTable.ended, []);
  assert.deepEqual(pidFile.entries, []);
  assert.ok(lines('warn').includes('Not ending pid 600: image sleep ≠ copilot'), lines('warn').join(' | '));
  assert.ok(lines('warn').includes('Not ending pid 601: started at 2026-11-30T19:00:00.000Z, recorded 2026-11-30T20:57:00.000Z'));
});

test('sweep: a gone entry is removed; an unreadable start time or a failed lookup is kept and reported', async () => {
  const { launcher: l, pidFile, processTable, lines } = sweepLauncher({
    entries: [leftover(700), leftover(701, { image: 'copilot.exe' }), leftover(702)],
    processes: { 701: { image: 'copilot.exe', startedAt: null }, 702: new Error('ps: timeout') },
    platform: 'win32',
  });
  await l.prepare();
  assert.deepEqual(processTable.ended, []);
  assert.deepEqual(pidFile.entries, []);
  assert.ok(lines('debug').some((t) => t.startsWith('Checking pid 700: ') && t.endsWith('→ gone')));
  assert.ok(lines('warn').includes('Not ending pid 701: start time unreadable'));
  assert.ok(lines('warn').includes('Not ending pid 702: the process could not be looked up: ps: timeout'));
});

test('sweep: runs once per load, before the first prepare, not on Reconnect', async () => {
  const { launcher: l, pidFile, processTable } = sweepLauncher({ entries: [leftover(800)], processes: {} });
  await l.prepare();
  pidFile.entries = [leftover(801)];
  await l.prepare();
  assert.deepEqual(processTable.looked, [800], 'the second prepare (a Reconnect) does not sweep');
});

test('sweep: an unreadable PID file is skipped, and the start goes on', async () => {
  const { launcher: l, processTable } = sweepLauncher({ entries: null });
  const plan = await l.prepare();
  assert.equal(plan.kind, 'launch');
  assert.deepEqual(processTable.looked, []);
});

test('sweep: an end that fails is logged at warn; the entry is still removed', async () => {
  const { launcher: l, pidFile, processTable, lines } = sweepLauncher({
    entries: [leftover(900)],
    processes: { 900: { image: 'copilot', startedAt: '2026-11-30T20:57:00.000Z' } },
  });
  processTable.endTree = async () => { throw new Error('EPERM'); };
  await l.prepare();
  assert.deepEqual(pidFile.entries, []);
  assert.ok(lines('warn').some((t) => t.startsWith('Could not end pid 900')), lines('warn').join(' | '));
});

// ── Approvals the standalone CLI saved (tool-permissions, task 3.4) ─────────

test('a launch warns on the tool-permissions log about CLI-saved approvals for the working directory', async () => {
  const workdir = '/Users/me/Library/Application Support/kinetic/workspace';
  const { logger, entries } = recordingLogger();
  const deps = fakeLauncherDeps({
    ensureDirectory: () => {},
    files: ['/opt/homebrew/bin/copilot'],
    cliFiles: { '/Users/me/.copilot/permissions-config.json': JSON.stringify({ locations: { [workdir]: { tool_approvals: [{ kind: 'shell' }, { kind: 'url' }] } } }) },
  });
  const l = new NodeCliLauncher({
    pluginId: 'kinetic', runtimeSettings: () => defaults, logLevel: () => 'debug',
    log: logger.forSource('runtime-connection'), permissionLog: logger.forSource('tool-permissions'), ...deps.options,
  });
  const plan = await l.prepare();
  assert.equal(plan.kind, 'launch');
  const warn = entries.find((e) => e.level === 'warn' && e.source === 'tool-permissions');
  assert.ok(warn, 'a tool-permissions warn');
  assert.match(warn.text, /saved 2 approvals/);
});
