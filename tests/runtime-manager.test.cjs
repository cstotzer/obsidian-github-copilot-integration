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

function setup({ settings = { cliPathOverride: false, cliPath: '' }, beforeStop, launchInputs } = {}) {
  const world = fakeRuntimeWorld();
  const timers = fakeTimers();
  let clock = 1000;
  const { logger, entries } = recordingLogger();
  const store = storeWith(settings);
  const order = [];
  const manager = new RuntimeManager({
    launcher: world.launcher,
    factory: world.factory,
    store,
    log: logger.forSource('runtime-connection'),
    beforeStop: beforeStop ?? (async () => { order.push('sessions closed'); }),
    timers,
    now: () => clock,
    launchInputs,
  });
  const states = [];
  manager.subscribe((e) => states.push(e.current.status));
  const lines = (level) => entries.filter((e) => e.source === 'runtime-connection' && (!level || e.level === level)).map((e) => e.text);
  return { world, timers, manager, store, states, entries, lines, order, advance: (ms) => { clock += ms; } };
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
