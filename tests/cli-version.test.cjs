// The --version probe (src/adapters/node/cli-version.ts; design.md of
// runtime-health-checks, Decision 5), with a stubbed execFile.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { probeCliVersion, parseCliVersion, VERSION_PROBE_TIMEOUT_MS } = loadSource('adapters/node/cli-version.ts');

const launch = { cliPath: '/opt/homebrew/bin/copilot', env: { PATH: '/usr/bin' }, workingDirectory: '/ws', logLevel: 'info' };

function setup(answer) {
  const { logger, entries } = recordingLogger();
  const calls = [];
  const execFile = async (file, args, options) => {
    calls.push({ file, args, options });
    if (answer instanceof Error) throw answer;
    return { stdout: answer, stderr: '' };
  };
  return { log: logger.forSource('runtime-connection'), entries, calls, execFile };
}

test('parseCliVersion: the measured output, a pre-release, and no version', () => {
  assert.equal(parseCliVersion("GitHub Copilot CLI 1.0.117.\nRun 'copilot update' to check for updates.\n"), '1.0.117');
  assert.equal(parseCliVersion('GitHub Copilot CLI 1.0.118-2.'), '1.0.118-2');
  assert.equal(parseCliVersion('no version here'), null);
});

test('runs <cliPath> --version with the launch environment, hidden, with a 5 s timeout; logs at debug', async () => {
  const s = setup("GitHub Copilot CLI 1.0.117.\nRun 'copilot update' to check for updates.\n");
  assert.equal(await probeCliVersion(launch, { platform: 'darwin', execFile: s.execFile, log: s.log }), '1.0.117');
  assert.deepEqual(s.calls[0], { file: '/opt/homebrew/bin/copilot', args: ['--no-auto-update', '--version'], options: { env: { PATH: '/usr/bin' }, timeout: 5000, windowsHide: true } });
  assert.equal(VERSION_PROBE_TIMEOUT_MS, 5000);
  assert.ok(s.entries.some((e) => e.level === 'debug' && e.text === 'Copilot CLI --version: GitHub Copilot CLI 1.0.117.'));
});

test('a failure or timeout gives null, logged at debug', async () => {
  const s = setup(Object.assign(new Error('Command failed'), { killed: true }));
  assert.equal(await probeCliVersion(launch, { platform: 'darwin', execFile: s.execFile, log: s.log }), null);
  assert.ok(s.entries.some((e) => e.level === 'debug' && e.text.startsWith('Copilot CLI --version failed: Command failed')));
});

test('Windows .cmd: through cmd.exe /d /e:on /v:off /s /c with the path quoted and % neutralised, verbatim', async () => {
  const s = setup('GitHub Copilot CLI 1.0.100.\r\n');
  const cmdLaunch = { ...launch, cliPath: 'C:\\Program Files (x86)\\100%\\copilot.cmd', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' } };
  assert.equal(await probeCliVersion(cmdLaunch, { platform: 'win32', execFile: s.execFile, log: s.log }), '1.0.100');
  assert.equal(s.calls[0].file, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(s.calls[0].args, ['/d', '/e:on', '/v:off', '/s', '/c', '""C:\\Program Files (x86)\\100%%cd:~,%\\copilot.cmd" "--no-auto-update" "--version""']);
  assert.equal(s.calls[0].options.windowsVerbatimArguments, true);
});

test('Windows .cmd: the command line is the shared quoteCmdLine (build-patches/windows-cmd-line.cjs) for path and arguments', async () => {
  const { quoteCmdLine } = require('../build-patches/windows-cmd-line.cjs');
  const { VERSION_PROBE_ARGS } = loadSource('adapters/node/cli-version.ts');
  for (const cliPath of ['C:\\Program Files (x86)\\100%\\copilot.cmd', 'C:\\a & b\\^caret\\copilot.cmd', 'C:\\Users\\x\\copilot check (x86)\\copilot.bat']) {
    const s = setup('GitHub Copilot CLI 1.0.117.\r\n');
    await probeCliVersion({ ...launch, cliPath, env: {} }, { platform: 'win32', execFile: s.execFile, log: s.log });
    assert.equal(s.calls[0].args.at(-1), quoteCmdLine(cliPath, VERSION_PROBE_ARGS), cliPath);
  }
});
