// Fakes for the CopilotRuntime and CliLauncher ports (runtime-manager tests):
// runtimes record their calls, and start/stop can be held open (deferred) so a
// test controls when they end. `live` counts runtimes started and not yet stopped.

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function fakeRuntimeWorld() {
  const world = {
    created: [],
    live: 0,
    maxLive: 0,
    calls: [],
    /** Set to hold the next starts or stops open; each entry is used once. */
    holdStart: false,
    holdStop: false,
    startError: null,
    stopError: null,
    models: [{ id: 'auto', name: 'Auto', disabledByPolicy: false }],
    plans: [],
    /** Plan the launcher returns when `plans` is empty. */
    defaultPlan: {
      kind: 'launch',
      foundBy: 'known location',
      launch: { cliPath: '/bin/copilot', env: {}, workingDirectory: '/ws', logLevel: 'info' },
    },
    prepares: 0,
  };

  function createRuntime() {
    const id = world.created.length + 1;
    const runtime = {
      id,
      status: 'idle',
      sessions: [],
      startGate: world.holdStart ? deferred() : null,
      stopGate: world.holdStop ? deferred() : null,
      async start(launch) {
        world.calls.push(`start ${id}`);
        runtime.launch = launch;
        runtime.status = 'starting';
        world.live++;
        world.maxLive = Math.max(world.maxLive, world.live);
        if (runtime.startGate) await runtime.startGate.promise;
        if (world.startError) {
          world.live--;
          runtime.status = 'failed';
          throw world.startError;
        }
        runtime.status = 'ready';
      },
      async stop() {
        world.calls.push(`stop ${id}`);
        if (runtime.stopGate) await runtime.stopGate.promise;
        if (world.stopError) throw world.stopError;
        if (runtime.status !== 'stopped') world.live--;
        runtime.status = 'stopped';
      },
      async forceStop() {
        world.calls.push(`forceStop ${id}`);
        if (runtime.status === 'ready' || runtime.status === 'starting') world.live--;
        runtime.status = 'stopped';
      },
      async createSession(options) {
        const session = { runtime: id, options };
        runtime.sessions.push(session);
        return session;
      },
      async resumeSession(sessionId, options) {
        return { runtime: id, sessionId, options };
      },
      async listModels() {
        return world.models;
      },
      onExit() { return () => {}; },
    };
    world.created.push(runtime);
    return runtime;
  }

  world.factory = { create: createRuntime };
  world.launcher = {
    async prepare() {
      world.prepares++;
      return world.plans.length > 0 ? world.plans.shift() : world.defaultPlan;
    },
  };
  return world;
}

module.exports = { fakeRuntimeWorld, deferred };
