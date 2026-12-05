// The runtime manager (runtime-connection, runtime-manager change): start and
// stop, a failed start keeps no runtime, Reconnect runs one at a time and joins,
// chat and actions wait while starting, the deferred settings restart, and the
// bounded stop on unload. Ports are faked (tests/helpers/fake-runtime.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');
const { fakeRuntimeWorld, deferred } = require('./helpers/fake-runtime.cjs');

const { RuntimeManager } = loadSource('core/runtime/manager.ts');

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };

function setup({ settings = { cliPathOverride: false, cliPath: '' }, beforeStop, launchInputs, onRuntimeLost } = {}) {
  const world = fakeRuntimeWorld();
  const timers = fakeTimers();
  let clock = 1000;
  const { logger, entries } = recordingLogger();
  const store = storeWith(settings);
  const order = [];
  const lost = [];
  const manager = new RuntimeManager({
    launcher: world.launcher,
    factory: world.factory,
    store,
    log: logger.forSource('runtime-connection'),
    beforeStop: beforeStop ?? (async () => { order.push('sessions closed'); }),
    timers,
    now: () => clock,
    launchInputs,
    onRuntimeLost: onRuntimeLost ?? ((reason) => lost.push(reason)),
  });
  const states = [];
  manager.subscribe((e) => states.push(e.current.status));
  const lines = (level) => entries.filter((e) => e.source === 'runtime-connection' && (!level || e.level === level)).map((e) => e.text);
  return { world, timers, manager, store, states, entries, lines, order, lost, logger, advance: (ms) => { clock += ms; }, tick: (ms) => { clock += ms; timers.advance(ms); } };
}

async function changeSetting(store, change) {
  change(store.get('runtime'));
  await store.save('runtime');
}

// ── Start and stop ────────────────────────────────────────────────────────────

test('start → ready with the CLI path and how it was found', async () => {
  const { manager, states } = setup();
  const state = await manager.start();
  assert.equal(state.status, 'ready');
  assert.equal(state.cliPath, '/bin/copilot');
  assert.equal(state.foundBy, 'known location');
  assert.deepEqual(states, ['starting', 'ready']);
});

test('start while ready does nothing', async () => {
  const { manager, world } = setup();
  await manager.start();
  await manager.start();
  assert.equal(world.created.length, 1);
});

test('missing: no runtime is created and the state holds the reason', async () => {
  const { manager, world } = setup();
  world.plans.push({ kind: 'missing', reason: 'GitHub Copilot CLI not found.' });
  const state = await manager.start();
  assert.deepEqual(state, { status: 'missing', reason: 'GitHub Copilot CLI not found.' });
  assert.equal(world.created.length, 0);
});

test('failed start keeps no runtime: it is ended, dropped, and sessions are refused with the reason', async () => {
  const { manager, world } = setup();
  world.startError = new Error('spawn EACCES');
  const state = await manager.start();
  assert.equal(state.status, 'failed');
  assert.equal(state.reason, 'spawn EACCES');
  assert.equal(state.cliPath, '/bin/copilot');
  assert.deepEqual(world.calls, ['start 1', 'forceStop 1']);
  await assert.rejects(manager.createSession({ model: 'auto', systemMessage: '' }), (error) => {
    assert.equal(error.name, 'RuntimeNotRunning');
    assert.match(error.message, /spawn EACCES/);
    return true;
  });
  assert.equal(world.created[0].sessions.length, 0);
});

test('working directory failure (unusable plan) → failed with its message, nothing started', async () => {
  const { manager, world } = setup();
  world.plans.push({ kind: 'unusable', reason: 'Copilot could not create its working directory /ws: EACCES', cliPath: '/bin/copilot' });
  const state = await manager.start();
  assert.equal(state.status, 'failed');
  assert.match(state.reason, /working directory/);
  assert.equal(world.created.length, 0);
});

test('a launcher that throws counts as failed', async () => {
  const { manager, world } = setup();
  world.launcher.prepare = async () => { throw new Error('boom'); };
  const state = await manager.start();
  assert.equal(state.status, 'failed');
  assert.equal(state.reason, 'boom');
});

test('log: each state change at info with reason and duration; a failed start at error, redacted', async () => {
  const { manager, world, entries, lines } = setup();
  const token = 'ghp_' + 'T'.repeat(36);
  world.startError = new Error(`spawn failed for ${token}`);
  await manager.start();
  const info = lines('info');
  assert.ok(info.some((t) => t.startsWith('Copilot runtime: stopped → starting')));
  assert.ok(info.some((t) => t.startsWith('Copilot runtime: starting → failed') && t.includes('durationMs')));
  const error = entries.find((e) => e.level === 'error');
  assert.equal(error.source, 'runtime-connection');
  assert.match(error.text, /^Failed to initialize Copilot SDK client: Error: spawn failed for \[REDACTED\]/);
  assert.ok(!entries.some((e) => e.text.includes(token)));
});

test('log: ready names the CLI path and foundBy', async () => {
  const { manager, lines } = setup();
  await manager.start();
  const ready = lines('info').find((t) => t.startsWith('Copilot runtime: starting → ready'));
  assert.match(ready, /\/bin\/copilot/);
  assert.match(ready, /known location/);
  assert.match(ready, /durationMs/);
});

test('stop: closes chat sessions first, then stops the CLI', async () => {
  const { manager, world, order } = setup({ beforeStop: async () => { order.push('sessions closed'); } });
  await manager.start();
  world.created[0].stop = async () => { order.push('cli stopped'); };
  const state = await manager.stop();
  assert.equal(state.status, 'stopped');
  assert.deepEqual(order, ['sessions closed', 'cli stopped']);
});

// ── Reconnect, lock and join ──────────────────────────────────────────────────

test('reconnect: stops the old CLI and starts a new one with the current settings', async () => {
  const { manager, world, states } = setup();
  await manager.start();
  const state = await manager.reconnect('user');
  assert.equal(state.status, 'ready');
  assert.deepEqual(world.calls, ['start 1', 'stop 1', 'start 2']);
  assert.deepEqual(states, ['starting', 'ready', 'stopped', 'starting', 'ready']);
});

test('reconnect after missing searches again and starts the CLI it now finds', async () => {
  const { manager, world } = setup();
  world.plans.push({ kind: 'missing', reason: 'not found' });
  await manager.start();
  const state = await manager.reconnect('user');
  assert.equal(state.status, 'ready');
  assert.equal(world.prepares, 2);
});

test('double reconnect: one stop, one start, both callers get the same result', async () => {
  const { manager, world, lines } = setup();
  await manager.start();
  const a = manager.reconnect('user');
  const b = manager.reconnect('user');
  assert.equal(a, b);
  await Promise.all([a, b]);
  assert.deepEqual(world.calls, ['start 1', 'stop 1', 'start 2']);
  assert.ok(lines('debug').includes('Reconnect joined the one already waiting'));
});

test('reconnect during startup: waits for the start, then restarts; at most one runtime alive at any time', async () => {
  const { manager, world, lines } = setup();
  world.holdStart = true;
  const starting = manager.start();
  await flush();
  world.holdStart = false;
  const reconnecting = manager.reconnect('user');
  await flush();
  assert.deepEqual(world.calls, ['start 1'], 'the reconnect waits for the running start');
  world.created[0].startGate.resolve();
  await starting;
  await reconnecting;
  assert.deepEqual(world.calls, ['start 1', 'stop 1', 'start 2']);
  assert.equal(world.maxLive, 1);
  assert.equal(world.live, 1);
  assert.ok(lines('debug').includes('Waiting for start before reconnect'));
});

test('a reconnect asked for after the first one has read the settings queues one more', async () => {
  const { manager, world, store } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  world.holdStart = true;
  const first = manager.reconnect('user');
  await flush(); // the first reconnect has stopped the CLI and begun its start
  assert.equal(world.created.length, 2);
  world.holdStart = false;
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  const second = manager.reconnect('user');
  assert.notEqual(first, second);
  world.created[1].startGate.resolve();
  await first;
  await second;
  assert.equal(world.created.length, 3, 'a second restart picks up the change');
});

test('log: reconnect logs how long it took', async () => {
  const { manager, lines } = setup();
  await manager.start();
  await manager.reconnect('user');
  assert.ok(lines('info').some((t) => /^Reconnect \(user\) took \d+ ms$/.test(t)));
});

// ── Waiting while starting ────────────────────────────────────────────────────

test('createSession waits while Copilot is starting and then creates the session', async () => {
  const { manager, world } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  let created = null;
  const pending = manager.createSession({ model: 'auto', systemMessage: 'sys' }).then((s) => { created = s; });
  await flush();
  assert.equal(created, null, 'still waiting');
  world.created[0].startGate.resolve();
  await pending;
  assert.equal(created.runtime, 1);
  assert.deepEqual(created.options, { model: 'auto', systemMessage: 'sys' });
});

test('createSession before the queued first start has begun waits too', async () => {
  const { manager } = setup();
  const starting = manager.start();
  const session = manager.createSession({ model: 'auto', systemMessage: '' });
  await starting;
  assert.equal((await session).runtime, 1);
});

test('createSession during a Reconnect waits for the new CLI', async () => {
  const { manager, world } = setup();
  await manager.start();
  world.created[0].stopGate = deferred();
  const reconnecting = manager.reconnect('user');
  await flush();
  const session = manager.createSession({ model: 'auto', systemMessage: '' });
  world.created[0].stopGate.resolve();
  await reconnecting;
  assert.equal((await session).runtime, 2);
});

test('abort cancels the wait with an AbortError and creates no session', async () => {
  const { manager, world } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  const controller = new AbortController();
  const pending = manager.createSession({ model: 'auto', systemMessage: '' }, controller.signal);
  controller.abort();
  await assert.rejects(pending, (error) => error.name === 'AbortError');
  world.created[0].startGate.resolve();
  await flush();
  assert.equal(world.created[0].sessions.length, 0);
});

test('not running: createSession throws RuntimeNotRunning with the state', async () => {
  const { manager, world } = setup();
  world.plans.push({ kind: 'missing', reason: 'not found' });
  await manager.start();
  await assert.rejects(manager.createSession({ model: 'auto', systemMessage: '' }), (error) => {
    assert.equal(error.state.status, 'missing');
    return true;
  });
});

test('listModels leaves out models disabled by policy', async () => {
  const { manager, world } = setup();
  world.models = [
    { id: 'auto', name: 'Auto', disabledByPolicy: false },
    { id: 'off', name: 'Off', disabledByPolicy: true },
  ];
  await manager.start();
  assert.deepEqual(await manager.listModels(), [{ id: 'auto', name: 'Auto' }]);
});

test('a late model list from a replaced runtime is discarded', async () => {
  const { manager, world } = setup();
  await manager.start();
  let release;
  world.created[0].listModels = () => new Promise((resolve) => { release = resolve; });
  const pending = manager.listModels();
  await manager.reconnect('user');
  release([{ id: 'old', name: 'Old', disabledByPolicy: false }]);
  await assert.rejects(pending, /connection changed/);
});

// ── Deferred settings restart ─────────────────────────────────────────────────

test('a path change restarts the CLI once, 1 s after the last change', async () => {
  const { manager, world, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  for (const path of ['/b', '/bi', '/bin/copilot2']) {
    await changeSetting(store, (r) => { r.cliPath = path; });
    timers.advance(500);
  }
  assert.equal(world.created.length, 1, 'no restart while typing');
  timers.advance(500);
  await flush();
  assert.equal(world.created.length, 2);
  assert.deepEqual(world.calls, ['start 1', 'stop 1', 'start 2']);
});

test('same launch key: turning the override on with an empty path does not restart', async () => {
  const { manager, world, store, timers } = setup();
  await manager.start();
  await changeSetting(store, (r) => { r.cliPathOverride = true; });
  timers.advance(1000);
  await flush();
  assert.equal(world.created.length, 1);
});

test('a change that is undone before the debounce ends does not restart', async () => {
  const { manager, world, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  await changeSetting(store, (r) => { r.cliPath = '/a'; });
  timers.advance(1000);
  await flush();
  assert.equal(world.created.length, 1);
});

test('fix a wrong path: a failed start restarts with the corrected path without Reconnect', async () => {
  const { manager, world, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/wrong' } });
  world.startError = new Error('ENOENT');
  await manager.start();
  assert.equal(manager.state.status, 'failed');
  world.startError = null;
  await changeSetting(store, (r) => { r.cliPath = '/right'; });
  timers.advance(1000);
  await flush();
  assert.equal(manager.state.status, 'ready');
});

test('other settings fields do not restart', async () => {
  const { manager, world, store, timers } = setup();
  await manager.start();
  store.get('diagnostics').logLevel = 'debug';
  await store.save('diagnostics');
  timers.advance(2000);
  await flush();
  assert.equal(world.created.length, 1);
});

test('deferred until running replies and actions end; then it runs, and the wait is logged', async () => {
  const { manager, world, store, timers, lines, advance } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  const endReply = manager.beginActivity();
  const endAction = manager.beginActivity();
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  timers.advance(1000);
  await flush();
  assert.equal(world.created.length, 1, 'the reply is not interrupted');
  assert.equal(manager.pendingRestart.waitingFor, 2);
  assert.deepEqual(world.calls, ['start 1']);
  assert.ok(lines('info').some((t) => t.startsWith('Restart deferred until 2 running replies or actions end')));

  advance(3000);
  endReply();
  endReply(); // the release function counts once
  await flush();
  assert.equal(world.created.length, 1, 'one action still runs');
  endAction();
  await flush();
  assert.equal(world.created.length, 2);
  assert.equal(manager.pendingRestart, null);
  assert.ok(lines('info').includes('Deferred restart runs now (waited 3.0 s)'));
});

test('a pending restart is shown through RuntimeStateChanged', async () => {
  const { manager, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  const events = [];
  manager.subscribe((e) => events.push(e));
  manager.beginActivity();
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  timers.advance(1000);
  const event = events.at(-1);
  assert.equal(event.previous, event.current);
  assert.equal(event.pendingRestart.reason, 'settings changed');
});

test('Reconnect replaces a pending restart; no second restart follows when the reply ends', async () => {
  const { manager, world, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  const end = manager.beginActivity();
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  timers.advance(1000);
  assert.ok(manager.pendingRestart);
  await manager.reconnect('user');
  assert.equal(manager.pendingRestart, null);
  end();
  await flush();
  assert.equal(world.created.length, 2);
});

// ── Shutdown (unload) ─────────────────────────────────────────────────────────

test('shutdown closes chat sessions before it stops the CLI', async () => {
  const { manager, world, order } = setup();
  await manager.start();
  world.created[0].stop = async () => { order.push('cli stopped'); };
  assert.equal(await manager.shutdown(), 'stopped');
  assert.deepEqual(order, ['sessions closed', 'cli stopped']);
  assert.equal(manager.state.status, 'stopped');
});

test('shutdown times out: the CLI is ended and a warning is logged', async () => {
  const { manager, world, timers, lines } = setup();
  await manager.start();
  world.created[0].stopGate = { promise: new Promise(() => {}) };
  const done = manager.shutdown();
  await flush();
  timers.advance(5000);
  assert.equal(await done, 'forced');
  assert.ok(world.calls.includes('forceStop 1'));
  assert.ok(lines('warn').includes('Copilot CLI did not stop within 5 s; ending it'));
});

test('log: shutdown logs the bounded wait and how long the stop took at debug', async () => {
  const { manager, lines } = setup();
  await manager.start();
  await manager.shutdown();
  assert.ok(lines('debug').includes('Stopping Copilot CLI on unload (waiting up to 5 s)'));
  assert.ok(lines('debug').some((t) => /^Copilot CLI stopped on unload in \d+ ms$/.test(t)));
});

test('after shutdown no restart and no reconnect run; a second shutdown does nothing', async () => {
  const { manager, world, store, timers } = setup({ settings: { cliPathOverride: true, cliPath: '/a' } });
  await manager.start();
  await manager.shutdown();
  await changeSetting(store, (r) => { r.cliPath = '/b'; });
  timers.advance(1000);
  await manager.reconnect('user');
  assert.equal(world.created.length, 1);
  assert.equal(await manager.shutdown(), 'none');
});

test('shutdown without a running CLI does nothing', async () => {
  const { manager, world } = setup();
  world.plans.push({ kind: 'missing', reason: 'not found' });
  await manager.start();
  assert.equal(await manager.shutdown(), 'none');
});

test('log: a state change without details has no empty detail', async () => {
  const { manager, lines } = setup();
  await manager.start();
  assert.ok(lines('info').includes('Copilot runtime: stopped → starting'));
});

// ── A shutdown ends every wait (verify suggestion 1) ──────────────────────────

test('shutdown while starting: a waiting createSession rejects with RuntimeNotRunning, and no session is created on the CLI being stopped', async () => {
  const { manager, world, lines } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  const pending = manager.createSession({ model: 'auto', systemMessage: '' });
  let outcome = null;
  pending.then(() => { outcome = 'resolved'; }, (error) => { outcome = error; });
  const done = manager.shutdown();
  await flush();
  assert.equal(outcome?.name, 'RuntimeNotRunning', 'the wait ends at the shutdown, before the start finishes');
  // The start finishes after the shutdown began; the shutdown then stops that CLI.
  world.created[0].startGate.resolve();
  await done;
  assert.equal(world.created[0].sessions.length, 0, 'no session on the CLI being stopped');
  assert.ok(lines('debug').some((t) => t.startsWith('Session request rejected: the plugin is unloading')));
});

test('createSession after shutdown began rejects, even while the old CLI still runs', async () => {
  const { manager, world } = setup();
  await manager.start();
  world.created[0].stopGate = deferred();
  const done = manager.shutdown();
  await flush();
  await assert.rejects(manager.createSession({ model: 'auto', systemMessage: '' }), (error) => error.name === 'RuntimeNotRunning');
  world.created[0].stopGate.resolve();
  await done;
  assert.equal(world.created[0].sessions.length, 0);
});

test('a session request that settles in the same turn as a shutdown is rejected', async () => {
  const { manager, world } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  const pending = manager.createSession({ model: 'auto', systemMessage: '' });
  // The start ends (waiters resolve), and the shutdown begins before the waiter continues.
  world.created[0].startGate.resolve();
  manager.subscribe((e) => { if (e.current.status === 'ready') void manager.shutdown(); });
  await assert.rejects(pending, (error) => error.name === 'RuntimeNotRunning');
  await flush();
  assert.equal(world.created[0].sessions.length, 0);
});

test('shutdown timeout: the warning names the pid when the runtime knows it', async () => {
  const { manager, world, timers, lines } = setup();
  await manager.start();
  world.created[0].processId = 4242;
  world.created[0].stopGate = { promise: new Promise(() => {}) };
  const done = manager.shutdown();
  await flush();
  timers.advance(5000);
  await done;
  assert.ok(lines('warn').includes('Copilot CLI (pid 4242) did not stop within 5 s; ending it'));
});

// ── The waiting flag (verify suggestion 3) ────────────────────────────────────

test('waiting: true while starting, while a start is queued, and while a Reconnect has not stopped the old CLI; false when settled and after shutdown', async () => {
  const { manager, world } = setup();
  assert.equal(manager.waiting, false, 'stopped, nothing queued');
  world.holdStart = true;
  const starting = manager.start();
  assert.equal(manager.state.status, 'stopped');
  assert.equal(manager.waiting, true, 'stopped with a start queued');
  await flush();
  assert.equal(manager.state.status, 'starting');
  assert.equal(manager.waiting, true, 'starting');
  world.created[0].startGate.resolve();
  await starting;
  assert.equal(manager.waiting, false, 'ready');
  world.holdStart = false;
  world.created[0].stopGate = deferred();
  const reconnecting = manager.reconnect('user');
  await flush();
  assert.equal(manager.state.status, 'ready');
  assert.equal(manager.waiting, true, 'ready, but a Reconnect has not stopped the old CLI yet');
  world.created[0].stopGate.resolve();
  await reconnecting;
  assert.equal(manager.waiting, false);
  world.holdStart = true;
  void manager.reconnect('user');
  await flush();
  assert.equal(manager.waiting, true);
  void manager.shutdown();
  assert.equal(manager.waiting, false, 'a shutdown ends every wait');
});

// ── cli-environment-and-discovery: environment settings restart the CLI (task 6.2) ──

test('a change of "Use login shell environment" or "Extra PATH entries" restarts the CLI once after the debounce', async () => {
  for (const change of [(r) => { r.useLoginShellEnvironment = false; }, (r) => { r.extraPathEntries = '/opt/tools'; }]) {
    const { manager, world, store, timers } = setup({ settings: { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' } });
    await manager.start();
    await changeSetting(store, change);
    timers.advance(999);
    await flush();
    assert.equal(world.created.length, 1, 'not before the debounce');
    timers.advance(1);
    await flush();
    assert.equal(world.created.length, 2, 'restarted once');
  }
});

test('a change of the environment variables (secret storage) restarts the CLI; an unchanged parse does not', async () => {
  let vars = '[]';
  const { manager, world, timers } = setup({ launchInputs: () => vars });
  await manager.start();
  // A comment line added: the parsed variables are the same.
  manager.notifyLaunchInputChanged();
  timers.advance(1000);
  await flush();
  assert.equal(world.created.length, 1, 'no restart for an unchanged parse');
  vars = '[["HTTPS_PROXY","http://proxy.example:8080"]]';
  manager.notifyLaunchInputChanged();
  timers.advance(1000);
  await flush();
  assert.equal(world.created.length, 2, 'restarted for a new variable');
});

test('a variables change while a reply runs is deferred like a path change', async () => {
  let vars = '[]';
  const { manager, world, timers } = setup({ launchInputs: () => vars });
  await manager.start();
  const end = manager.beginActivity();
  vars = '[["A","1"]]';
  manager.notifyLaunchInputChanged();
  timers.advance(1000);
  await flush();
  assert.ok(manager.pendingRestart, 'pending');
  end();
  await flush();
  assert.equal(world.created.length, 2);
});

// ── runtime-health-checks: version, protocol, sign-in, start timeout (tasks 4.1–4.3) ──

const { CliProtocolMismatch } = loadSource('core/ports/copilot-runtime.ts');

test('after a start: version and sign-in are read, logged at info, and carried by ready', async () => {
  const { manager, lines } = setup();
  const state = await manager.start();
  assert.equal(state.status, 'ready');
  assert.equal(state.version, '1.0.117');
  assert.deepEqual(state.auth, { signedIn: true, kind: 'copilot-login', login: 'octo' });
  assert.ok(lines('info').includes('Copilot CLI 1.0.117, protocol 4'));
  assert.ok(lines('info').includes('Signed in as octo through copilot login'));
});

test('protocol mismatch at start → incompatible with the probed version; the CLI is ended; no error line', async () => {
  const { manager, world, lines } = setup();
  world.factory.minCliVersion = '1.0.117';
  world.startError = new CliProtocolMismatch('cli-too-old', 3, 'SDK protocol version mismatch: …');
  world.probedVersion = '1.0.90';
  world.defaultPlan = { ...world.defaultPlan, launch: { ...world.defaultPlan.launch, cliPath: '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot' } };
  const state = await manager.start();
  assert.equal(state.status, 'incompatible');
  assert.equal(state.direction, 'cli-too-old');
  assert.equal(state.version, '1.0.90');
  assert.equal(state.required, '1.0.117');
  assert.equal(state.updateHint, 'Update it with: npm install -g @github/copilot');
  assert.ok(world.calls.includes('forceStop 1'));
  assert.deepEqual(lines('error'), []);
});

test('protocol mismatch, plugin too old, version unknown', async () => {
  const { manager, world } = setup();
  world.factory.minCliVersion = '1.0.117';
  world.startError = new CliProtocolMismatch('plugin-too-old', 9, 'SDK protocol version mismatch: …');
  const state = await manager.start();
  assert.deepEqual([state.status, state.direction, state.version], ['incompatible', 'plugin-too-old', null]);
});

test('a version below the minimum → incompatible, the CLI stopped; a newer one is ready', async () => {
  const older = setup();
  older.world.factory.minCliVersion = '1.0.117';
  older.world.status = { version: '1.0.116', protocolVersion: 4 };
  const state = await older.manager.start();
  assert.deepEqual([state.status, state.version, state.direction], ['incompatible', '1.0.116', 'cli-too-old']);
  assert.ok(older.world.calls.includes('stop 1'));
  assert.equal(older.world.live, 0);
  await assert.rejects(older.manager.createSession({ model: 'auto', systemMessage: '' }), (e) => e.name === 'RuntimeNotRunning' && e.state.status === 'incompatible');

  const newer = setup();
  newer.world.factory.minCliVersion = '1.0.117';
  newer.world.status = { version: '1.1.0', protocolVersion: 4 };
  assert.equal((await newer.manager.start()).status, 'ready');
});

test('nobody signed in → signed-out; the CLI keeps running; sessions and models are refused', async () => {
  const { manager, world, lines } = setup();
  world.auth = { signedIn: false, kind: null, message: 'Not logged in' };
  const state = await manager.start();
  assert.equal(state.status, 'signed-out');
  assert.equal(state.message, 'Not logged in');
  assert.equal(world.live, 1, 'the CLI keeps running');
  await assert.rejects(manager.createSession({ model: 'auto', systemMessage: '' }), (e) => e.state.status === 'signed-out');
  await assert.rejects(manager.listModels(), (e) => e.state.status === 'signed-out');
  assert.ok(lines('info').some((t) => t.startsWith('Copilot CLI is not signed in')));
  assert.deepEqual(lines('error'), []);
});

test('a failing version or sign-in check keeps ready, each error in its own field, with a warn', async () => {
  const { manager, world, lines } = setup();
  world.auth = new Error('auth.getStatus timed out');
  const state = await manager.start();
  assert.equal(state.status, 'ready');
  assert.equal(state.auth, null);
  assert.deepEqual([state.version, state.authError, state.versionError], ['1.0.117', 'auth.getStatus timed out', undefined]);
  assert.ok(lines('warn').some((t) => t.startsWith('Could not check the sign-in')));
  const second = setup();
  second.world.status = new Error('status.get failed');
  const s2 = await second.manager.start();
  assert.deepEqual([s2.status, s2.version, s2.versionError, s2.authError], ['ready', null, 'status.get failed', undefined]);
  assert.equal(s2.auth.signedIn, true, 'the sign-in check still ran and succeeded');
  assert.ok(second.lines('warn').some((t) => t.startsWith('Could not read the Copilot CLI version')));
  const third = setup();
  third.world.status = new Error('status.get failed');
  third.world.auth = new Error('auth.getStatus timed out');
  const s3 = await third.manager.start();
  assert.deepEqual([s3.status, s3.versionError, s3.authError], ['ready', 'status.get failed', 'auth.getStatus timed out'], 'neither error overwrites the other');
});

test('a start that hangs is ended after 30 s: forceStop, failed, the warn with the pid, a late result ignored', async () => {
  const { manager, world, timers, lines } = setup();
  world.holdStart = true;
  const starting = manager.start();
  await flush();
  world.created[0].processId = 4242;
  timers.advance(29_999);
  await flush();
  assert.equal(manager.state.status, 'starting');
  timers.advance(1);
  const state = await starting;
  assert.deepEqual([state.status, state.reason], ['failed', 'Copilot did not start within 30 s']);
  assert.ok(world.calls.includes('forceStop 1'));
  assert.ok(lines('warn').includes('Copilot did not start within 30 s; ended the CLI (pid 4242)'));
  world.created[0].startGate.resolve();
  await flush();
  assert.equal(manager.state.status, 'failed', 'the late start is ignored');
  world.holdStart = false;
  assert.equal((await manager.reconnect('user')).status, 'ready', 'the queue is free');
});

test('a chat message that waited for a start that hits the 30 s timeout gets RuntimeNotRunning with the timeout reason', async () => {
  const { manager, world, timers } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  let outcome = null;
  const pending = manager.createSession({ model: 'auto', systemMessage: 'sys' }).then(
    () => { outcome = 'created'; },
    (error) => { outcome = error; },
  );
  await flush();
  assert.equal(outcome, null, 'still waiting for the start');
  timers.advance(30_000);
  await pending;
  assert.equal(outcome.name, 'RuntimeNotRunning');
  assert.deepEqual([outcome.state.status, outcome.state.reason], ['failed', 'Copilot did not start within 30 s']);
  assert.match(outcome.message, /Copilot did not start within 30 s/);
  world.created[0].startGate.resolve();
  await flush();
  assert.equal(world.created[0].sessions.length, 0, 'no session on the CLI that was ended');
});

test('a prepare that hangs is ended too; no CLI is started afterwards', async () => {
  const { manager, world, timers, lines } = setup();
  world.holdPrepare = deferred();
  const starting = manager.start();
  await flush();
  timers.advance(30_000);
  assert.equal((await starting).status, 'failed');
  assert.ok(lines('warn').includes('Copilot did not start within 30 s'));
  world.holdPrepare.resolve();
  await flush();
  assert.equal(world.created.length, 0, 'no CLI after the timeout');
});

test('Check again: signed in now → ready; still signed out → exactly one Reconnect', async () => {
  const { manager, world, lines } = setup();
  world.auth = { signedIn: false, kind: null };
  await manager.start();
  world.auth = { signedIn: true, kind: 'github-cli', login: 'octo' };
  assert.equal((await manager.checkSignIn()).status, 'ready');
  assert.equal(world.created.length, 1, 'no restart needed');
  assert.ok(lines('info').includes('Check again: signed in as octo through the GitHub CLI'));

  const second = setup();
  second.world.auth = { signedIn: false, kind: null };
  await second.manager.start();
  const state = await second.manager.checkSignIn();
  assert.equal(state.status, 'signed-out');
  assert.equal(second.world.created.length, 2, 'one Reconnect');
  assert.ok(second.lines('info').includes('Check again: still signed out; restarting the CLI once'));
});

test('a failing createSession while ready: signed out now → signed-out and RuntimeNotRunning; signed in → the original error; one check for two failures', async () => {
  const { manager, world } = setup();
  await manager.start();
  world.createSessionError = new Error('Session creation failed');
  world.auth = { signedIn: false, kind: null };
  const before = world.authCalls;
  const results = await Promise.allSettled([
    manager.createSession({ model: 'auto', systemMessage: '' }),
    manager.createSession({ model: 'auto', systemMessage: '' }),
  ]);
  assert.equal(world.authCalls - before, 1, 'one sign-in check for both');
  assert.ok(results.every((r) => r.status === 'rejected' && r.reason.name === 'RuntimeNotRunning'));
  assert.equal(manager.state.status, 'signed-out');

  const other = setup();
  await other.manager.start();
  other.world.createSessionError = new Error('model unavailable');
  await assert.rejects(other.manager.createSession({ model: 'auto', systemMessage: '' }), /model unavailable/);
  assert.equal(other.manager.state.status, 'ready');
});

test('a failing listModels while ready with a signed-out CLI → signed-out', async () => {
  const { manager, world } = setup();
  await manager.start();
  world.listModelsError = new Error('401');
  world.auth = { signedIn: false, kind: null };
  await assert.rejects(manager.listModels(), (e) => e.name === 'RuntimeNotRunning');
  assert.equal(manager.state.status, 'signed-out');
});

// ── runtime-health-checks: log points (task 5.4) ──

test('log: the state change to incompatible carries reason, version and required; signed-out its version', async () => {
  const { manager, world, lines } = setup();
  world.factory.minCliVersion = '1.0.117';
  world.status = { version: '1.0.100', protocolVersion: 4 };
  await manager.start();
  const line = lines('info').find((t) => t.startsWith('Copilot runtime: starting → incompatible'));
  assert.ok(line, lines('info').join(' | '));
  assert.match(line, /"version":"1\.0\.100"/);
  assert.match(line, /"required":"1\.0\.117"/);
  assert.match(line, /"reason":"Copilot CLI 1\.0\.100 is older than 1\.0\.117"/);
  const signedOut = setup();
  signedOut.world.auth = { signedIn: false, kind: null };
  await signedOut.manager.start();
  assert.ok(signedOut.lines('info').some((t) => t.startsWith('Copilot runtime: starting → signed-out') && t.includes('"version":"1.0.117"')));
});

test('log: the CLI\'s sign-in message goes through redaction', async () => {
  const { manager, world, entries } = setup();
  world.auth = { signedIn: false, kind: null, message: 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789 expired' };
  await manager.start();
  const all = entries.map((e) => e.text).join('\n');
  assert.ok(all.includes('Copilot CLI is not signed in'));
  assert.ok(!all.includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), 'the token in the CLI message is masked');
});

// ── runtime-crash-recovery: crash handling and restarts (tasks 4.1, 4.2) ──────

const crashOf = (world, n = world.created.length) => world.created[n - 1];

test('ready + crash → crashed: forceStop but no stop, onRuntimeLost, the error line with the exit and the stderr lines', async () => {
  const { manager, world, lines, lost, entries } = setup();
  await manager.start();
  crashOf(world).processId = 4242;
  crashOf(world).crash({ code: null, signal: 'SIGKILL', lastStderr: ['panic: boom', 'at main'] });
  await flush();
  const state = manager.state;
  assert.equal(state.status, 'crashed');
  assert.deepEqual([state.pid, state.code, state.signal, state.restarts, state.restartDelayMs], [4242, null, 'SIGKILL', 1, 2000]);
  assert.deepEqual(state.lastStderr, ['panic: boom', 'at main']);
  assert.equal(state.cliPath, '/bin/copilot');
  assert.ok(world.calls.includes('forceStop 1'));
  assert.ok(!world.calls.includes('stop 1'), 'stop() would wait on a dead connection');
  assert.deepEqual(lost, ['Copilot stopped unexpectedly']);
  const error = entries.find((e) => e.level === 'error' && e.text.startsWith('Copilot CLI pid 4242 stopped unexpectedly (signal SIGKILL)'));
  assert.ok(error, lines('error').join(' | '));
  assert.match(error.text, /panic: boom/);
});

test('a crash while signed out is a crash too', async () => {
  const { manager, world } = setup();
  world.auth = { signedIn: false, kind: null };
  await manager.start();
  assert.equal(manager.state.status, 'signed-out');
  crashOf(world).crash({ code: 1, signal: null });
  await flush();
  assert.equal(manager.state.status, 'crashed');
});

test('a crash during the start step → failed, no restart, no onRuntimeLost', async () => {
  const { manager, world, timers, lost } = setup();
  world.auth = () => {
    crashOf(world).crash({ code: 3, signal: null, lastStderr: ['fatal'] });
    return { signedIn: true, kind: 'copilot-login', login: 'octo' };
  };
  const state = await manager.start();
  assert.equal(state.status, 'failed');
  assert.equal(state.reason, 'The Copilot CLI exited during the start (code 3)');
  assert.deepEqual(lost, []);
  timers.advance(60_000);
  await flush();
  assert.equal(world.created.length, 1, 'no restart');
});

test('a crash of a runtime that is no longer current is ignored', async () => {
  const { manager, world, lost } = setup();
  await manager.start();
  const old = crashOf(world);
  await manager.reconnect('user');
  old.crash();
  await flush();
  assert.equal(manager.state.status, 'ready');
  assert.deepEqual(lost, []);
});

test('restarts after 2 s, 10 s and 30 s; the fourth crash stays crashed with nextRestartAt null', async () => {
  const { manager, world, tick, lines } = setup();
  await manager.start();
  const delays = [2000, 10_000, 30_000];
  for (let i = 0; i < 3; i++) {
    crashOf(world).crash();
    await flush();
    assert.equal(manager.state.status, 'crashed');
    assert.equal(manager.state.restartDelayMs, delays[i]);
    assert.equal(manager.state.restarts, i + 1);
    assert.ok(lines('info').includes(`Restarting Copilot CLI in ${delays[i] / 1000} s (restart ${i + 1} of 3)`), lines('info').join(' | '));
    tick(delays[i] - 1);
    await flush();
    assert.equal(world.created.length, i + 1, 'not yet');
    tick(1);
    await flush();
    assert.equal(manager.state.status, 'ready');
    assert.equal(world.created.length, i + 2, 'a new CLI');
  }
  crashOf(world).crash();
  await flush();
  assert.equal(manager.state.status, 'crashed');
  assert.equal(manager.state.nextRestartAt, null);
  assert.equal(manager.state.restarts, 3);
  assert.ok(lines('info').includes('Copilot CLI stopped unexpectedly again after 3 restarts within 10 minutes; not restarting'));
  tick(10 * 60_000);
  await flush();
  assert.equal(world.created.length, 4, 'no fifth CLI');
  await assert.rejects(manager.createSession({ model: 'auto', systemMessage: '' }), (error) => error.state.status === 'crashed');
});

test('Reconnect resets the count and cancels a pending restart', async () => {
  const { manager, world, tick } = setup();
  await manager.start();
  crashOf(world).crash();
  await flush();
  tick(2000);
  await flush();
  crashOf(world).crash();
  await flush();
  assert.equal(manager.state.restarts, 2);
  await manager.reconnect('user');
  assert.equal(manager.state.status, 'ready');
  const count = world.created.length;
  tick(60_000);
  await flush();
  assert.equal(world.created.length, count, 'the cancelled restart does not run');
  crashOf(world).crash();
  await flush();
  assert.deepEqual([manager.state.restarts, manager.state.restartDelayMs], [1, 2000], 'the count starts again');
});

test('10 minutes ready resets the count', async () => {
  const { manager, world, tick } = setup();
  await manager.start();
  for (let i = 0; i < 2; i++) {
    crashOf(world).crash();
    await flush();
    tick(manager.state.restartDelayMs);
    await flush();
  }
  tick(10 * 60_000);
  await flush();
  crashOf(world).crash();
  await flush();
  assert.deepEqual([manager.state.restarts, manager.state.restartDelayMs], [1, 2000]);
});

test('shutdown cancels a pending restart', async () => {
  const { manager, world, tick } = setup();
  await manager.start();
  crashOf(world).crash();
  await flush();
  await manager.shutdown();
  tick(60_000);
  await flush();
  assert.equal(world.created.length, 1);
});

test('waiting is true while a restart is pending; a createSession sent then waits and runs on the new CLI', async () => {
  const { manager, world, tick } = setup();
  await manager.start();
  crashOf(world).crash();
  await flush();
  assert.equal(manager.waiting, true);
  let created = null;
  const pending = manager.createSession({ model: 'auto', systemMessage: 'sys' }).then((s) => { created = s; });
  await flush();
  assert.equal(created, null, 'waits for the restart');
  tick(2000);
  await pending;
  assert.equal(created.runtime, 2, 'on the new CLI');
  assert.equal(manager.waiting, false);
});

test('a crash restart that fails to start → failed, and it is not counted as a crash', async () => {
  const { manager, world, tick } = setup();
  await manager.start();
  crashOf(world).crash();
  await flush();
  world.startError = new Error('spawn EACCES');
  tick(2000);
  await flush();
  assert.equal(manager.state.status, 'failed');
  world.startError = null;
  tick(60_000);
  await flush();
  assert.equal(world.created.length, 2, 'no restart after a failed start');
});

test('log: the state change to crashed carries the exit and the restart', async () => {
  const { manager, world, entries } = setup();
  await manager.start();
  crashOf(world).crash({ code: 1, signal: null });
  await flush();
  const change = entries.find((e) => e.level === 'info' && e.text.startsWith('Copilot runtime: ready → crashed'));
  assert.ok(change);
  assert.match(change.text, /"code":1/);
  assert.match(change.text, /"restarts":1/);
});

test('log: the crash error carries the stderr lines through redaction', async () => {
  const { manager, world, entries, logger } = setup();
  logger.addSecret('ghp_crashsecret42');
  await manager.start();
  crashOf(world).crash({ code: 1, signal: null, lastStderr: ['token ghp_crashsecret42 rejected'] });
  await flush();
  const error = entries.find((e) => e.level === 'error' && e.text.startsWith('Copilot CLI stopped unexpectedly (code 1)'));
  assert.ok(error, 'logged without a pid when the runtime does not know it');
  assert.match(error.text, /token .* rejected/);
  assert.ok(!error.text.includes('ghp_crashsecret42'), error.text);
});

// ── conversation-resume: resumeSession (design.md Decision 2) ──

test('resumeSession waits while Copilot is starting and then resumes the session by id with the options', async () => {
  const { manager, world } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  let resumed = null;
  const pending = manager.resumeSession('s-1', { model: 'gpt', systemMessage: 'sys' }).then((s) => { resumed = s; });
  await flush();
  assert.equal(resumed, null, 'still waiting');
  world.created[0].startGate.resolve();
  await pending;
  assert.deepEqual(resumed, { runtime: 1, sessionId: 's-1', options: { model: 'gpt', systemMessage: 'sys' }, resumed: true });
});

test('resumeSession: not running throws RuntimeNotRunning; after shutdown began it rejects; an abort rejects with an AbortError', async () => {
  const missing = setup();
  missing.world.plans.push({ kind: 'missing', reason: 'not found' });
  await missing.manager.start();
  await assert.rejects(missing.manager.resumeSession('s-1', { model: 'auto', systemMessage: '' }), (e) => e.name === 'RuntimeNotRunning' && e.state.status === 'missing');

  const down = setup();
  await down.manager.start();
  down.world.created[0].stopGate = deferred();
  const done = down.manager.shutdown();
  await flush();
  await assert.rejects(down.manager.resumeSession('s-1', { model: 'auto', systemMessage: '' }), (e) => e.name === 'RuntimeNotRunning');
  down.world.created[0].stopGate.resolve();
  await done;
  assert.equal(down.world.created[0].sessions.length, 0);

  const waiting = setup();
  waiting.world.holdStart = true;
  void waiting.manager.start();
  await flush();
  const controller = new AbortController();
  const pending = waiting.manager.resumeSession('s-1', { model: 'auto', systemMessage: '' }, controller.signal);
  controller.abort();
  await assert.rejects(pending, (e) => e.name === 'AbortError');
  waiting.world.created[0].startGate.resolve();
  await flush();
  assert.equal(waiting.world.created[0].sessions.length, 0);
});

test('resumeSession failing while ready: signed out → RuntimeNotRunning; signed in → the original error, still ready', async () => {
  const { manager, world } = setup();
  await manager.start();
  world.resumeSessionError = new Error('Session not found: s-1');
  world.auth = { signedIn: false, kind: null };
  await assert.rejects(manager.resumeSession('s-1', { model: 'auto', systemMessage: '' }), (e) => e.name === 'RuntimeNotRunning');
  assert.equal(manager.state.status, 'signed-out');

  const other = setup();
  await other.manager.start();
  other.world.resumeSessionError = new Error('Session not found: s-1');
  await assert.rejects(other.manager.resumeSession('s-1', { model: 'auto', systemMessage: '' }), /Session not found/);
  assert.equal(other.manager.state.status, 'ready');
});

// ── conversation-delete: deleteSession (design.md Decision 3) ──

test('deleteSession waits while Copilot is starting, then answers the runtime\'s result', async () => {
  const { manager, world } = setup();
  world.holdStart = true;
  void manager.start();
  await flush();
  let result = null;
  const pending = manager.deleteSession('s-1').then((r) => { result = r; });
  await flush();
  assert.equal(result, null, 'still waiting');
  world.created[0].startGate.resolve();
  await pending;
  assert.equal(result, 'deleted');
  assert.deepEqual(world.deleted, ['s-1']);
  world.deleteSessionResult = 'gone';
  assert.equal(await manager.deleteSession('s-2'), 'gone');
});

test('deleteSession: not running throws RuntimeNotRunning; signed out → RuntimeNotRunning; other errors pass on', async () => {
  const missing = setup();
  missing.world.plans.push({ kind: 'missing', reason: 'not found' });
  await missing.manager.start();
  await assert.rejects(missing.manager.deleteSession('s-1'), (e) => e.name === 'RuntimeNotRunning');

  const out = setup();
  await out.manager.start();
  out.world.deleteSessionError = new Error('boom');
  out.world.auth = { signedIn: false, kind: null };
  await assert.rejects(out.manager.deleteSession('s-1'), (e) => e.name === 'RuntimeNotRunning');

  const other = setup();
  await other.manager.start();
  other.world.deleteSessionError = new Error('boom');
  await assert.rejects(other.manager.deleteSession('s-1'), /boom/);
  assert.equal(other.manager.state.status, 'ready');
});

test('beforeStop gets the cause: shutdown() passes "unload", reconnect() and stop() pass "restart"', async () => {
  const causes = [];
  const { manager } = setup({ beforeStop: async (cause) => { causes.push(cause); } });
  await manager.start();
  await manager.reconnect('user');
  await manager.stop();
  await manager.start();
  await manager.shutdown();
  assert.deepEqual(causes, ['restart', 'restart', 'unload']);
});
