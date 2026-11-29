// getPickedFilePath (src/main.ts): the path of a file chosen with Browse
// (runtime-connection, "Choose the file with Browse").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { getPickedFilePath } = loadSource('main.ts', {
  obsidian: { Plugin: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, ItemView: class {}, Notice: class {} },
  '@microsoft/copilot-sdk': { CopilotClient: class {}, RuntimeConnection: {} },
  './chatView': {}, './spinnerPlugin': {}, './requestPositionTracker': {}, './inlineEditPopup': {}, './inlineDiffView': {},
  './sessionPolicy': {}, './turnRunner': {},
});

const file = { name: 'copilot' };
const electronWindow = (getPathForFile) => ({ require: (id) => (id === 'electron' ? { webUtils: { getPathForFile } } : undefined) });

test('Electron 32 and later: the path comes from webUtils.getPathForFile', () => {
  assert.equal(getPickedFilePath(file, electronWindow((f) => (f === file ? '/opt/homebrew/bin/copilot' : ''))), '/opt/homebrew/bin/copilot');
});

test('older Electron: File.path is used when webUtils is missing or fails', () => {
  const oldFile = { name: 'copilot', path: 'C:\\npm\\copilot.cmd' };
  assert.equal(getPickedFilePath(oldFile, { require: () => ({}) }), 'C:\\npm\\copilot.cmd');
  assert.equal(getPickedFilePath(oldFile, electronWindow(() => { throw new Error('not a File'); })), 'C:\\npm\\copilot.cmd');
  assert.equal(getPickedFilePath(oldFile, {}), 'C:\\npm\\copilot.cmd');
});

test('no path at all gives null, and nothing is saved', () => {
  assert.equal(getPickedFilePath(file, electronWindow(() => '')), null);
});
