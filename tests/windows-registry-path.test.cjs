// The registry Path on Windows (runtime-connection "The CLI gets the current
// registry PATH on Windows"; design.md of cli-environment-and-discovery,
// Decision 4), with a stubbed execFile and the output shape of `reg query`.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { WindowsRegistryEnvironment, HKCU, HKLM } = loadSource('adapters/node/windows-registry-path.ts');

const regOut = (type, value) => `\r\nHKEY_X\\Environment\r\n    Path    ${type}    ${value}\r\n\r\n`;

const processEnv = {
  Path: 'C:\\Windows\\system32;C:\\Users\\me\\AppData\\Local\\Programs\\Obsidian;C:\\Windows',
  PATHEXT: '.COM;.EXE;.BAT;.CMD',
  TEMP: 'C:\\Users\\me\\AppData\\Local\\Temp',
  USERPROFILE: 'C:\\Users\\me',
  SystemRoot: 'C:\\Windows',
};

function setup(answers) {
  const { logger, entries } = recordingLogger();
  const calls = [];
  const source = new WindowsRegistryEnvironment({
    log: logger.forSource('runtime-connection'),
    processEnv,
    now: () => 0,
    execFile: async (file, args, options) => {
      calls.push({ file, args, options });
      const answer = answers[args[1]];
      if (answer instanceof Error) throw answer;
      return { stdout: answer, stderr: '' };
    },
  });
  return { source, calls, entries };
}

const notFound = () => Object.assign(new Error('Command failed: reg query'), { code: 1, stderr: 'ERROR: The system was unable to find the specified registry key or value.' });

test('reg.exe from System32 queries both hives without a shell, hidden, with a 10 s timeout', async () => {
  const { source, calls } = setup({ [HKLM]: regOut('REG_EXPAND_SZ', '%SystemRoot%\\system32'), [HKCU]: regOut('REG_SZ', 'C:\\u') });
  await source.resolve();
  assert.deepEqual(calls.map((c) => c.args), [['query', HKLM, '/v', 'Path'], ['query', HKCU, '/v', 'Path']]);
  assert.equal(calls[0].file, 'C:\\Windows\\System32\\reg.exe');
  assert.deepEqual(calls[0].options, { windowsHide: true, timeout: 10000 });
  assert.equal(HKCU, 'HKCU\\Environment');
  assert.equal(HKLM, 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment');
});

test('REG_EXPAND_SZ is expanded; machine before user, then entries only Obsidian\'s Path has; PATHEXT, TEMP, USERPROFILE kept', async () => {
  const { source } = setup({
    [HKLM]: regOut('REG_EXPAND_SZ', '%SystemRoot%\\system32;%SYSTEMROOT%;%Unknown%\\x'),
    [HKCU]: regOut('REG_EXPAND_SZ', '%USERPROFILE%\\AppData\\Local\\GitHubCopilotCLI\\;C:\\Windows\\System32\\'),
  });
  const result = await source.resolve();
  assert.equal(result.ok, true);
  assert.equal(result.source, 'windows-registry');
  assert.equal(result.env.Path, [
    'C:\\Windows\\system32', 'C:\\Windows', '%Unknown%\\x',
    'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\',
    'C:\\Users\\me\\AppData\\Local\\Programs\\Obsidian',
  ].join(';'));
  assert.equal(result.env.PATHEXT, '.COM;.EXE;.BAT;.CMD');
  assert.equal(result.env.TEMP, processEnv.TEMP);
  assert.equal(result.env.USERPROFILE, 'C:\\Users\\me');
  assert.equal(processEnv.Path.includes('GitHubCopilotCLI'), false, 'process.env unchanged');
});

test('a missing user Path value counts as empty', async () => {
  const { source, entries } = setup({ [HKLM]: regOut('REG_SZ', 'C:\\m'), [HKCU]: notFound() });
  const result = await source.resolve();
  assert.equal(result.ok, true);
  assert.equal(result.env.Path.split(';')[0], 'C:\\m');
  assert.ok(!entries.some((e) => e.level === 'warn'));
});

test('one hive failing: the other is used, with a warn', async () => {
  const { source, entries } = setup({ [HKLM]: Object.assign(new Error('timed out'), { killed: true }), [HKCU]: regOut('REG_SZ', 'C:\\u') });
  const result = await source.resolve();
  assert.equal(result.ok, true);
  assert.equal(result.env.Path.split(';')[0], 'C:\\u');
  assert.ok(entries.some((e) => e.level === 'warn' && e.text.startsWith('Registry Path could not be read (machine): timed out')));
});

test('both hives failing: the lookup fails with the reason', async () => {
  const { source } = setup({ [HKLM]: new Error('spawn ENOENT'), [HKCU]: new Error('spawn ENOENT') });
  const result = await source.resolve();
  assert.deepEqual([result.ok, result.source, result.reason], [false, 'windows-registry', 'the registry Path could not be read: spawn ENOENT']);
});

test('U+FFFD: a garbled entry is replaced by the matching process entry, or dropped with a warn', async () => {
  const env = { ...processEnv, Path: 'C:\\Users\\Jürg\\bin;C:\\Windows' };
  const { logger, entries } = recordingLogger();
  const source = new WindowsRegistryEnvironment({
    log: logger.forSource('runtime-connection'),
    processEnv: env,
    now: () => 0,
    execFile: async (_file, args) => ({ stdout: args[1] === HKCU ? regOut('REG_SZ', 'C:\\Users\\J\uFFFDrg\\bin;C:\\Users\\J\uFFFDrg\\other') : regOut('REG_SZ', 'C:\\Windows'), stderr: '' }),
  });
  const result = await source.resolve();
  assert.equal(result.env.Path, 'C:\\Windows;C:\\Users\\Jürg\\bin');
  assert.ok(entries.some((e) => e.level === 'warn' && e.text === 'Dropped a registry Path entry that could not be decoded'));
});
