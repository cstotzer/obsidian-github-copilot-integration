// The login-shell environment adapter (runtime-connection "The CLI gets the
// user's login-shell environment on macOS and Linux", "A failed environment
// lookup falls back and says so"; design.md of cli-environment-and-discovery,
// Decision 3), with a stubbed spawn and fake timers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');

const { LoginShellEnvironment } = loadSource('adapters/node/login-shell-env.ts');
const { SHELL_ENV_MAX_OUTPUT } = loadSource('core/runtime/shell-env.ts');

const HEX = '0123456789abcdef';
const MARKER = `__COPILOT_AGENTS_ENV_${HEX}__`;

function fakeChild(pid = 4321) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}

function setup({ processEnv = { SHELL: '/bin/zsh', HOME: '/Users/me', PATH: '/usr/bin' }, platform = 'darwin', files = ['/bin/zsh', '/bin/bash', '/usr/local/bin/fish'], spawnError } = {}) {
  const timers = fakeTimers();
  const { logger, entries } = recordingLogger();
  const spawned = [];
  const kills = [];
  let child = null;
  const source = new LoginShellEnvironment({
    log: logger.forSource('runtime-connection'),
    platform,
    processEnv,
    home: '/Users/me',
    timers,
    now: () => 0,
    randomHex: () => HEX,
    fileExists: (file) => files.includes(file),
    spawn: (file, args, options) => {
      if (spawnError) throw spawnError;
      child = fakeChild();
      spawned.push({ file, args, options });
      return child;
    },
    kill: (pid, signal) => {
      kills.push([pid, signal]);
    },
  });
  return { source, timers, entries, spawned, kills, child: () => child };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('$SHELL is run as an interactive login shell in the home folder, stdin ignored, as its own process group', async () => {
  const { source, spawned, child } = setup();
  const pending = source.resolve();
  await flush();
  const { file, args, options } = spawned[0];
  assert.equal(file, '/bin/zsh');
  assert.deepEqual(args.slice(0, 3), ['-i', '-l', '-c']);
  assert.equal(options.cwd, '/Users/me');
  assert.deepEqual(options.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(options.detached, true);
  child().stdout.emit('data', Buffer.from(`noise${MARKER}HOME=/Users/me\0PATH=/opt/homebrew/bin:/usr/bin\0${MARKER}`));
  child().emit('close', 1, null);
  const result = await pending;
  assert.deepEqual(result, { ok: true, source: 'login-shell', shell: 'zsh', env: { HOME: '/Users/me', PATH: '/opt/homebrew/bin:/usr/bin' }, durationMs: 0 });
});

test('the shell gets the guard variables and the marker, and no Electron or Node controls', async () => {
  const { source, spawned, child } = setup({ processEnv: { SHELL: '/bin/zsh', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--x', LANG: 'C' } });
  const pending = source.resolve();
  await flush();
  const { env } = spawned[0].options;
  assert.equal(env.DISABLE_AUTO_UPDATE, 'true');
  assert.equal(env.ZSH_TMUX_AUTOSTARTED, 'true');
  assert.equal(env.ZSH_TMUX_AUTOSTART, 'false');
  assert.equal(env.COPILOT_AGENTS_RESOLVING_ENVIRONMENT, '1');
  assert.equal(env.LANG, 'C');
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(env.NODE_OPTIONS, undefined);
  child().emit('close', 0, null);
  await pending;
});

test('$SHELL fallbacks: unset → /bin/zsh on macOS and /bin/bash on Linux; a missing file → the default', async () => {
  for (const [processEnv, platform, expected] of [
    [{}, 'darwin', '/bin/zsh'],
    [{}, 'linux', '/bin/bash'],
    [{ SHELL: '/nonexistent/zsh' }, 'linux', '/bin/bash'],
    [{ SHELL: '/usr/local/bin/fish' }, 'linux', '/usr/local/bin/fish'],
  ]) {
    const { source, spawned, child } = setup({ processEnv, platform });
    const pending = source.resolve();
    await flush();
    assert.equal(spawned[0].file, expected, JSON.stringify(processEnv));
    child().emit('close', 0, null);
    await pending;
  }
});

test('timeout: after 10 s the process group is killed and the lookup fails with the reason', async () => {
  const { source, timers, kills, entries } = setup();
  const pending = source.resolve();
  await flush();
  timers.advance(9999);
  assert.deepEqual(kills, []);
  timers.advance(1);
  assert.deepEqual(kills, [[-4321, 'SIGKILL']]);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'the login shell took longer than 10 s');
  assert.ok(entries.some((e) => e.level === 'warn' && e.text.startsWith("Login shell environment failed (the login shell took longer than 10 s); using Obsidian's environment with the known install folders")));
});

test('timeout: when the group kill throws, the shell itself is killed', async () => {
  const { source, timers, spawned } = setup();
  const kills = [];
  source.options.kill = (pid, signal) => {
    kills.push([pid, signal]);
    if (pid < 0) throw new Error('ESRCH');
  };
  const pending = source.resolve();
  await flush();
  assert.equal(spawned.length, 1);
  timers.advance(10_000);
  assert.deepEqual(kills, [[-4321, 'SIGKILL'], [4321, 'SIGKILL']]);
  assert.equal((await pending).ok, false);
});

test('more than 4 MB of output is an error, and the shell is killed', async () => {
  const { source, child, kills } = setup();
  const pending = source.resolve();
  await flush();
  child().stdout.emit('data', Buffer.alloc(SHELL_ENV_MAX_OUTPUT + 1, 'a'));
  const result = await pending;
  assert.deepEqual([result.ok, result.reason], [false, 'the login shell printed more than 4 MB']);
  assert.deepEqual(kills, [[-4321, 'SIGKILL']]);
});

test('no markers: fails with the reason and the start of stderr (at most 200 characters) as a detail', async () => {
  const { source, child, entries } = setup();
  const pending = source.resolve();
  await flush();
  child().stderr.emit('data', Buffer.from(`zsh: command not found: nvm ${'x'.repeat(300)}`));
  child().emit('close', 127, null);
  const result = await pending;
  assert.deepEqual([result.ok, result.reason], [false, 'the shell printed no environment']);
  const warn = entries.find((e) => e.level === 'warn');
  assert.ok(warn.text.includes('zsh: command not found: nvm'));
  assert.ok(warn.text.length < 400, 'stderr is cut');
});

test('a spawn error falls back with the error', async () => {
  const { source } = setup({ spawnError: new Error('spawn EACCES') });
  const result = await source.resolve();
  assert.deepEqual([result.ok, result.reason], [false, 'the login shell could not be started: spawn EACCES']);
});

test('an error event from the child falls back too', async () => {
  const { source, child } = setup();
  const pending = source.resolve();
  await flush();
  child().emit('error', new Error('spawn ENOENT'));
  const result = await pending;
  assert.deepEqual([result.ok, result.reason], [false, 'the login shell could not be started: spawn ENOENT']);
});

test('an unsupported shell (pwsh) falls back without starting anything', async () => {
  const { source, spawned } = setup({ processEnv: { SHELL: '/usr/local/bin/pwsh' }, files: ['/usr/local/bin/pwsh'] });
  const result = await source.resolve();
  assert.deepEqual([result.ok, result.reason, result.shell], [false, 'shell pwsh is not supported', 'pwsh']);
  assert.equal(spawned.length, 0);
});

test('log: the shell and its flags at debug, without the command', async () => {
  const { source, child, entries } = setup();
  const pending = source.resolve();
  await flush();
  child().emit('close', 0, null);
  await pending;
  assert.ok(entries.some((e) => e.level === 'debug' && e.text === 'Resolving login shell environment: /bin/zsh -i -l -c'));
  assert.ok(!entries.some((e) => e.text.includes(MARKER)));
});

test('the shell\'s environment is not written into the process environment', async () => {
  const processEnv = { SHELL: '/bin/zsh' };
  const { source, child } = setup({ processEnv });
  const pending = source.resolve();
  await flush();
  child().stdout.emit('data', Buffer.from(`${MARKER}NEW=1\0${MARKER}`));
  child().emit('close', 0, null);
  await pending;
  assert.deepEqual(processEnv, { SHELL: '/bin/zsh' });
});
