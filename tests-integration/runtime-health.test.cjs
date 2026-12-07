// Opt-in integration test against the installed Copilot CLI (runtime-health-checks,
// design.md Test plan). Run with `npm run test:integration`; it skips when the
// CLI is missing. The real launcher and SDK adapter start the CLI; the test reads
// getStatus() and getAuthStatus() and checks them against the plugin's policy.
// It asserts nothing about the login or the account (ADR 0010).

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('../tests/helpers/load-source.cjs');
const { recordingLogger } = require('../tests/helpers/recording-log.cjs');
const { sdkCliVersion } = require('../build.js');

let sdkInstalled = true;
try {
  require.resolve('@microsoft/copilot-sdk');
} catch {
  sdkInstalled = false;
}

test('the real CLI reports a version at least the minimum, a supported protocol, and a sign-in state', { skip: sdkInstalled ? false : '@microsoft/copilot-sdk is not installed (run npm install)', timeout: 3 * 60_000 }, async (t) => {
  const { NodeCliLauncher } = loadSource('adapters/node/cli-launch.ts');
  const { SdkCopilotRuntime } = loadSource('adapters/sdk/copilot-runtime.ts');
  const { compareVersions } = loadSource('core/runtime/versions.ts');
  const minimum = sdkCliVersion();

  const { logger } = recordingLogger('debug');
  const log = logger.forSource('runtime-connection');
  const settings = { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' };
  if (process.env.COPILOT_CLI_PATH) Object.assign(settings, { cliPathOverride: true, cliPath: process.env.COPILOT_CLI_PATH });
  const plan = await new NodeCliLauncher({ pluginId: require('../manifest.json').id, runtimeSettings: () => settings, logLevel: () => 'info', log }).prepare();
  if (plan.kind === 'missing') {
    t.skip('Copilot CLI not found (install it or set COPILOT_CLI_PATH)');
    return;
  }
  assert.equal(plan.kind, 'launch', JSON.stringify(plan));

  const runtime = new SdkCopilotRuntime(log);
  t.after(() => runtime.stop().catch(() => runtime.forceStop()));
  await runtime.start(plan.launch);

  const status = await runtime.getStatus();
  t.diagnostic(`CLI ${status.version}, protocol ${status.protocolVersion}; minimum ${minimum}`);
  assert.notEqual(compareVersions(status.version, minimum), null, 'the version can be compared');
  assert.ok(compareVersions(status.version, minimum) >= 0, `${status.version} is at least ${minimum}`);
  assert.equal(typeof status.protocolVersion, 'number');

  const auth = await runtime.getAuthStatus();
  assert.equal(typeof auth.signedIn, 'boolean');
  t.diagnostic(`signed in: ${auth.signedIn}, kind: ${auth.kind}`);
  if (auth.signedIn) assert.ok(auth.kind === null || typeof auth.kind === 'string', 'a kind or null');
});
