// Runtime states and their texts (runtime-connection: "The Copilot CLI section
// shows the runtime state", "Chat and actions report a runtime that isn't running").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { describeRuntimeState, isReady, RuntimeNotRunning, RECONNECT_LOCATION } = loadSource('core/runtime/state.ts');

test('labels per state', () => {
  const labels = [
    { status: 'stopped' },
    { status: 'starting', since: 0 },
    { status: 'ready', cliPath: '/bin/copilot', foundBy: 'known location', since: 0 },
    { status: 'missing', reason: 'GitHub Copilot CLI not found.' },
    { status: 'failed', reason: 'spawn EACCES', error: new Error('spawn EACCES'), cliPath: '/bin/copilot' },
  ].map((s) => describeRuntimeState(s).label);
  assert.deepEqual(labels, ['Stopped', 'Starting…', 'Ready', 'Not found', 'Failed']);
});

test('ready names the CLI path and how it was found', () => {
  const text = describeRuntimeState({ status: 'ready', cliPath: '/opt/homebrew/bin/copilot', foundBy: 'known location', since: 0 });
  assert.equal(text.detail, 'Running /opt/homebrew/bin/copilot (known location).');
});

test('missing: the reason, and a pointer to Reconnect after installing', () => {
  const text = describeRuntimeState({ status: 'missing', reason: 'GitHub Copilot CLI not found. Please install it.' });
  assert.equal(text.detail, 'GitHub Copilot CLI not found. Please install it.');
  assert.equal(text.notRunning, `Copilot isn't running: GitHub Copilot CLI not found. Please install it. Use Reconnect in ${RECONNECT_LOCATION} after installing it.`);
});

test('failed: the error as reason, ended with a full stop, and a pointer to Reconnect', () => {
  const text = describeRuntimeState({ status: 'failed', reason: 'spawn EACCES', error: null, cliPath: null });
  assert.equal(text.detail, 'Copilot could not be started: spawn EACCES.');
  assert.match(text.notRunning, /^Copilot isn't running: spawn EACCES\. Use Reconnect in .+ to try again\.$/);
});

test('isReady is true only for ready', () => {
  assert.equal(isReady({ status: 'ready', cliPath: 'x', foundBy: 'override', since: 0 }), true);
  for (const s of [{ status: 'stopped' }, { status: 'starting', since: 0 }, { status: 'missing', reason: 'r' }]) {
    assert.equal(isReady(s), false);
  }
});

test('RuntimeNotRunning carries the state and the not-running text', () => {
  const state = { status: 'missing', reason: 'not found' };
  const error = new RuntimeNotRunning(state);
  assert.equal(error.state, state);
  assert.equal(error.message, describeRuntimeState(state).notRunning);
  assert.equal(error.name, 'RuntimeNotRunning');
});
