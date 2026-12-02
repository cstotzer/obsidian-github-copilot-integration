// The file checks of discovery (src/adapters/node/file-probe.ts; design.md of
// cli-environment-and-discovery, Decisions 7 and 8) on real temp files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadSource } = require('./helpers/load-source.cjs');

const { NodeFileProbe, isMuslFrom } = loadSource('adapters/node/file-probe.ts');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-probe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('checkExecutable: found, missing, a directory counts as missing, and on POSIX the execute bit matters', async (t) => {
  const dir = tempDir(t);
  const exe = path.join(dir, 'copilot');
  fs.writeFileSync(exe, '#!/bin/sh\n');
  fs.chmodSync(exe, 0o755);
  const plain = path.join(dir, 'plain');
  fs.writeFileSync(plain, 'x');
  fs.chmodSync(plain, 0o644);
  const probe = new NodeFileProbe();
  assert.equal(await probe.checkExecutable(exe), 'found');
  assert.equal(await probe.checkExecutable(path.join(dir, 'nope')), 'missing');
  assert.equal(await probe.checkExecutable(dir), 'missing');
  assert.equal(await probe.checkExecutable(plain), process.platform === 'win32' ? 'found' : 'not-executable');
  assert.equal(await new NodeFileProbe({ platform: 'win32' }).checkExecutable(plain), 'found', 'no execute bit on Windows');
});

test('realpath follows a symlink like the npm loader link; readText and exists', async (t) => {
  if (process.platform === 'win32') return t.skip('symlinks need privileges on Windows');
  const dir = tempDir(t);
  const loader = path.join(dir, 'npm-loader.js');
  fs.writeFileSync(loader, 'console.log(1)');
  const link = path.join(dir, 'copilot');
  fs.symlinkSync(loader, link);
  const probe = new NodeFileProbe();
  assert.equal(await probe.realpath(link), fs.realpathSync(loader));
  assert.equal(await probe.realpath(path.join(dir, 'nope')), null);
  assert.equal(await probe.readText(loader), 'console.log(1)');
  assert.equal(await probe.readText(path.join(dir, 'nope')), null);
  assert.equal(await probe.exists(dir), true);
  assert.equal(await probe.exists(path.join(dir, 'nope')), false);
});

test('musl: no glibc version in the process report means musl; without a report, /lib/ld-musl-* decides', () => {
  assert.equal(isMuslFrom({ platform: 'darwin', report: undefined, libEntries: ['ld-musl-x86_64.so.1'] }), false);
  assert.equal(isMuslFrom({ platform: 'linux', report: { header: { glibcVersionRuntime: '2.39' } }, libEntries: [] }), false);
  assert.equal(isMuslFrom({ platform: 'linux', report: { header: {} }, libEntries: [] }), true);
  assert.equal(isMuslFrom({ platform: 'linux', report: undefined, libEntries: ['ld-musl-aarch64.so.1'] }), true);
  assert.equal(isMuslFrom({ platform: 'linux', report: undefined, libEntries: ['ld-linux-x86-64.so.2'] }), false);
});

test('listDir: names, modification times and folders; a missing folder gives an empty list', async (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'GitHub.Copilot_a'));
  fs.writeFileSync(path.join(dir, 'file.txt'), 'x');
  const probe = new NodeFileProbe();
  const entries = (await probe.listDir(dir)).sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(entries.map((e) => [e.name, e.isDirectory]), [['file.txt', false], ['GitHub.Copilot_a', true]]);
  assert.ok(entries.every((e) => typeof e.mtimeMs === 'number' && e.mtimeMs > 0));
  assert.deepEqual(await probe.listDir(path.join(dir, 'nope')), []);
});
