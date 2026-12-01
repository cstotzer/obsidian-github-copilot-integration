// Approvals the standalone CLI saved for the plugin's working directory
// (tool-permissions, task 3.4; design.md Decision 11): a warn with the path and
// the count, never the approvals' contents; debug for a missing, unreadable or
// invalid file and for no entry.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { warnOnCliApprovals, cliPermissionsFile } = loadSource('adapters/node/cli-approvals.ts');

const WORKDIR = '/Users/alex/Library/Application Support/copilot-agents/workspace';

async function run({ files = {}, env = {}, platform = 'darwin', home = '/Users/alex', workingDirectory = WORKDIR, readError } = {}) {
  const { logger, entries } = recordingLogger('debug');
  const reads = [];
  await warnOnCliApprovals({
    env, home, platform, workingDirectory, log: logger.forSource('tool-permissions'),
    readFile: async (file) => {
      reads.push(file);
      if (readError) throw readError;
      if (!(file in files)) throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' });
      return files[file];
    },
  });
  return { entries: entries.filter((e) => e.source === 'tool-permissions'), reads };
}

const config = (locations) => JSON.stringify({ locations });
const approvals = [
  { kind: 'shell', command: 'rm-secret-tool' },
  { kind: 'url', domain: 'secret.example' },
  { kind: 'mcp', serverName: 'secret-server', toolName: 'secret_tool' },
];

test('the file is under ~/.copilot, or under an absolute COPILOT_HOME', () => {
  assert.equal(cliPermissionsFile({}, '/Users/alex', 'darwin'), '/Users/alex/.copilot/permissions-config.json');
  assert.equal(cliPermissionsFile({ COPILOT_HOME: '/opt/cp' }, '/Users/alex', 'linux'), '/opt/cp/permissions-config.json');
  assert.equal(cliPermissionsFile({ COPILOT_HOME: 'relative' }, '/Users/alex', 'linux'), '/Users/alex/.copilot/permissions-config.json');
  assert.equal(cliPermissionsFile({}, 'C:\\Users\\alex', 'win32'), 'C:\\Users\\alex\\.copilot\\permissions-config.json');
});

test('an entry for the working directory: a warn with the path and the count, no tool names', async () => {
  const file = '/Users/alex/.copilot/permissions-config.json';
  const { entries } = await run({ files: { [file]: config({ [WORKDIR]: { tool_approvals: approvals }, '/elsewhere': { tool_approvals: [{}] } }) } });
  const warns = entries.filter((e) => e.level === 'warn');
  assert.equal(warns.length, 1);
  assert.match(warns[0].text, /saved 3 approvals/);
  assert.ok(warns[0].text.includes(WORKDIR));
  assert.ok(warns[0].text.includes(file));
  for (const secret of ['rm-secret-tool', 'secret.example', 'secret-server', 'secret_tool', 'shell', 'mcp']) {
    assert.ok(!entries.some((e) => e.text.includes(secret)), `no "${secret}" in the log`);
  }
});

test('COPILOT_HOME is read; a trailing separator in the entry still matches', async () => {
  const { entries, reads } = await run({
    env: { COPILOT_HOME: '/opt/cp' },
    files: { '/opt/cp/permissions-config.json': config({ [`${WORKDIR}/`]: { tool_approvals: [approvals[0]] } }) },
  });
  assert.deepEqual(reads, ['/opt/cp/permissions-config.json']);
  assert.match(entries.find((e) => e.level === 'warn').text, /saved 1 approval for/);
});

test('an entry for a parent folder only does not warn (exact path)', async () => {
  const { entries } = await run({
    files: { '/Users/alex/.copilot/permissions-config.json': config({ '/Users/alex': { tool_approvals: approvals } }) },
  });
  assert.equal(entries.filter((e) => e.level === 'warn').length, 0);
  assert.ok(entries.some((e) => e.level === 'debug' && /No CLI-saved approvals for the working directory/.test(e.text)));
});

test('no entry, a missing file, an unreadable file and invalid JSON are logged at debug only', async () => {
  const cases = [
    [{ files: { '/Users/alex/.copilot/permissions-config.json': config({}) } }, /No CLI-saved approvals for the working directory/],
    [{ files: { '/Users/alex/.copilot/permissions-config.json': '{}' } }, /No CLI-saved approvals for the working directory/],
    [{}, /does not exist/],
    [{ readError: Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }) }, /could not be read \(EACCES\)/],
    [{ files: { '/Users/alex/.copilot/permissions-config.json': '{ not json' } }, /not valid JSON/],
  ];
  for (const [input, pattern] of cases) {
    const { entries } = await run(input);
    assert.equal(entries.filter((e) => e.level !== 'debug').length, 0, String(pattern));
    assert.ok(entries.some((e) => e.level === 'debug' && pattern.test(e.text)), String(pattern));
  }
});

test('Windows: the working directory matches case-insensitively', async () => {
  const { entries } = await run({
    platform: 'win32',
    home: 'C:\\Users\\alex',
    workingDirectory: 'C:\\Users\\alex\\AppData\\Local\\copilot-agents\\workspace',
    files: { 'C:\\Users\\alex\\.copilot\\permissions-config.json': config({ 'c:\\users\\alex\\appdata\\local\\copilot-agents\\workspace': { tool_approvals: approvals } }) },
  });
  assert.match(entries.find((e) => e.level === 'warn').text, /saved 3 approvals/);
});
