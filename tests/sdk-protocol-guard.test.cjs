// Guard for the SDK's protocol-mismatch texts (design.md of
// runtime-health-checks, Decision 4). classifyStartError reads the SDK's error
// messages; this runs the SDK's own verifyProtocolVersion() and fails when an
// SDK update changes the text, as tests/build-patches.test.cjs does for patches.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./helpers/load-source.cjs');

const sdk = require('@microsoft/copilot-sdk');
const { classifyStartError } = loadSource('adapters/sdk/copilot-runtime.ts', { '../../sessionPolicy': {} });
const ROOT = path.join(__dirname, '..');

/** A real client whose connection reports `protocolVersion` to the SDK's own check. */
async function mismatchFor(protocolVersion) {
  const client = new sdk.CopilotClient({
    mode: 'coding-agent',
    runtime: sdk.RuntimeConnection.forSpawnedStdio({ path: '/nonexistent/copilot', env: {}, workingDirectory: ROOT }),
  });
  client.connection = {};
  client._internalRpc = { connect: async () => (protocolVersion === undefined ? {} : { protocolVersion }) };
  try {
    await client.verifyProtocolVersion();
    return null;
  } catch (error) {
    return error;
  }
}

test('the SDK\'s own check: protocol 3 → cli-too-old, 99 → plugin-too-old, none → cli-too-old', async () => {
  assert.deepEqual(classifyStartError(await mismatchFor(3)), { kind: 'protocol-mismatch', direction: 'cli-too-old', serverProtocol: 3 });
  assert.deepEqual(classifyStartError(await mismatchFor(99)), { kind: 'protocol-mismatch', direction: 'plugin-too-old', serverProtocol: 99 });
  assert.deepEqual(classifyStartError(await mismatchFor(undefined)), { kind: 'protocol-mismatch', direction: 'cli-too-old', serverProtocol: null });
  assert.equal(await mismatchFor(4), null, 'protocol 4 passes the SDK check');
});

test('both SDK builds contain both mismatch texts', () => {
  for (const file of ['dist/client.js', 'dist/cjs/client.js']) {
    const text = fs.readFileSync(path.join(ROOT, 'node_modules/@microsoft/copilot-sdk', file), 'utf8');
    assert.match(text, /SDK protocol version mismatch: SDK supports versions \$\{[^}]+\}-\$\{[^}]+\}, but server reports version \$\{[^}]+\}/, `${file}: "reports version"`);
    assert.match(text, /SDK protocol version mismatch: SDK supports versions \$\{[^}]+\}-\$\{[^}]+\}, but server does not report a protocol version/, `${file}: "does not report"`);
  }
});
