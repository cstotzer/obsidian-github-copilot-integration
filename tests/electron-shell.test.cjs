// Opening the log folder (diagnostics-logging "The Diagnostics section … opens the log folder").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const opened = [];
const shell = { openPath: async (folder) => { opened.push(folder); return folder.includes('bad') ? 'Failed to open path' : ''; } };
const { openFolder, loadShell } = loadSource('adapters/electron/shell.ts', { electron: { shell } });

test('openFolder opens the folder and resolves to null on success', async () => {
  assert.equal(await openFolder('/Users/me/Library/Logs/copilot-agents'), null);
  assert.deepEqual(opened.at(-1), '/Users/me/Library/Logs/copilot-agents');
});

test('openFolder returns the reason when the shell reports or throws an error', async () => {
  assert.equal(await openFolder('/bad'), 'Failed to open path');
  assert.equal(await openFolder('/x', { openPath: async () => { throw new Error('no file manager'); } }), 'no file manager');
  assert.equal(await openFolder('/x', null), 'the system file manager is not available');
});

test('loadShell uses electron.shell', () => {
  assert.equal(loadShell(), shell);
});
