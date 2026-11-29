// Login-shell invocation and parsing in core (runtime-connection "The CLI gets
// the user's login-shell environment on macOS and Linux"; design.md of
// cli-environment-and-discovery, Decision 3).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { shellInvocation, newMarker, shellCommand, parseShellOutput, defaultShell } = loadSource('core/runtime/shell-env.ts');

const M = '__COPILOT_AGENTS_ENV_0123456789abcdef__';

test('flags: -i -l -c for sh-family shells and fish, -ic for tcsh and csh', () => {
  for (const shell of ['/bin/zsh', '/bin/bash', '/usr/local/bin/fish', '/bin/sh', '/bin/dash', '/bin/ksh', '/usr/bin/mksh', '/opt/odd-shell']) {
    const inv = shellInvocation(shell, M);
    assert.equal(inv.file, shell);
    assert.deepEqual(inv.args.slice(0, 3), ['-i', '-l', '-c'], shell);
    assert.equal(inv.args[3], shellCommand(M));
  }
  for (const shell of ['/bin/tcsh', '/bin/csh']) {
    assert.deepEqual(shellInvocation(shell, M).args, ['-ic', shellCommand(M)]);
  }
  assert.equal(shellInvocation('/bin/zsh', M).name, 'zsh');
});

test('pwsh, nu and xonsh are not supported', () => {
  for (const shell of ['/usr/local/bin/pwsh', '/opt/nu', '/usr/bin/xonsh', '/usr/bin/pwsh.exe']) {
    const inv = shellInvocation(shell, M);
    assert.equal(inv.unsupported, true, shell);
    assert.match(inv.reason, /^shell (pwsh|nu|xonsh) is not supported$/);
  }
});

test('the command prints the environment between two markers, with env -0 and a plain env fallback', () => {
  assert.equal(shellCommand(M), `printf '%s' '${M}'; env -0 || env; printf '%s' '${M}'`);
});

test('markers are new per run: 16 hex digits from the random source', () => {
  assert.equal(newMarker(() => 'deadbeefdeadbeef'), '__COPILOT_AGENTS_ENV_deadbeefdeadbeef__');
  assert.throws(() => newMarker(() => 'xyz'));
});

test('default shell: $SHELL when absolute, else /bin/zsh on macOS and /bin/bash on Linux', () => {
  assert.equal(defaultShell('/usr/local/bin/fish', 'darwin'), '/usr/local/bin/fish');
  assert.equal(defaultShell(undefined, 'darwin'), '/bin/zsh');
  assert.equal(defaultShell('', 'linux'), '/bin/bash');
  assert.equal(defaultShell('zsh', 'linux'), '/bin/bash');
});

test('parse: NUL-separated output keeps multi-line values intact', () => {
  const out = `${M}HOME=/Users/me\0MULTI=line one\nline two\0PATH=/a:/b\0${M}`;
  assert.deepEqual(parseShellOutput(out, M), { ok: true, env: { HOME: '/Users/me', MULTI: 'line one\nline two', PATH: '/a:/b' } });
});

test('parse: newline output (no env -0) appends continuation lines to the previous value', () => {
  const out = `${M}HOME=/home/me\nMULTI=line one\nline two\nPATH=/a\n${M}`;
  assert.deepEqual(parseShellOutput(out, M), { ok: true, env: { HOME: '/home/me', MULTI: 'line one\nline two', PATH: '/a' } });
});

test('parse: noise before and after the markers is ignored; values may contain =', () => {
  const out = `Welcome to zsh!\n${M}A=1\0B=x=y\0${M}bye\n`;
  assert.deepEqual(parseShellOutput(out, M), { ok: true, env: { A: '1', B: 'x=y' } });
});

test('parse: no markers, or only one, is an error', () => {
  assert.deepEqual(parseShellOutput('A=1\n', M), { ok: false, reason: 'the shell printed no environment' });
  assert.deepEqual(parseShellOutput(`${M}A=1\n`, M), { ok: false, reason: 'the shell printed no environment' });
});
