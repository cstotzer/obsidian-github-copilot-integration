// The CopilotRuntime port on the SDK (src/adapters/sdk/copilot-runtime.ts):
// the per-OS transport, an explicit path and environment, coding-agent mode,
// the ADR 0009 session policy, the model mapping and the log lines.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const clients = [];
class CopilotClient {
  constructor(options) {
    this.options = options;
    this.calls = [];
    this.startError = null;
    clients.push(this);
  }
  async start() {
    this.calls.push('start');
    // Like the SDK: the spawned child is kept in the private field cliProcess.
    if (CopilotClient.nextChild) { this.cliProcess = CopilotClient.nextChild; CopilotClient.nextChild = null; }
    // A start that hangs after the spawn (the CLI never answers the protocol check).
    if (CopilotClient.holdStart) await CopilotClient.holdStart;
    if (CopilotClient.startError) throw CopilotClient.startError;
  }
  async stop() {
    this.calls.push('stop');
    // Like the SDK, stop() ends the child unless a test holds the exit back.
    const child = this.cliProcess;
    if (child && !child.holdExit) child.exitWith(0, null);
  }
  async forceStop() {
    this.calls.push('forceStop');
    const child = this.cliProcess;
    if (child && !child.holdExit) child.exitWith(null, 'SIGKILL');
  }
  async createSession(config) { this.calls.push('createSession'); return { config }; }
  async resumeSession(id, config) { this.calls.push('resumeSession'); return { id, config }; }
  async listModels() {
    return [
      { id: 'auto', name: 'Auto' },
      { id: 'gpt', name: 'GPT', policy: { state: 'enabled' } },
      { id: 'off', name: 'Off', policy: { state: 'disabled' } },
    ];
  }
}
CopilotClient.startError = null;
CopilotClient.nextChild = null;
CopilotClient.holdStart = null;

const { EventEmitter } = require('node:events');
/** A spawned child as Node's ChildProcess shows it: pid, spawnfile, exitCode, signalCode and the exit event. */
function fakeChild(pid, spawnfile = '/bin/copilot') {
  const child = new EventEmitter();
  Object.assign(child, { pid, spawnfile, exitCode: null, signalCode: null, holdExit: false, stderr: new EventEmitter() });
  child.exitWith = (code, signal) => {
    child.exitCode = code;
    child.signalCode = signal;
    child.emit('exit', code, signal);
  };
  return child;
}

const mocks = {
  '@microsoft/copilot-sdk': {
    CopilotClient,
    RuntimeConnection: {
      forSpawnedStdio: (options) => ({ kind: 'spawned-stdio', ...options }),
      forSpawnedTcp: (options) => ({ kind: 'spawned-tcp', ...options }),
    },
  },
};
const sessionPolicy = loadSource('sessionPolicy.ts', mocks);
mocks['../../sessionPolicy'] = sessionPolicy;
const { SdkCopilotRuntime, SdkCopilotRuntimeFactory } = loadSource('adapters/sdk/copilot-runtime.ts', mocks);

const launch = { cliPath: '/bin/copilot', env: { PATH: '/bin' }, workingDirectory: '/state/copilot-agents/workspace', logLevel: 'debug' };

function runtimeOn(platform) {
  const { logger, entries } = recordingLogger();
  return { runtime: new SdkCopilotRuntime(logger.forSource('runtime-connection'), platform), entries };
}

test('macOS and Linux: stdio, with the explicit path, environment, working directory and log level', async () => {
  for (const platform of ['darwin', 'linux']) {
    clients.length = 0;
    const { runtime } = runtimeOn(platform);
    await runtime.start(launch);
    const { options } = clients[0];
    assert.equal(options.mode, 'coding-agent');
    assert.deepEqual(options.observability, { logLevel: 'debug' });
    assert.deepEqual(options.runtime, { kind: 'spawned-stdio', path: '/bin/copilot', env: { PATH: '/bin' }, workingDirectory: '/state/copilot-agents/workspace' });
    assert.equal(runtime.status, 'ready');
  }
});

test('Windows: TCP', async () => {
  clients.length = 0;
  const { runtime } = runtimeOn('win32');
  await runtime.start(launch);
  assert.equal(clients[0].options.runtime.kind, 'spawned-tcp');
  assert.equal(clients[0].options.runtime.path, '/bin/copilot');
});

test('a failed start rejects with the error and the status is failed', async () => {
  clients.length = 0;
  CopilotClient.startError = new Error('spawn EACCES');
  try {
    const { runtime } = runtimeOn('darwin');
    await assert.rejects(runtime.start(launch), /spawn EACCES/);
    assert.equal(runtime.status, 'failed');
    await runtime.forceStop();
    assert.deepEqual(clients[0].calls, ['start', 'forceStop']);
  } finally {
    CopilotClient.startError = null;
  }
});

test('sessions deny tools, stream, and run in the plugin-owned working directory (create and resume)', async () => {
  clients.length = 0;
  const { runtime } = runtimeOn('darwin');
  await runtime.start(launch);
  const created = await runtime.createSession({ model: 'auto', systemMessage: 'sys' });
  const resumed = await runtime.resumeSession('s-1', { model: 'gpt', systemMessage: 'sys2' });
  // Sessions come behind the CopilotSession port (chat-transcript); the SDK session is `sdk`.
  assert.equal(typeof created.readTodos, 'function');
  for (const [config, model, content] of [[created.sdk.config, 'auto', 'sys'], [resumed.sdk.config, 'gpt', 'sys2']]) {
    assert.equal(config.model, model);
    assert.equal(config.permissions.onRequest, sessionPolicy.denyAllTools);
    assert.equal(config.workingDirectory, '/state/copilot-agents/workspace');
    assert.deepEqual(config.events, { streaming: true, includeSubAgentStreamingEvents: false });
    assert.deepEqual(config.systemMessage, { content });
  }
  assert.equal(resumed.sdk.id, 's-1');
});

// Baseline (tool-permissions task 1.2): before the change, chat and action
// sessions get the same deny-all handler, whose answer carries the feedback.
test('baseline: chat and action sessions both get the deny-all handler, which rejects with the feedback', async () => {
  clients.length = 0;
  const { runtime } = runtimeOn('darwin');
  await runtime.start(launch);
  const chat = await runtime.createSession({ model: 'auto', systemMessage: 'You are a helpful AI assistant integrated into Obsidian.' });
  const action = await runtime.createSession({ model: 'auto', systemMessage: 'Summarize the selection.' });
  for (const [label, session] of [['chat', chat], ['action', action]]) {
    const { onRequest } = session.sdk.config.permissions;
    for (const request of [{ kind: 'url', url: 'https://example.com' }, { kind: 'mcp', toolName: 'x' }, { kind: 'shell', fullCommandText: 'ls' }]) {
      const result = await onRequest(request, { sessionId: 's', requestId: 'r' });
      assert.deepEqual(result, { kind: 'reject', feedback: sessionPolicy.TOOL_DENIED_FEEDBACK }, `${label} ${request.kind}`);
    }
    assert.equal(session.sdk.config.tools, undefined, `${label}: no tool filter yet`);
    assert.equal(session.sdk.config.hooks, undefined, `${label}: no hooks yet`);
  }
});

test('models: policy-disabled ones are marked, the others are not', async () => {
  const { runtime } = runtimeOn('darwin');
  await runtime.start(launch);
  assert.deepEqual(await runtime.listModels(), [
    { id: 'auto', name: 'Auto', disabledByPolicy: false },
    { id: 'gpt', name: 'GPT', disabledByPolicy: false },
    { id: 'off', name: 'Off', disabledByPolicy: true },
  ]);
});

test('stop and forceStop reach the client; sessions before a start are refused', async () => {
  clients.length = 0;
  const { runtime } = runtimeOn('darwin');
  await assert.rejects(runtime.createSession({ model: 'auto', systemMessage: '' }), /not connected/);
  await runtime.start(launch);
  await runtime.stop();
  assert.equal(runtime.status, 'stopped');
  assert.deepEqual(clients[0].calls, ['start', 'stop']);
});

test('the factory creates a new runtime each time', () => {
  const { logger } = recordingLogger();
  const factory = new SdkCopilotRuntimeFactory(logger.forSource('runtime-connection'));
  assert.notEqual(factory.create(), factory.create());
});

test('log: transport and start progress at debug, the started client at info', async () => {
  const has = (entries, level, text) => entries.some((e) => e.level === level && e.source === 'runtime-connection' && e.text === text);
  const mac = runtimeOn('darwin');
  await mac.runtime.start(launch);
  assert.ok(has(mac.entries, 'debug', 'Unix/macOS detected - using stdio mode'));
  assert.ok(has(mac.entries, 'debug', 'Starting Copilot client...'));
  assert.ok(has(mac.entries, 'info', 'Copilot client started successfully'));
  const win = runtimeOn('win32');
  await win.runtime.start(launch);
  assert.ok(has(win.entries, 'debug', 'Windows detected - using TCP mode'));
});

// ── The CLI process lifecycle in the log (task 7.8) ───────────────────────────

function processRuntime({ platform = 'darwin', clock = { now: 1000 }, exitWaitMs, pidFile, vaultId } = {}) {
  const { logger, entries } = recordingLogger();
  const log = logger.forSource('runtime-connection');
  const options = { now: () => clock.now, ...(exitWaitMs !== undefined ? { exitWaitMs } : {}), ...(pidFile ? { pidFile } : {}), ...(vaultId ? { vaultId } : {}) };
  const runtimeFactory = new SdkCopilotRuntimeFactory(log, platform, options);
  const info = () => entries.filter((e) => e.level === 'info' && e.source === 'runtime-connection').map((e) => e.text);
  return { runtimeFactory, entries, info, clock, logger };
}

test('log: the spawned CLI at info with pid, transport and path, and the live count', async () => {
  const { runtimeFactory, info } = processRuntime();
  CopilotClient.nextChild = fakeChild(101);
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  assert.equal(runtime.processId, 101);
  assert.ok(info().includes('Copilot CLI started (pid 101, transport stdio, path /bin/copilot)'), info().join(' | '));
  assert.ok(info().includes('Live Copilot CLI processes: 1 (pids 101)'));
});

test('log: Windows uses TCP, and a cmd.exe shim says that copilot.exe is not covered by the pid', async () => {
  const { runtimeFactory, info } = processRuntime({ platform: 'win32' });
  CopilotClient.nextChild = fakeChild(202, 'C:\\Windows\\System32\\cmd.exe');
  const runtime = runtimeFactory.create();
  await runtime.start({ ...launch, cliPath: 'C:\\npm\\copilot.cmd' });
  const line = info().find((t) => t.startsWith('Copilot CLI started'));
  assert.equal(line, 'Copilot CLI started (pid 202, transport tcp, path C:\\npm\\copilot.cmd, via cmd.exe: the real copilot.exe is a child of this pid and is not covered by it)');
});

test('log: the exit event at info with code, signal and lifetime; the live count drops', async () => {
  const { runtimeFactory, info, clock } = processRuntime();
  CopilotClient.nextChild = fakeChild(101);
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  clock.now += 2500;
  await runtime.stop();
  assert.ok(info().includes('Copilot CLI pid 101 exited (code 0, signal null) after 2.5 s'), info().join(' | '));
  assert.equal(info().at(-1), 'Live Copilot CLI processes: 0');
});

test('the live count covers every runtime of one factory: two started, one exited → 1', async () => {
  const { runtimeFactory, info } = processRuntime();
  CopilotClient.nextChild = fakeChild(101);
  const first = runtimeFactory.create();
  await first.start(launch);
  CopilotClient.nextChild = fakeChild(102);
  const second = runtimeFactory.create();
  await second.start(launch);
  assert.ok(info().includes('Live Copilot CLI processes: 2 (pids 101, 102)'));
  await first.stop();
  assert.equal(info().at(-1), 'Live Copilot CLI processes: 1 (pids 102)');
});

test('stop resolves only after the child has exited', async () => {
  const { runtimeFactory } = processRuntime();
  const child = fakeChild(101);
  child.holdExit = true;
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  let stopped = false;
  const stopping = runtime.stop().then(() => { stopped = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stopped, false, 'client.stop() returned, but the exit event has not come');
  child.exitWith(null, 'SIGTERM');
  await stopping;
  assert.equal(stopped, true);
});

test('stop rejects naming the pid when the child does not exit in time', async () => {
  const { runtimeFactory } = processRuntime({ exitWaitMs: 10 });
  const child = fakeChild(101);
  child.holdExit = true;
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  await assert.rejects(runtime.stop(), /Copilot CLI pid 101 did not exit within/);
});

test('a child that exits during a failed start is logged as started and exited', async () => {
  const { runtimeFactory, info } = processRuntime();
  const child = fakeChild(303);
  child.exitWith(1, null);
  CopilotClient.nextChild = child;
  CopilotClient.startError = new Error('CLI server exited with code 1');
  try {
    const runtime = runtimeFactory.create();
    await assert.rejects(runtime.start(launch));
    assert.ok(info().includes('Copilot CLI started (pid 303, transport stdio, path /bin/copilot)'));
    assert.ok(info().some((t) => t.startsWith('Copilot CLI pid 303 exited (code 1, signal null)')));
    assert.equal(info().at(-1), 'Live Copilot CLI processes: 0');
  } finally {
    CopilotClient.startError = null;
  }
});

test('log: without the SDK field cliProcess the pid is unknown, said at warn', async () => {
  const { runtimeFactory, entries } = processRuntime();
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  assert.equal(runtime.processId, null);
  assert.ok(entries.some((e) => e.level === 'warn' && e.text.startsWith('Copilot CLI process id unknown')));
  await runtime.stop();
});

// ── runtime-health-checks: getStatus, getAuthStatus, the protocol mismatch, the minimum version ──

test('getStatus and getAuthStatus reach the client; authType is mapped to a kind', async () => {
  const { runtime } = runtimeOn('darwin');
  await runtime.start(launch);
  const client = clients.at(-1);
  client.getStatus = async () => ({ version: '1.0.117', protocolVersion: 4, hostDiagnostics: {} });
  assert.deepEqual(await runtime.getStatus(), { version: '1.0.117', protocolVersion: 4 });
  for (const [authType, kind] of [['env', 'environment-token'], ['token', 'environment-token'], ['user', 'copilot-login'], ['gh-cli', 'github-cli'], ['api-key', 'api-key'], [undefined, null]]) {
    client.getAuthStatus = async () => ({ isAuthenticated: true, authType, login: 'octo', host: 'https://github.com', statusMessage: 'octo (via gh)' });
    assert.deepEqual(await runtime.getAuthStatus(), { signedIn: true, kind, login: 'octo', host: 'https://github.com', message: 'octo (via gh)' }, String(authType));
  }
  client.getAuthStatus = async () => ({ isAuthenticated: false });
  assert.deepEqual(await runtime.getAuthStatus(), { signedIn: false, kind: null });
});

test('getStatus and getAuthStatus are refused before a start (the SDK would start a client itself)', async () => {
  const { runtime } = runtimeOn('darwin');
  await assert.rejects(runtime.getStatus(), /not connected/);
  await assert.rejects(runtime.getAuthStatus(), /not connected/);
});

const { classifyStartError } = loadSource('adapters/sdk/copilot-runtime.ts', mocks);
const { isCliProtocolMismatch } = loadSource('core/ports/copilot-runtime.ts');

test('classifyStartError: the SDK\'s two mismatch texts, both directions; anything else is other', () => {
  const tooOld = new Error('SDK protocol version mismatch: SDK supports versions 4-4, but server reports version 3. Please update your SDK or server to ensure compatibility.');
  const tooNew = new Error('SDK protocol version mismatch: SDK supports versions 4-4, but server reports version 9. Please update your SDK or server to ensure compatibility.');
  const none = new Error('SDK protocol version mismatch: SDK supports versions 4-4, but server does not report a protocol version. Please update your server to ensure compatibility.');
  assert.deepEqual(classifyStartError(tooOld), { kind: 'protocol-mismatch', direction: 'cli-too-old', serverProtocol: 3 });
  assert.deepEqual(classifyStartError(tooNew), { kind: 'protocol-mismatch', direction: 'plugin-too-old', serverProtocol: 9 });
  assert.deepEqual(classifyStartError(none), { kind: 'protocol-mismatch', direction: 'cli-too-old', serverProtocol: null });
  assert.deepEqual(classifyStartError(new Error('spawn EACCES')), { kind: 'other' });
  assert.deepEqual(classifyStartError('not an error'), { kind: 'other' });
});

test('a start that fails with a protocol mismatch rejects with CliProtocolMismatch; other errors pass unchanged', async () => {
  CopilotClient.startError = new Error('SDK protocol version mismatch: SDK supports versions 4-4, but server reports version 3. Please update your SDK or server to ensure compatibility.');
  try {
    const { runtime } = runtimeOn('darwin');
    await assert.rejects(runtime.start(launch), (error) => {
      assert.ok(isCliProtocolMismatch(error));
      assert.equal(error.direction, 'cli-too-old');
      assert.equal(error.serverProtocol, 3);
      return true;
    });
  } finally {
    CopilotClient.startError = null;
  }
});

test('the factory names the minimum CLI version from the build-time constant', () => {
  const { logger } = recordingLogger();
  globalThis.__COPILOT_SDK_CLI_VERSION__ = '1.0.117';
  try {
    const fresh = loadSource('adapters/sdk/copilot-runtime.ts', mocks);
    assert.equal(new fresh.SdkCopilotRuntimeFactory(logger.forSource('runtime-connection')).minCliVersion, '1.0.117');
  } finally {
    delete globalThis.__COPILOT_SDK_CLI_VERSION__;
  }
  const without = loadSource('adapters/sdk/copilot-runtime.ts', mocks);
  assert.equal(new without.SdkCopilotRuntimeFactory(logger.forSource('runtime-connection')).minCliVersion, null);
});

// ── runtime-health-checks: the pid of a start that hangs (verify warning 2) ──

test('processId: known while start() hangs, as soon as the SDK has spawned the child', async () => {
  const { runtimeFactory } = processRuntime();
  CopilotClient.nextChild = fakeChild(303);
  let release;
  CopilotClient.holdStart = new Promise((resolve) => { release = resolve; });
  const runtime = runtimeFactory.create();
  const starting = runtime.start(launch);
  await new Promise((resolve) => setImmediate(resolve));
  try {
    assert.equal(runtime.processId, 303, 'read from the SDK field cliProcess before start() returns');
  } finally {
    CopilotClient.holdStart = null;
    release();
    await starting;
  }
  assert.equal(runtime.processId, 303);
});

test('a start that hangs with the real adapter: the 30 s warn names the pid of the SDK child, and forceStop ends it', async () => {
  const { RuntimeManager } = loadSource('core/runtime/manager.ts');
  const { fakeTimers } = require('./helpers/fake-timers.cjs');
  const { storeWith } = require('./helpers/settings-store.cjs');
  const { fakeRuntimeWorld } = require('./helpers/fake-runtime.cjs');
  const { logger, entries } = recordingLogger();
  const log = logger.forSource('runtime-connection');
  const timers = fakeTimers();
  const manager = new RuntimeManager({
    launcher: fakeRuntimeWorld().launcher,
    factory: new SdkCopilotRuntimeFactory(log, 'darwin', { now: () => 0 }),
    store: storeWith({ cliPathOverride: false, cliPath: '' }),
    log,
    timers,
    now: () => 0,
  });
  const child = fakeChild(4343);
  CopilotClient.nextChild = child;
  let release;
  CopilotClient.holdStart = new Promise((resolve) => { release = resolve; });
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
  try {
    const starting = manager.start();
    await flush();
    timers.advance(30_000);
    const state = await starting;
    assert.deepEqual([state.status, state.reason], ['failed', 'Copilot did not start within 30 s']);
    const warns = entries.filter((e) => e.level === 'warn' && e.source === 'runtime-connection').map((e) => e.text);
    assert.ok(warns.includes('Copilot did not start within 30 s; ended the CLI (pid 4343)'), warns.join(' | '));
    assert.ok(clients.at(-1).calls.includes('forceStop'));
    assert.equal(child.signalCode, 'SIGKILL', 'the hung child was ended');
  } finally {
    CopilotClient.holdStart = null;
    release();
    await flush();
  }
});

// ── runtime-crash-recovery: onExit, CLI stderr, the PID record (task 3.1) ────

/** A PidFile that records its calls. */
function fakePidFile() {
  const calls = [];
  return {
    calls,
    async read() { return []; },
    async add(record) { calls.push(['add', record]); },
    async remove(pid) { calls.push(['remove', pid]); },
  };
}

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };

test('onExit: an exit after stop() or forceStop() does not fire', async () => {
  for (const how of ['stop', 'forceStop']) {
    const { runtimeFactory } = processRuntime();
    CopilotClient.nextChild = fakeChild(501);
    const runtime = runtimeFactory.create();
    const exits = [];
    runtime.onExit((exit) => exits.push(exit));
    await runtime.start(launch);
    await runtime[how]();
    await settle();
    assert.deepEqual(exits, [], how);
  }
});

test('onExit: an exit without stop fires once, with code, signal and the stderr ring', async () => {
  const { runtimeFactory } = processRuntime();
  const child = fakeChild(502);
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  const exits = [];
  runtime.onExit((exit) => exits.push(exit));
  await runtime.start(launch);
  child.stderr.emit('data', Buffer.from('panic: boom\n'));
  child.exitWith(null, 'SIGKILL');
  child.emit('exit', null, 'SIGKILL');
  await settle();
  assert.deepEqual(exits, [{ code: null, signal: 'SIGKILL', lastStderr: ['panic: boom'] }]);
});

test('onExit: the unsubscribe function removes the listener', async () => {
  const { runtimeFactory } = processRuntime();
  const child = fakeChild(503);
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  const exits = [];
  const off = runtime.onExit((exit) => exits.push(exit));
  await runtime.start(launch);
  off();
  child.exitWith(1, null);
  await settle();
  assert.deepEqual(exits, []);
});

test('stderr: lines split across chunks, \r trimmed, each at debug as "CLI stderr: …"; a partial last line is kept at the exit', async () => {
  const { runtimeFactory, entries } = processRuntime();
  const child = fakeChild(504);
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  const exits = [];
  runtime.onExit((exit) => exits.push(exit));
  await runtime.start(launch);
  child.stderr.emit('data', Buffer.from('first li'));
  child.stderr.emit('data', 'ne\r\nsecond line\nthird'); // a string chunk, as with setEncoding
  child.exitWith(2, null);
  await settle();
  const debug = entries.filter((e) => e.level === 'debug' && e.text.startsWith('CLI stderr: ')).map((e) => e.text);
  assert.deepEqual(debug, ['CLI stderr: first line', 'CLI stderr: second line', 'CLI stderr: third']);
  assert.deepEqual(exits[0].lastStderr, ['first line', 'second line', 'third']);
});

test('stderr: a line is cut at 2 KB; the ring keeps the last 50 lines', async () => {
  const { runtimeFactory, entries } = processRuntime();
  const child = fakeChild(505);
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  const exits = [];
  runtime.onExit((exit) => exits.push(exit));
  await runtime.start(launch);
  child.stderr.emit('data', 'x'.repeat(3000) + '\n');
  for (let i = 1; i <= 60; i++) child.stderr.emit('data', `line ${i}\n`);
  child.exitWith(1, null);
  await settle();
  const long = entries.find((e) => e.level === 'debug' && e.text.startsWith('CLI stderr: xxx'));
  assert.equal(long.text, 'CLI stderr: ' + 'x'.repeat(2048) + ' …(cut)');
  assert.equal(exits[0].lastStderr.length, 50);
  assert.equal(exits[0].lastStderr[0], 'line 11');
  assert.equal(exits[0].lastStderr[49], 'line 60');
});

test('stderr: a line holding a registered secret is masked in the log', async () => {
  const { runtimeFactory, entries, logger } = processRuntime();
  logger.addSecret('ghp_s3cr3tvalue');
  const child = fakeChild(506);
  CopilotClient.nextChild = child;
  const runtime = runtimeFactory.create();
  await runtime.start(launch);
  child.stderr.emit('data', 'auth failed for token ghp_s3cr3tvalue\n');
  const line = entries.find((e) => e.level === 'debug' && e.text.startsWith('CLI stderr: auth failed'));
  assert.ok(line, 'logged');
  assert.ok(!line.text.includes('ghp_s3cr3tvalue'), line.text);
  await runtime.stop();
});

test('PID record: added at the spawn with pid, start time, image, CLI path and vault; removed at a clean exit and at a crash', async () => {
  const pidFile = fakePidFile();
  const clock = { now: Date.parse('2026-11-30T21:00:00.000Z') };
  const { runtimeFactory } = processRuntime({ pidFile, vaultId: 'bef1e6', clock });
  CopilotClient.nextChild = fakeChild(601, '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot');
  const clean = runtimeFactory.create();
  await clean.start(launch);
  await settle();
  assert.deepEqual(pidFile.calls[0], ['add', { pid: 601, startedAt: '2026-11-30T21:00:00.000Z', image: 'copilot', cliPath: '/bin/copilot', vaultId: 'bef1e6' }]);
  await clean.stop();
  await settle();
  assert.deepEqual(pidFile.calls[1], ['remove', 601]);

  const child = fakeChild(602, 'C:\\Windows\\System32\\cmd.exe');
  CopilotClient.nextChild = child;
  const crashing = runtimeFactory.create();
  await crashing.start({ ...launch, cliPath: 'C:\\npm\\copilot.cmd' });
  await settle();
  assert.equal(pidFile.calls[2][1].image, 'cmd.exe');
  child.exitWith(null, 'SIGKILL');
  await settle();
  assert.deepEqual(pidFile.calls[3], ['remove', 602]);
});

test('PID record: a start that hangs after the spawn is recorded before start() returns', async () => {
  const pidFile = fakePidFile();
  const { runtimeFactory } = processRuntime({ pidFile, vaultId: 'v' });
  CopilotClient.nextChild = fakeChild(603);
  let release;
  CopilotClient.holdStart = new Promise((resolve) => { release = resolve; });
  const runtime = runtimeFactory.create();
  const starting = runtime.start(launch);
  try {
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepEqual(pidFile.calls.map((c) => c[0]), ['add'], 'recorded while start() still runs');
  } finally {
    CopilotClient.holdStart = null;
    release();
    await starting;
  }
  assert.equal(pidFile.calls.filter((c) => c[0] === 'add').length, 1, 'recorded once');
});
