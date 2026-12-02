// The PID file of the CLIs the plugin started (src/adapters/node/pid-file.ts;
// design.md of runtime-crash-recovery, Decision 6; ADR 0018).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { JsonPidFile, pidFilePath } = loadSource('adapters/node/pid-file.ts');

function setup(fsOps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pid-file-'));
  const file = path.join(dir, 'logs', 'vault-bef1e6.cli-pids.json');
  const { logger, entries } = recordingLogger();
  const pidFile = new JsonPidFile(file, logger.forSource('runtime-connection'), fsOps);
  const lines = (level) => entries.filter((e) => e.level === level && e.source === 'runtime-connection').map((e) => e.text);
  return { dir, file, pidFile, lines };
}

const rec = (pid) => ({ pid, startedAt: '2026-11-30T21:00:00.000Z', image: 'copilot', cliPath: '/bin/copilot', vaultId: 'bef1e6' });

test('pidFilePath: next to the default log file, .log replaced by .cli-pids.json', () => {
  assert.equal(pidFilePath('/Users/x/Library/Logs/copilot-agents/vault-bef1e6.log'), '/Users/x/Library/Logs/copilot-agents/vault-bef1e6.cli-pids.json');
  assert.equal(pidFilePath('C:\\Users\\x\\AppData\\Local\\copilot-agents\\logs\\vault-bef1e6.log'), 'C:\\Users\\x\\AppData\\Local\\copilot-agents\\logs\\vault-bef1e6.cli-pids.json');
});

test('a missing file reads as no entries; add, remove and read; the format has a version', async () => {
  const { file, pidFile, lines } = setup();
  assert.deepEqual(await pidFile.read(), []);
  await pidFile.add(rec(101));
  await pidFile.add(rec(102));
  assert.deepEqual((await pidFile.read()).map((r) => r.pid), [101, 102]);
  await pidFile.remove(101);
  assert.deepEqual(await pidFile.read(), [rec(102)]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: 1, entries: [rec(102)] });
  assert.ok(lines('debug').includes('Copilot CLI PID file: added pid 101'));
  assert.ok(lines('debug').includes('Copilot CLI PID file: removed pid 101'));
  assert.ok(lines('debug').includes('Copilot CLI PID file: read 1 entries'));
});

test('adds and removes that overlap are applied one after the other', async () => {
  const { pidFile } = setup();
  await Promise.all([pidFile.add(rec(1)), pidFile.add(rec(2)), pidFile.add(rec(3)), pidFile.remove(2)]);
  assert.deepEqual((await pidFile.read()).map((r) => r.pid), [1, 3]);
});

test('each write is a temp file plus a rename, and no temp file is left', async () => {
  const calls = [];
  const fsp = require('node:fs/promises');
  const spy = {
    readFile: fsp.readFile,
    mkdir: fsp.mkdir,
    writeFile: async (p, data) => { calls.push(['writeFile', path.basename(p)]); return fsp.writeFile(p, data); },
    rename: async (from, to) => { calls.push(['rename', path.basename(from), path.basename(to)]); return fsp.rename(from, to); },
  };
  const { file, pidFile } = setup(spy);
  await pidFile.add(rec(7));
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], 'writeFile');
  assert.match(calls[0][1], /^vault-bef1e6\.cli-pids\.json\.tmp-/);
  assert.deepEqual(calls[1], ['rename', calls[0][1], 'vault-bef1e6.cli-pids.json']);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['vault-bef1e6.cli-pids.json']);
});

test('an unreadable file → null and a warn line; an add then starts a new file', async () => {
  const { file, pidFile, lines } = setup();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{ not json');
  assert.equal(await pidFile.read(), null);
  assert.ok(lines('warn').some((t) => t.startsWith('Copilot CLI PID file could not be read')), lines('warn').join(' | '));
  await pidFile.add(rec(9));
  assert.deepEqual(await pidFile.read(), [rec(9)]);
});

test('a file with entries of the wrong shape → null and a warn line', async () => {
  const { file, pidFile, lines } = setup();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: 1, entries: [{ pid: 'x' }] }));
  assert.equal(await pidFile.read(), null);
  assert.ok(lines('warn').some((t) => t.startsWith('Copilot CLI PID file could not be read')));
});

test('a write that fails → a warn line, and no throw', async () => {
  const fsp = require('node:fs/promises');
  const failing = { readFile: fsp.readFile, mkdir: fsp.mkdir, rename: fsp.rename, writeFile: async () => { throw new Error('EACCES: permission denied'); } };
  const { pidFile, lines } = setup(failing);
  await pidFile.add(rec(11));
  assert.ok(lines('warn').some((t) => t.startsWith('Copilot CLI PID file could not be written')), lines('warn').join(' | '));
});
