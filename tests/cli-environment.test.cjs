// The CLI environment pipeline in core (runtime-connection "Obsidian's own
// runtime controls are not passed to the CLI", "GitHub tokens in the
// environment reach the CLI", "The CLI environment can be extended in the
// settings"; design.md of cli-environment-and-discovery, Decisions 2 and 6).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const env = loadSource('core/runtime/environment.ts');
const {
  DENYLIST, RESOLVING_MARKER, GUARD_VARIABLES, isDenied, applyDenylist, stripGuards, mergeEnvironment,
  parseEnvironmentLines, parsePathEntries, logNames, envGet, pathKey, pathEntries, prependPath,
} = env;

// ── Denylist ──────────────────────────────────────────────────────────────────

test('denylist: Electron, Chromium and Node controls and the marker are dropped; everything else passes', () => {
  const base = {
    ELECTRON_RUN_AS_NODE: '1', ELECTRON_NO_ATTACH_CONSOLE: '1', CHROME_DESKTOP: 'obsidian.desktop',
    NODE_OPTIONS: '--require x', NODE_DEBUG: 'net', NODE_CHANNEL_FD: '3', NODE_CHANNEL_SERIALIZATION_MODE: 'json', NODE_UNIQUE_ID: '1',
    [RESOLVING_MARKER]: '1',
    JAVA_HOME: '/jdk', HTTPS_PROXY: 'http://p:8080', COPILOT_HOME: '/c', NODE_EXTRA_CA_CERTS: '/ca.pem', NODE_ENV: 'x',
  };
  assert.deepEqual(applyDenylist(base, 'darwin'), {
    JAVA_HOME: '/jdk', HTTPS_PROXY: 'http://p:8080', COPILOT_HOME: '/c', NODE_EXTRA_CA_CERTS: '/ca.pem', NODE_ENV: 'x',
  });
  assert.deepEqual(DENYLIST.prefixes, ['ELECTRON_', 'CHROME_']);
});

test('denylist: matching is case-insensitive on win32 and exact elsewhere', () => {
  assert.equal(isDenied('electron_run_as_node', 'win32'), true);
  assert.equal(isDenied('Node_Options', 'win32'), true);
  assert.equal(isDenied('electron_run_as_node', 'linux'), false);
  assert.equal(isDenied('ELECTRON_RUN_AS_NODE', 'linux'), true);
});

test('GH_TOKEN and GITHUB_TOKEN pass through', () => {
  assert.deepEqual(applyDenylist({ GH_TOKEN: 'gho_x', GITHUB_TOKEN: 'ghp_y' }, 'linux'), { GH_TOKEN: 'gho_x', GITHUB_TOKEN: 'ghp_y' });
});

// ── Guards ────────────────────────────────────────────────────────────────────

test('guards: dropped when the plugin set them, kept when the process already had the same value', () => {
  assert.equal(GUARD_VARIABLES.DISABLE_AUTO_UPDATE, 'true');
  assert.equal(GUARD_VARIABLES.ZSH_TMUX_AUTOSTARTED, 'true');
  assert.equal(GUARD_VARIABLES.ZSH_TMUX_AUTOSTART, 'false');
  assert.equal(GUARD_VARIABLES[RESOLVING_MARKER], '1');
  const resolved = { DISABLE_AUTO_UPDATE: 'true', ZSH_TMUX_AUTOSTARTED: 'true', ZSH_TMUX_AUTOSTART: 'yes', HOME: '/h' };
  assert.deepEqual(stripGuards(resolved, { ZSH_TMUX_AUTOSTARTED: 'true' }, 'darwin'), {
    ZSH_TMUX_AUTOSTARTED: 'true', // the process had it already
    ZSH_TMUX_AUTOSTART: 'yes', // the rc file changed it: the user's value
    HOME: '/h',
  });
});

// ── PATH helpers ──────────────────────────────────────────────────────────────

test('envGet and pathKey are case-insensitive on win32 and keep the existing spelling', () => {
  const winEnv = { Path: 'C:\\a', SystemRoot: 'C:\\Windows' };
  assert.equal(envGet(winEnv, 'PATH', 'win32'), 'C:\\a');
  assert.equal(pathKey(winEnv, 'win32'), 'Path');
  assert.equal(pathKey({}, 'win32'), 'Path');
  assert.equal(envGet({ path: '/x' }, 'PATH', 'linux'), undefined);
  assert.equal(pathKey({}, 'darwin'), 'PATH');
  assert.deepEqual(pathEntries({ PATH: '/a::/b' }, 'linux'), ['/a', '/b']);
  assert.deepEqual(pathEntries({ Path: 'C:\\a;;C:\\b;' }, 'win32'), ['C:\\a', 'C:\\b']);
});

test('prependPath puts folders first and removes their later duplicates (case-insensitive on win32)', () => {
  assert.deepEqual(prependPath({ PATH: '/usr/bin:/opt/homebrew/bin' }, ['/opt/homebrew/bin', '/usr/local/bin'], 'darwin'),
    { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin' });
  assert.deepEqual(prependPath({ Path: 'C:\\Windows;c:\\tools' }, ['C:\\Tools'], 'win32'), { Path: 'C:\\Tools;C:\\Windows' });
  assert.deepEqual(prependPath({}, ['/a'], 'linux'), { PATH: '/a' });
});

// ── Merge ─────────────────────────────────────────────────────────────────────

test('merge: denylist, guards, extra PATH first and deduplicated with ~/ expanded, then user variables last', () => {
  const merged = mergeEnvironment({
    platform: 'darwin',
    base: { PATH: '/usr/bin:/Users/me/bin', ELECTRON_RUN_AS_NODE: '1', DISABLE_AUTO_UPDATE: 'true', HOME: '/Users/me', LANG: 'de_CH.UTF-8' },
    processEnv: {},
    extraPath: ['~/bin', '/opt/tools', '~/bin'],
    userVars: [['LANG', 'en_US.UTF-8'], ['HTTPS_PROXY', 'http://proxy.example:8080']],
    home: '/Users/me',
  });
  assert.deepEqual(merged, {
    PATH: '/Users/me/bin:/opt/tools:/usr/bin',
    HOME: '/Users/me',
    LANG: 'en_US.UTF-8',
    HTTPS_PROXY: 'http://proxy.example:8080',
  });
});

test('merge: a user PATH replaces the merged one; on win32 a user "path" replaces "Path" under its spelling', () => {
  assert.equal(mergeEnvironment({ platform: 'linux', base: { PATH: '/a' }, processEnv: {}, extraPath: ['/x'], userVars: [['PATH', '/only']], home: '/h' }).PATH, '/only');
  const win = mergeEnvironment({ platform: 'win32', base: { Path: 'C:\\a', TEMP: 'C:\\t' }, processEnv: {}, extraPath: ['C:\\x'], userVars: [['path', 'C:\\only'], ['temp', 'D:\\t']], home: 'C:\\Users\\me' });
  assert.deepEqual(win, { Path: 'C:\\only', TEMP: 'D:\\t' });
});

test('merge: user variables may set denylisted names on purpose (applied last)', () => {
  const merged = mergeEnvironment({ platform: 'linux', base: { NODE_OPTIONS: '--x' }, processEnv: {}, extraPath: [], userVars: [['NODE_OPTIONS', '--max-old-space-size=4096']], home: '/h' });
  assert.equal(merged.NODE_OPTIONS, '--max-old-space-size=4096');
});

// ── Settings text ─────────────────────────────────────────────────────────────

test('parseEnvironmentLines: KEY=value per line; comments and blank lines skipped; values untrimmed; invalid lines named by number', () => {
  const text = 'HTTPS_PROXY=http://proxy.example:8080\r\n# comment\n\nEMPTY=\nNOEQUALS\n1BAD=x\nMULTI=a=b \n ProgramFiles(x86)=C:\\x';
  const linux = parseEnvironmentLines(text, 'linux');
  assert.deepEqual(linux.vars, [['HTTPS_PROXY', 'http://proxy.example:8080'], ['EMPTY', ''], ['MULTI', 'a=b ']]);
  assert.deepEqual(linux.ignored, [
    { line: 5, reason: "no '='" },
    { line: 6, reason: 'invalid name "1BAD"' },
    { line: 8, reason: 'invalid name " ProgramFiles(x86)"' },
  ]);
});

test('parseEnvironmentLines: win32 names may contain ( ) and .', () => {
  const win = parseEnvironmentLines('ProgramFiles(x86)=C:\\x\nmy.var=1', 'win32');
  assert.deepEqual(win.vars, [['ProgramFiles(x86)', 'C:\\x'], ['my.var', '1']]);
  assert.deepEqual(win.ignored, []);
});

test('parsePathEntries: one folder per line, trimmed, blank lines skipped', () => {
  assert.deepEqual(parsePathEntries('  /opt/a  \r\n\n~/bin\n'), ['/opt/a', '~/bin']);
});

test('logNames: sorted keys only, never values', () => {
  assert.deepEqual(logNames({ b: 'secret', A: 'x', a: 'y' }), ['A', 'a', 'b']);
});
