// CLI version policy in core (runtime-connection "The CLI version is checked
// after each start", "The update-needed message says what to update";
// design.md of runtime-health-checks, Decisions 5 and 6).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { compareVersions, installKind, updateHint, UPDATE_COMMANDS, INSTALL_DOCS_URL } = loadSource('core/runtime/versions.ts');

test('compareVersions: numeric per part', () => {
  assert.equal(compareVersions('1.0.117', '1.0.117'), 0);
  assert.equal(compareVersions('1.0.116', '1.0.117'), -1);
  assert.equal(compareVersions('1.1.0', '1.0.117'), 1);
  assert.equal(compareVersions('1.0.117', '1.0.9'), 1, 'not a string comparison');
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
});

test('compareVersions: a pre-release sorts below its release, as npm publishes them', () => {
  assert.equal(compareVersions('1.0.117-5', '1.0.117'), -1);
  assert.equal(compareVersions('1.0.117', '1.0.118-0'), -1);
  assert.equal(compareVersions('1.0.118-0', '1.0.118-2'), -1);
  assert.equal(compareVersions('1.0.117-1', '1.0.117-beta'), -1, 'numeric identifiers sort below text ones');
  assert.equal(compareVersions('1.0.117-beta.2', '1.0.117-beta.10'), -1);
  assert.equal(compareVersions('1.0.117-beta', '1.0.117-beta.1'), -1, 'fewer identifiers sort first');
});

test('compareVersions: unparsable input gives null', () => {
  assert.equal(compareVersions('unknown', '1.0.117'), null);
  assert.equal(compareVersions('1.0', '1.0.117'), null);
  assert.equal(compareVersions('1.0.117', ''), null);
});

test('installKind: npm, Homebrew, WinGet (both layouts), a Windows npm shim, and other', () => {
  assert.equal(installKind('/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot', 'darwin'), 'npm');
  assert.equal(installKind('/opt/homebrew/Cellar/copilot-cli/1.0.117/bin/copilot', 'darwin'), 'homebrew');
  assert.equal(installKind('/opt/homebrew/Caskroom/copilot-cli/1.0.117/copilot', 'darwin'), 'homebrew');
  assert.equal(installKind('C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Packages\\GitHub.Copilot_x\\copilot.exe', 'win32'), 'winget');
  assert.equal(installKind('C:\\Users\\me\\AppData\\Local\\GitHubCopilotCLI\\copilot.exe', 'win32'), 'winget');
  assert.equal(installKind('C:\\npm\\prefix\\node_modules\\@github\\copilot\\node_modules\\@github\\copilot-win32-x64\\copilot.exe', 'win32'), 'npm');
  assert.equal(installKind('C:\\Users\\me\\AppData\\Roaming\\npm\\copilot.cmd', 'win32'), 'npm');
  assert.equal(installKind('/usr/local/bin/copilot', 'linux'), 'other');
});

test('updateHint per install kind', () => {
  assert.equal(updateHint('npm'), `Update it with: ${UPDATE_COMMANDS.npm}`);
  assert.equal(UPDATE_COMMANDS.npm, 'npm install -g @github/copilot');
  assert.equal(UPDATE_COMMANDS.homebrew, 'brew upgrade copilot-cli');
  assert.equal(UPDATE_COMMANDS.winget, 'winget upgrade GitHub.Copilot');
  assert.equal(updateHint('other'), `Update it as described in ${INSTALL_DOCS_URL}`);
});
