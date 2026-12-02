// Native binary first (runtime-connection "The native CLI binary is preferred
// over a loader or shim"; design.md of cli-environment-and-discovery, Decision 8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { classifyHit, nativeBinaryCandidates } = loadSource('core/runtime/discovery.ts');

test('classifyHit: a hit whose real path is a .js is the npm loader; its package is the loader folder', () => {
  assert.deepEqual(
    classifyHit({ hit: '/opt/homebrew/bin/copilot', real: '/opt/homebrew/lib/node_modules/@github/copilot/npm-loader.js', platform: 'darwin' }),
    { kind: 'loader', packageDir: '/opt/homebrew/lib/node_modules/@github/copilot' },
  );
  assert.equal(classifyHit({ hit: 'C:\\p\\npm-loader.js', real: null, platform: 'win32' }).kind, 'loader');
});

test('classifyHit: .cmd, .bat and .ps1 on Windows are shims of npm\'s global layout; other files are native', () => {
  for (const ext of ['cmd', 'CMD', 'bat', 'ps1']) {
    assert.deepEqual(classifyHit({ hit: `C:\\npm\\prefix\\copilot.${ext}`, real: null, platform: 'win32' }),
      { kind: 'shim', packageDir: 'C:\\npm\\prefix\\node_modules\\@github\\copilot' });
  }
  assert.deepEqual(classifyHit({ hit: 'C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.exe', real: null, platform: 'win32' }), { kind: 'native' });
  assert.deepEqual(classifyHit({ hit: '/usr/local/bin/copilot', real: '/usr/local/bin/copilot', platform: 'linux' }), { kind: 'native' });
  assert.deepEqual(classifyHit({ hit: '/x/copilot.cmd', real: null, platform: 'linux' }), { kind: 'native' });
});

test('macOS layout as measured: nested before hoisted', () => {
  assert.deepEqual(nativeBinaryCandidates({ packageDir: '/opt/homebrew/lib/node_modules/@github/copilot', platform: 'darwin', arch: 'arm64', musl: false }), [
    '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot',
    '/opt/homebrew/lib/node_modules/@github/copilot-darwin-arm64/copilot',
  ]);
});

test('Windows layout of the probe: copilot-win32-x64\\copilot.exe, nested then hoisted', () => {
  assert.deepEqual(nativeBinaryCandidates({ packageDir: 'C:\\npm\\prefix\\node_modules\\@github\\copilot', platform: 'win32', arch: 'x64', musl: false }), [
    'C:\\npm\\prefix\\node_modules\\@github\\copilot\\node_modules\\@github\\copilot-win32-x64\\copilot.exe',
    'C:\\npm\\prefix\\node_modules\\@github\\copilot-win32-x64\\copilot.exe',
  ]);
});

test('Linux with musl: linuxmusl before linux at each location', () => {
  assert.deepEqual(nativeBinaryCandidates({ packageDir: '/usr/lib/node_modules/@github/copilot', platform: 'linux', arch: 'x64', musl: true }), [
    '/usr/lib/node_modules/@github/copilot/node_modules/@github/copilot-linuxmusl-x64/copilot',
    '/usr/lib/node_modules/@github/copilot/node_modules/@github/copilot-linux-x64/copilot',
    '/usr/lib/node_modules/@github/copilot-linuxmusl-x64/copilot',
    '/usr/lib/node_modules/@github/copilot-linux-x64/copilot',
  ]);
  assert.equal(nativeBinaryCandidates({ packageDir: '/p', platform: 'linux', arch: 'x64', musl: false }).length, 2);
  assert.deepEqual(nativeBinaryCandidates({ packageDir: '/p', platform: 'freebsd', arch: 'x64', musl: false }), []);
});
