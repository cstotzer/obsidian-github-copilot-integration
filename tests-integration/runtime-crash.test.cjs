// Opt-in integration test against the installed Copilot CLI (runtime-crash-recovery,
// task 4.7). Run with `npm run test:integration`; it skips when the CLI is
// missing and needs no sign-in assertion (ADR 0010: nothing about the user's
// configuration is asserted).
//
// It runs the real RuntimeManager, NodeCliLauncher (with a PID file in a temp
// folder and the real process table) and SDK adapter, kills the CLI from
// outside with SIGKILL, and waits for:
//   1. `crashed` with the signal;
//   2. a restart after about 2 s;
//   3. `ready` with a new pid, recorded in the PID file in place of the old one.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');
const { recordingLogger } = require('../tests/helpers/recording-log.cjs');
const { storeWith } = require('../tests/helpers/settings-store.cjs');

const isWindows = process.platform === 'win32';

function findCli() {
  if (process.env.COPILOT_CLI_PATH) {
    return fs.existsSync(process.env.COPILOT_CLI_PATH) ? process.env.COPILOT_CLI_PATH : null;
  }
  for (const candidate of ['/opt/homebrew/bin/copilot', '/usr/local/bin/copilot']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const found = execFileSync(isWindows ? 'where' : 'which', ['copilot'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
    return found && fs.existsSync(found) ? found : null;
  } catch {
    return null;
  }
}

let sdkInstalled = true;
try {
  require.resolve('@microsoft/copilot-sdk');
} catch {
  sdkInstalled = false;
}
const cliPath = findCli();
const skipReason = !sdkInstalled
  ? '@microsoft/copilot-sdk is not installed (run npm install)'
  : !cliPath
    ? 'Copilot CLI not found (install it or set COPILOT_CLI_PATH)'
    : null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves with the first state that `check` accepts, or rejects after `timeoutMs`. */
function stateWhere(manager, check, timeoutMs) {
  if (check(manager.state)) return Promise.resolve(manager.state);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { off(); reject(new Error(`timed out in state ${manager.state.status}`)); }, timeoutMs);
    const off = manager.subscribe(({ current }) => {
      if (!check(current)) return;
      clearTimeout(timer);
      off();
      resolve(current);
    });
  });
}

test('a CLI killed from outside is detected, restarted after about 2 s, and recorded anew', { skip: skipReason || false, timeout: 2 * 60_000 }, async (t) => {
  const { RuntimeManager } = loadSource('core/runtime/manager.ts');
  const { NodeCliLauncher } = loadSource('adapters/node/cli-launch.ts');
  const { SdkCopilotRuntimeFactory } = loadSource('adapters/sdk/copilot-runtime.ts');
  const { JsonPidFile } = loadSource('adapters/node/pid-file.ts');
  const { NodeProcessTable } = loadSource('adapters/node/process-table.ts');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-crash-'));
  const pidPath = path.join(dir, 'vault-test.cli-pids.json');
  const { logger, entries } = recordingLogger('debug');
  const log = logger.forSource('runtime-connection');
  const pidFile = new JsonPidFile(pidPath, log);
  const store = storeWith({ cliPathOverride: true, cliPath });
  const lost = [];
  const manager = new RuntimeManager({
    launcher: new NodeCliLauncher({
      pluginId: require('../manifest.json').id,
      runtimeSettings: () => store.get('runtime'), logLevel: () => 'info', log,
      pidFile, processTable: new NodeProcessTable({ platform: process.platform, log }),
    }),
    factory: new SdkCopilotRuntimeFactory(log, process.platform, { pidFile, vaultId: 'test' }),
    store,
    log,
    onRuntimeLost: (reason) => lost.push(reason),
  });
  t.after(async () => {
    await manager.shutdown();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const startedPids = () => entries.map((e) => e.text.match(/^Copilot CLI started \(pid (\d+),/)).filter(Boolean).map((m) => Number(m[1]));
  const recorded = async () => ((await pidFile.read()) ?? []).map((r) => r.pid);

  const first = await manager.start();
  assert.equal(first.status === 'ready' || first.status === 'signed-out', true, `the CLI started: ${JSON.stringify(first)}`);
  const [firstPid] = startedPids();
  assert.ok(firstPid, 'the start logged a pid');
  await wait(100);
  assert.deepEqual(await recorded(), [firstPid], 'the spawned CLI is in the PID file');

  const killedAt = Date.now();
  process.kill(firstPid, 'SIGKILL');
  const crashed = await stateWhere(manager, (s) => s.status === 'crashed', 10_000);
  t.diagnostic(`crashed ${Date.now() - killedAt} ms after the kill: ${JSON.stringify({ ...crashed, lastStderr: crashed.lastStderr.length })}`);
  assert.equal(crashed.pid, firstPid);
  assert.ok(crashed.signal === 'SIGKILL' || crashed.code !== null, 'the exit is known');
  assert.deepEqual([crashed.restarts, crashed.restartDelayMs], [1, 2000]);
  assert.deepEqual(lost, ['Copilot stopped unexpectedly']);
  assert.ok(entries.some((e) => e.level === 'error' && e.text.startsWith(`Copilot CLI pid ${firstPid} stopped unexpectedly`)));

  const again = await stateWhere(manager, (s) => s.status === 'ready' || s.status === 'signed-out', 60_000);
  const restartedAfter = Date.now() - killedAt;
  t.diagnostic(`back in ${again.status} ${restartedAfter} ms after the kill`);
  assert.ok(restartedAfter >= 2000, 'the restart waited 2 s');
  const pids = startedPids();
  assert.equal(pids.length, 2);
  assert.notEqual(pids[1], firstPid, 'a new CLI process');
  await wait(100);
  assert.deepEqual(await recorded(), [pids[1]], 'the PID file holds the new CLI only');
});
