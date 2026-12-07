// Opt-in integration test against the installed Copilot CLI
// (cli-environment-and-discovery, design.md Test plan). Run with
// `npm run test:integration`; it skips when the CLI is missing or signed out.
//
// The real NodeCliLauncher resolves the environment (login shell on macOS and
// Linux, the registry Path on Windows), runs the real discovery, and the CLI
// is started through SdkCopilotRuntime with the per-OS transport. It checks:
// the CLI connects; listModels() returns at least one model; HOME (USERPROFILE
// on Windows) and PATH are set; no denylisted key is present. It sends no
// model request and asserts nothing about the user's MCP servers, models by
// name or other configuration (ADR 0010).

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('../tests/helpers/load-source.cjs');
const { recordingLogger } = require('../tests/helpers/recording-log.cjs');

let sdkInstalled = true;
try {
  require.resolve('@microsoft/copilot-sdk');
} catch {
  sdkInstalled = false;
}

test('the CLI starts with the resolved environment, connects and lists models', { skip: sdkInstalled ? false : '@microsoft/copilot-sdk is not installed (run npm install)', timeout: 3 * 60_000 }, async (t) => {
  const { NodeCliLauncher } = loadSource('adapters/node/cli-launch.ts');
  const { SdkCopilotRuntime } = loadSource('adapters/sdk/copilot-runtime.ts');
  const { isDenied, envGet } = loadSource('core/runtime/environment.ts');

  const { logger, entries } = recordingLogger('debug');
  const log = logger.forSource('runtime-connection');
  const settings = { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' };
  if (process.env.COPILOT_CLI_PATH) Object.assign(settings, { cliPathOverride: true, cliPath: process.env.COPILOT_CLI_PATH });
  const launcher = new NodeCliLauncher({ pluginId: require('../manifest.json').id, runtimeSettings: () => settings, logLevel: () => 'info', log });

  const plan = await launcher.prepare();
  t.diagnostic(`environment: ${JSON.stringify(plan.environment)}`);
  if (plan.kind === 'missing') {
    t.skip('Copilot CLI not found (install it or set COPILOT_CLI_PATH)');
    return;
  }
  assert.equal(plan.kind, 'launch', `the launch is usable: ${JSON.stringify(plan)}`);
  t.diagnostic(`CLI: ${plan.launch.cliPath} (${plan.foundBy})`);

  const { env } = plan.launch;
  const platform = process.platform;
  assert.ok(envGet(env, platform === 'win32' ? 'USERPROFILE' : 'HOME', platform), 'HOME or USERPROFILE is set');
  assert.ok(envGet(env, 'PATH', platform), 'PATH is set');
  const denied = Object.keys(env).filter((key) => isDenied(key, platform));
  assert.deepEqual(denied, [], 'no denylisted key reaches the CLI');
  assert.equal(process.env.COPILOT_AGENTS_RESOLVING_ENVIRONMENT, undefined, 'the process environment is unchanged');

  const runtime = new SdkCopilotRuntime(log);
  t.after(() => runtime.stop().catch(() => runtime.forceStop()));
  await runtime.start(plan.launch);
  // The SDK client is private to the adapter; the test reads it only to skip when signed out.
  const auth = await runtime['client'].getAuthStatus();
  if (!auth.isAuthenticated) {
    t.skip('Copilot CLI is not signed in (run copilot login)');
    return;
  }
  const models = await runtime.listModels();
  assert.ok(models.length > 0, 'at least one model');
  t.diagnostic(`models: ${models.length}`);
  for (const e of entries.filter((x) => /^CLI environment: |^Found Copilot CLI/.test(x.text))) t.diagnostic(`${e.level} ${e.text}`);
});
