const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

// The deny-all handler moved to the action policy (tool-permissions): see
// tests/permission-policy.test.cjs and tests/sdk-copilot-runtime.test.cjs.
const { getWorkspaceDirectory } = loadSource('adapters/node/workspace-directory.ts');

test('workspace directory on macOS', () => {
  assert.equal(
    getWorkspaceDirectory({ pluginId: 'my-plugin', platform: 'darwin', env: {}, homedir: '/Users/alex' }),
    '/Users/alex/Library/Application Support/my-plugin/workspace',
  );
});

test('workspace directory on Windows uses LOCALAPPDATA', () => {
  assert.equal(
    getWorkspaceDirectory({
      pluginId: 'my-plugin',
      platform: 'win32',
      env: { LOCALAPPDATA: 'C:\\Users\\alex\\AppData\\Local' },
      homedir: 'C:\\Users\\alex',
    }),
    'C:\\Users\\alex\\AppData\\Local\\my-plugin\\workspace',
  );
});

test('workspace directory on Windows without LOCALAPPDATA falls back to the home folder', () => {
  assert.equal(
    getWorkspaceDirectory({ pluginId: 'my-plugin', platform: 'win32', env: {}, homedir: 'C:\\Users\\alex' }),
    'C:\\Users\\alex\\AppData\\Local\\my-plugin\\workspace',
  );
});

test('workspace directory on Linux uses XDG_STATE_HOME', () => {
  assert.equal(
    getWorkspaceDirectory({ pluginId: 'my-plugin', platform: 'linux', env: { XDG_STATE_HOME: '/data/state' }, homedir: '/home/alex' }),
    '/data/state/my-plugin/workspace',
  );
});

test('workspace directory on Linux without XDG_STATE_HOME uses ~/.local/state', () => {
  assert.equal(
    getWorkspaceDirectory({ pluginId: 'my-plugin', platform: 'linux', env: {}, homedir: '/home/alex' }),
    '/home/alex/.local/state/my-plugin/workspace',
  );
});

test('a relative XDG_STATE_HOME is ignored', () => {
  assert.equal(
    getWorkspaceDirectory({ pluginId: 'my-plugin', platform: 'linux', env: { XDG_STATE_HOME: 'state' }, homedir: '/home/alex' }),
    '/home/alex/.local/state/my-plugin/workspace',
  );
});
