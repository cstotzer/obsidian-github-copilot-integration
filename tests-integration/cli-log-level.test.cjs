// Opt-in integration test against the installed Copilot CLI (diagnostics-logging).
// Run with `npm run test:integration`. Checks that the CLI accepts every level the
// plugin maps to (runtime-connection "The CLI starts with the plugin's log level"):
// each start passes `--log-level <level>` and must still connect and list models.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');

function findCli() {
  if (process.env.COPILOT_CLI_PATH) {
    return fs.existsSync(process.env.COPILOT_CLI_PATH) ? process.env.COPILOT_CLI_PATH : null;
  }
  for (const candidate of ['/opt/homebrew/bin/copilot', '/usr/local/bin/copilot']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['copilot'], { encoding: 'utf8' })
      .trim().split(/\r?\n/)[0];
    return found && fs.existsSync(found) ? found : null;
  } catch {
    return null;
  }
}

// Mirrors the plugin's restricted CLI environment on macOS/Linux (src/main.ts).
function cliEnvironment() {
  if (process.platform === 'win32') return { ...process.env };
  return { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' };
}

const { getWorkspaceDirectory } = loadSource('adapters/node/workspace-directory.ts');
const { LOG_LEVELS, cliLogLevel } = loadSource('core/diagnostics/levels.ts');

let sdk;
try {
  sdk = require('@microsoft/copilot-sdk');
} catch {
  sdk = null;
}
const cliPath = findCli();
const skipReason = !sdk
  ? '@microsoft/copilot-sdk is not installed (run npm install)'
  : !cliPath
    ? 'Copilot CLI not found (install it or set COPILOT_CLI_PATH)'
    : null;

test('the CLI starts and lists models with every mapped log level', { skip: skipReason || false, timeout: 5 * 60_000 }, async (t) => {
  const { CopilotClient, RuntimeConnection } = sdk;
  const workspaceDirectory = getWorkspaceDirectory({ pluginId: require('../manifest.json').id, platform: process.platform, env: process.env, homedir: os.homedir() });
  fs.mkdirSync(workspaceDirectory, { recursive: true });

  for (const level of LOG_LEVELS.map(cliLogLevel)) {
    await t.test(`--log-level ${level}`, async (st) => {
      const processOptions = { path: cliPath, env: cliEnvironment(), workingDirectory: workspaceDirectory };
      const client = new CopilotClient({
        mode: 'coding-agent',
        runtime: process.platform === 'win32'
          ? RuntimeConnection.forSpawnedTcp(processOptions)
          : RuntimeConnection.forSpawnedStdio(processOptions),
        observability: { logLevel: level },
      });
      st.after(() => client.stop().catch(() => {}));
      await client.start();
      const auth = await client.getAuthStatus();
      if (!auth.isAuthenticated) {
        st.skip('Copilot CLI is not signed in (run copilot login)');
        return;
      }
      const models = await client.listModels();
      assert.ok(models.length > 0, `models listed with --log-level ${level}`);
    });
  }
});
