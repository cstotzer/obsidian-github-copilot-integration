// Opt-in integration test against the installed Copilot CLI (runtime-manager,
// task 7.8). Run with `npm run test:integration`; it skips when the CLI is
// missing and needs no sign-in (it loads no model catalog).
//
// It runs the real RuntimeManager, NodeCliLauncher and SDK adapter with the
// per-OS transport (TCP on Windows, stdio elsewhere) and checks, against the
// operating system's process list:
//   - two reconnect() calls without awaiting leave exactly one CLI process,
//     and the one before it has ended;
//   - shutdown() (the unload path) ends the CLI within 5 s.
//
// Counting: on macOS and Linux, the direct children of this test process (the
// CLI the SDK spawned) and all their descendants (an npm loader runs the
// native CLI as its child). On Windows, `tasklist`: the PIDs the adapter logged,
// and copilot.exe processes compared with the count before the test (a cmd.exe
// shim starts copilot.exe as a grandchild that the logged PID does not cover).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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
    const found = execFileSync(isWindows ? 'where' : 'which', ['copilot'], { encoding: 'utf8' })
      .trim().split(/\r?\n/)[0];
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

// ── Process lists ─────────────────────────────────────────────────────────────

/** macOS/Linux: { pid → { ppid, comm } } of every process. */
function unixProcesses() {
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' });
  const table = new Map();
  for (const line of out.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    if (match) table.set(Number(match[1]), { ppid: Number(match[2]), comm: match[3] });
  }
  return table;
}

function descendants(table, root) {
  const found = [];
  const queue = [root];
  while (queue.length > 0) {
    const parent = queue.shift();
    for (const [pid, info] of table) {
      if (info.ppid === parent) {
        found.push(pid);
        queue.push(pid);
      }
    }
  }
  return found;
}

/** Windows: the image names of the running processes by PID (tasklist). */
function windowsProcesses() {
  const out = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  const table = new Map();
  for (const line of out.split(/\r?\n/)) {
    const cells = line.match(/"([^"]*)"/g);
    if (cells && cells.length >= 2) table.set(Number(cells[1].replace(/"/g, '')), { image: cells[0].replace(/"/g, '') });
  }
  return table;
}

/**
 * What runs now: `cli` = the CLI processes the SDK spawned (direct children of
 * this process on Unix; the tracked PIDs still alive on Windows), `all` =
 * those and their descendants (Unix), `copilotExe` = copilot.exe count (Windows).
 */
function snapshot(trackedPids) {
  if (isWindows) {
    const table = windowsProcesses();
    return {
      cli: trackedPids.filter((pid) => table.has(pid)),
      copilotExe: [...table.values()].filter((p) => p.image.toLowerCase() === 'copilot.exe').length,
    };
  }
  const table = unixProcesses();
  const children = [...table].filter(([, info]) => info.ppid === process.pid && !/\bps$/.test(info.comm)).map(([pid]) => pid);
  return { cli: children, all: children.flatMap((pid) => [pid, ...descendants(table, pid)]) };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(check, timeoutMs, stepMs = 100) {
  const began = Date.now();
  for (;;) {
    const value = check();
    if (value) return Date.now() - began;
    if (Date.now() - began >= timeoutMs) return null;
    await wait(stepMs);
  }
}

// ── The test ──────────────────────────────────────────────────────────────────

test('two Reconnects leave one CLI process, and shutdown ends it within 5 s', { skip: skipReason || false, timeout: 3 * 60_000 }, async (t) => {
  const { RuntimeManager } = loadSource('core/runtime/manager.ts');
  const { NodeCliLauncher } = loadSource('adapters/node/cli-launch.ts');
  const { SdkCopilotRuntimeFactory } = loadSource('adapters/sdk/copilot-runtime.ts');

  const { logger, entries } = recordingLogger('debug');
  const log = logger.forSource('runtime-connection');
  const store = storeWith({ cliPathOverride: true, cliPath });
  const manager = new RuntimeManager({
    launcher: new NodeCliLauncher({ pluginId: require('../manifest.json').id, runtimeSettings: () => store.get('runtime'), logLevel: () => 'info', log }),
    factory: new SdkCopilotRuntimeFactory(log),
    store,
    log,
  });
  let shutDown = false;
  t.after(async () => { if (!shutDown) await manager.shutdown(); });

  const lines = () => entries.filter((e) => e.source === 'runtime-connection').map((e) => `${e.level.toUpperCase()} ${e.text}`);
  const startedPids = () => entries
    .map((e) => e.text.match(/^Copilot CLI started \(pid (\d+),/))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  const lastLive = () => entries.filter((e) => e.text.startsWith('Live Copilot CLI processes:')).at(-1)?.text;

  const baseline = snapshot([]);
  t.diagnostic(`before: ${JSON.stringify(baseline)}`);

  const state = await manager.start();
  assert.equal(state.status, 'ready', `the CLI started: ${JSON.stringify(state)}`);
  const [firstPid] = startedPids();
  assert.ok(firstPid, 'the start logged a pid');
  const afterStart = snapshot(startedPids());
  t.diagnostic(`after start: ${JSON.stringify(afterStart)}`);
  assert.deepEqual(afterStart.cli, [firstPid], 'one CLI process, the logged pid');

  // Two Reconnects without awaiting: the second joins the first.
  const reconnects = [manager.reconnect('test 1'), manager.reconnect('test 2')];
  const results = await Promise.all(reconnects);
  assert.deepEqual(results.map((r) => r.status), ['ready', 'ready']);
  const pids = startedPids();
  assert.equal(pids.length, 2, `one new CLI for both Reconnects: ${pids.join(', ')}`);
  const newPid = pids[1];
  assert.notEqual(newPid, firstPid);
  assert.ok(entries.some((e) => e.text.startsWith(`Copilot CLI pid ${firstPid} exited`)), 'the old CLI exited before the new one is ready');
  assert.equal(lastLive(), `Live Copilot CLI processes: 1 (pids ${newPid})`);

  const settledMs = await waitUntil(() => {
    const now = snapshot(pids);
    return now.cli.length === 1 && now.cli[0] === newPid;
  }, 5000);
  const afterReconnect = snapshot(pids);
  t.diagnostic(`after two Reconnects (settled in ${settledMs} ms): ${JSON.stringify(afterReconnect)}`);
  assert.deepEqual(afterReconnect.cli, [newPid], 'exactly one CLI process after two Reconnects');
  if (isWindows) {
    assert.ok(afterReconnect.copilotExe <= baseline.copilotExe + 1, `copilot.exe: ${baseline.copilotExe} before, ${afterReconnect.copilotExe} now`);
  }

  // Unload: shutdown() ends the CLI within 5 s.
  const began = Date.now();
  const result = await manager.shutdown();
  shutDown = true;
  const shutdownMs = Date.now() - began;
  assert.equal(result, 'stopped');
  const goneMs = await waitUntil(() => {
    const now = snapshot(pids);
    return now.cli.length === 0 && (isWindows ? now.copilotExe <= baseline.copilotExe : now.all.length === 0);
  }, Math.max(0, 5000 - shutdownMs));
  const afterShutdown = snapshot(pids);
  t.diagnostic(`shutdown() resolved after ${shutdownMs} ms; processes gone ${goneMs === null ? 'NOT within 5 s' : `${shutdownMs + goneMs} ms after the call`}: ${JSON.stringify(afterShutdown)}`);
  assert.notEqual(goneMs, null, 'the CLI ended within 5 s of shutdown()');
  assert.ok(entries.some((e) => e.text.startsWith(`Copilot CLI pid ${newPid} exited`)));
  assert.equal(lastLive(), 'Live Copilot CLI processes: 0');

  t.diagnostic('runtime-connection log:');
  for (const line of lines()) t.diagnostic(`  ${line}`);
});
