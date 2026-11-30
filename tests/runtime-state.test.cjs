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

// ── runtime-health-checks: incompatible, signed-out, version and sign-in in ready ──

const auth = (kind, login = 'octo') => ({ signedIn: true, kind, login });

test('ready with version and sign-in; the environment-token note; a check error', () => {
  const base = { status: 'ready', cliPath: '/bin/copilot', foundBy: 'PATH', since: 0 };
  assert.equal(describeRuntimeState({ ...base, version: '1.0.117', auth: auth('github-cli') }).detail,
    'Running /bin/copilot (PATH), CLI 1.0.117. Signed in as octo through the GitHub CLI.');
  assert.equal(describeRuntimeState({ ...base, version: '1.0.117', auth: auth('environment-token') }).detail,
    'Running /bin/copilot (PATH), CLI 1.0.117. Signed in as octo through a token from the environment. GH_TOKEN or GITHUB_TOKEN from the environment is used instead of copilot login.');
  assert.equal(describeRuntimeState({ ...base, version: '1.0.117', auth: null, authError: 'timeout' }).detail,
    'Running /bin/copilot (PATH), CLI 1.0.117. Sign-in could not be checked: timeout.');
  assert.equal(describeRuntimeState({ ...base, version: null, auth: auth('github-cli'), versionError: 'status.get failed' }).detail,
    'Running /bin/copilot (PATH). Signed in as octo through the GitHub CLI. The CLI version could not be read: status.get failed.',
    'a failed version check names the version, not the sign-in');
  assert.equal(describeRuntimeState({ ...base, version: null, auth: null, versionError: 'status.get failed', authError: 'timeout' }).detail,
    'Running /bin/copilot (PATH). The CLI version could not be read: status.get failed. Sign-in could not be checked: timeout.',
    'both failed checks are shown, each with its own error');
  assert.equal(describeRuntimeState({ ...base, version: null, auth: auth('copilot-login') }).detail,
    'Running /bin/copilot (PATH). Signed in as octo through copilot login.');
  assert.equal(describeRuntimeState(base).detail, 'Running /bin/copilot (PATH).', 'a state without the new fields keeps its text');
});

test('incompatible, CLI too old: version, required, update hint; unknown version', () => {
  const s = { status: 'incompatible', cliPath: '/c', foundBy: 'PATH', version: '1.0.100', required: '1.0.117', direction: 'cli-too-old', updateHint: 'Update it with: npm install -g @github/copilot', reason: 'x' };
  const t = describeRuntimeState(s);
  assert.equal(t.label, 'Update needed');
  assert.equal(t.detail, 'Copilot CLI 1.0.100 is too old: 1.0.117 or newer is needed. Update it with: npm install -g @github/copilot.');
  assert.equal(t.notRunning, "Copilot isn't running: the Copilot CLI 1.0.100 is too old (1.0.117 or newer is needed). Update it with: npm install -g @github/copilot. Then use Reconnect in Settings → Copilot Agents → Copilot CLI.");
  assert.match(describeRuntimeState({ ...s, version: null }).detail, /^Copilot CLI of unknown version is too old: 1\.0\.117 or newer is needed\./);
});

test('incompatible, plugin too old: says to update Copilot Agents', () => {
  const t = describeRuntimeState({ status: 'incompatible', cliPath: '/c', foundBy: 'PATH', version: '2.0.0', required: '1.0.117', direction: 'plugin-too-old', updateHint: '', reason: 'x' });
  assert.equal(t.detail, 'Copilot CLI 2.0.0 is newer than this version of Copilot Agents supports. Update Copilot Agents, or install Copilot CLI 1.0.117.');
  assert.equal(t.notRunning, "Copilot isn't running: this Copilot CLI is newer than Copilot Agents supports. Update Copilot Agents.");
});

test('signed-out: the copilot login hint and Check again; the CLI\'s message', () => {
  const t = describeRuntimeState({ status: 'signed-out', cliPath: '/c', foundBy: 'PATH', since: 0, version: '1.0.117' });
  assert.equal(t.label, 'Signed out');
  assert.equal(t.detail, 'The Copilot CLI is not signed in. Run copilot login in a terminal, then click Check again.');
  assert.equal(t.notRunning, "Copilot isn't signed in. Run copilot login in a terminal, then use Check again in Settings → Copilot Agents → Copilot CLI.");
  assert.equal(describeRuntimeState({ status: 'signed-out', cliPath: '/c', foundBy: 'PATH', since: 0, version: null, message: 'Not logged in' }).detail,
    'The Copilot CLI is not signed in: Not logged in. Run copilot login in a terminal, then click Check again.');
});
