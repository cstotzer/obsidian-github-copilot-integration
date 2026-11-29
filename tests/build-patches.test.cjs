// The build.js source patches against the pinned SDK (runtime-connection
// "Windows command shims can be used as the CLI"): each patch matches its file,
// and the .cmd/.bat patch routes the shim through cmd.exe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SOURCE_PATCHES } = require('../build.js');

const ROOT = path.join(__dirname, '..');
const sdkClient = fs.readFileSync(path.join(ROOT, 'node_modules/@microsoft/copilot-sdk/dist/client.js'), 'utf8');

const shimPatch = SOURCE_PATCHES.find((p) => p.name === 'sdk: spawn Windows .cmd/.bat shims via cmd.exe');

function matches(contents, find) {
  return typeof find === 'string' ? contents.split(find).length - 1 : (contents.match(find) || []).length;
}

test('every SDK client patch matches the pinned SDK exactly once', () => {
  for (const patch of SOURCE_PATCHES.filter((p) => p.file.test('node_modules/@microsoft/copilot-sdk/dist/client.js'))) {
    assert.equal(matches(sdkClient, patch.find), 1, patch.name);
  }
});

test('the shim patch starts .cmd and .bat files through cmd.exe and leaves other paths alone', () => {
  assert.ok(shimPatch, 'the shim patch exists');
  const patched = sdkClient.split(shimPatch.find).join(shimPatch.replace);
  assert.match(patched, /_isWinCmd = process\.platform === "win32" && \/\[\.\]\(cmd\|bat\)\$\/i\.test\(this\.resolvedCliPath\)/);
  assert.match(patched, /_spawnCmd = _isWinCmd \? \(process\.env\.ComSpec \|\| "cmd\.exe"\) : this\.resolvedCliPath/);
  assert.match(patched, /_spawnArgs = _isWinCmd \? \["\/c", this\.resolvedCliPath, \.\.\.args\] : args/);
  assert.equal(matches(patched, 'this.cliProcess = spawn(_spawnCmd, _spawnArgs, {'), 1);
});
