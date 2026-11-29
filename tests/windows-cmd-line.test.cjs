// The cmd.exe command line for Windows .cmd/.bat shims (runtime-connection
// "Windows command shims can be used as the CLI"; design.md of
// cli-environment-and-discovery, Decision 9): quoting ported from cross-spawn
// 7.1.1's batch-file escaping. The real argv check is Windows-only (task 8.2).
const test = require('node:test');
const assert = require('node:assert/strict');
const { quoteCmdLine } = require('../build-patches/windows-cmd-line.cjs');

test('a spaced path with (x86) is quoted as one name; plain arguments are quoted', () => {
  assert.equal(
    quoteCmdLine('C:\\Program Files (x86)\\npm\\copilot.cmd', ['--headless', '--port', '0']),
    '""C:\\Program Files (x86)\\npm\\copilot.cmd" "--headless" "--port" "0""',
  );
});

test('spaces and meta characters stay literal inside quotes: no ^ escapes', () => {
  assert.equal(quoteCmdLine('C:\\a\\copilot.cmd', ['--log-dir', 'C:\\probe\\log dir', 'a&b', 'x^y', 'p|q<r>']),
    '""C:\\a\\copilot.cmd" "--log-dir" "C:\\probe\\log dir" "a&b" "x^y" "p|q<r>""');
});

test('% is neutralised with %%cd:~,% in the command and the arguments', () => {
  assert.equal(quoteCmdLine('C:\\100%\\copilot.cmd', ['%PATH%']), '""C:\\100%%cd:~,%\\copilot.cmd" "%%cd:~,%PATH%%cd:~,%""');
});

test('a " inside an argument becomes "", with the backslashes before it doubled', () => {
  assert.equal(quoteCmdLine('c.cmd', ['say "hi"']), '""c.cmd" "say ""hi""""');
  assert.equal(quoteCmdLine('c.cmd', ['a\\"b']), '""c.cmd" "a\\\\""b""');
});

test('trailing backslashes are doubled before the closing quote; inner ones stay', () => {
  assert.equal(quoteCmdLine('c.cmd', ['C:\\dir\\', 'C:\\a\\b']), '""c.cmd" "C:\\dir\\\\" "C:\\a\\b""');
});

test('a line break in the command or an argument throws', () => {
  assert.throws(() => quoteCmdLine('c.cmd', ['a\nb']), /cannot contain line breaks/);
  assert.throws(() => quoteCmdLine('c\r.cmd', []), /cannot contain line breaks/);
});

test('the same as cross-spawn\'s own batchCommand and batchArgument, when cross-spawn is installed', (t) => {
  let escape;
  try {
    escape = require('cross-spawn/lib/util/escape');
  } catch {
    return t.skip('cross-spawn is not installed');
  }
  if (typeof escape.batchArgument !== 'function') return t.skip('cross-spawn before 7.1 has no batch-file escaping');
  const file = 'C:\\Program Files (x86)\\npm\\100%\\copilot.cmd';
  const args = ['--log-dir', 'C:\\probe\\log dir\\', 'say "hi"', 'a\\"b', '%X%', '&|<>^!', ''];
  const expected = `"${[escape.batchCommand(file), ...args.map((a) => escape.batchArgument(a))].join(' ')}"`;
  assert.equal(quoteCmdLine(file, args), expected);
});
