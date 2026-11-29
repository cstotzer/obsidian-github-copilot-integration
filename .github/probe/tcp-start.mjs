// One TCP transport probe: start the CLI the way the plugin does on Windows,
// ask for the auth status (expected: not signed in), stop it.
// Bundled by tcp-matrix.mjs with esbuild (like the plugin), then run as
//   node tcp-start.cjs <cliPath> <plugin-current|full>
// Prints one line "PROBE_RESULT <json>" at the end.
import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [cliPath, envName] = process.argv.slice(2);

// Copy of getCopilotCliEnvironment() in src/main.ts (Windows branch), as of
// release/1.5 (d86a725). Keep in step with src/main.ts if this probe is rerun later.
function pluginCurrentEnvironment() {
  const npmGlobal = process.env.APPDATA ? `${process.env.APPDATA}\\npm` : '';
  const parentPath = process.env.PATH || process.env.Path || '';
  const systemPath = 'C:\\Windows\\System32;C:\\Windows;C:\\Windows\\System32\\WindowsPowerShell\\v1.0';
  const pathParts = [npmGlobal, parentPath, systemPath].filter(Boolean);
  return {
    Path: pathParts.join(';'),
    SystemRoot: 'C:\\Windows',
    ComSpec: 'C:\\Windows\\System32\\cmd.exe',
    ...(process.env.APPDATA ? { APPDATA: process.env.APPDATA } : {}),
    ...(process.env.LOCALAPPDATA ? { LOCALAPPDATA: process.env.LOCALAPPDATA } : {}),
  };
}

const env = envName === 'full' ? { ...process.env } : pluginCurrentEnvironment();
const workingDirectory = mkdtempSync(join(tmpdir(), 'copilot-probe-'));
const result = { cliPath, envName, envKeys: Object.keys(env).sort(), workingDirectory, startMs: null, authStatus: null, error: null, stderr: null, stopError: null };

const client = new CopilotClient({
  mode: 'coding-agent',
  runtime: RuntimeConnection.forSpawnedTcp({ path: cliPath, env, workingDirectory }),
});

// No top-level await: the bundle is CommonJS, like the plugin's.
async function main() {
  const t0 = Date.now();
  try {
    await client.start();
    result.startMs = Date.now() - t0;
    result.authStatus = await client.getAuthStatus();
  } catch (err) {
    result.startMs ??= null;
    result.failedAfterMs = Date.now() - t0;
    result.error = err instanceof Error ? err.message : String(err);
  }
  // The SDK keeps the CLI's stderr in a private field; read it for the report.
  result.stderr = client.stderrBuffer ?? null;
  try {
    await client.stop();
  } catch (err) {
    result.stopError = err instanceof Error ? err.message : String(err);
  }
  process.stdout.write(`PROBE_RESULT ${JSON.stringify(result)}\n`);
  process.exit(0);
}

main();
