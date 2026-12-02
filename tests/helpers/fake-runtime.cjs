// Fakes for the CopilotRuntime and CliLauncher ports (runtime-manager tests):
// runtimes record their calls, and start/stop can be held open (deferred) so a
// test controls when they end. `live` counts runtimes started and not yet stopped.
// `crash(exit)` makes a runtime's CLI exit on its own (runtime-crash-recovery).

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
    /** getStatus() result, or an Error to throw (runtime-health-checks). */
    status: { version: '1.0.117', protocolVersion: 4 },
    /** getAuthStatus() result, or an Error to throw. */
    auth: { signedIn: true, kind: 'copilot-login', login: 'octo' },
    /** Calls of getAuthStatus(), for "Check again" and the lost sign-in. */
    authCalls: 0,
    /** What launcher.probeVersion() returns. */
    probedVersion: null,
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
        if (world.createSessionError) throw world.createSessionError;
        const session = { runtime: id, options };
        runtime.sessions.push(session);
        return session;
      },
      async resumeSession(sessionId, options) {
        if (world.resumeSessionError) throw world.resumeSessionError;
        const session = { runtime: id, sessionId, options, resumed: true };
        runtime.sessions.push(session);
        return session;
      },
      async deleteSession(sessionId) {
        (world.deleted ??= []).push(sessionId);
        if (world.deleteSessionError) throw world.deleteSessionError;
        return world.deleteSessionResult ?? 'deleted';
      },
      async listModels() {
        if (world.listModelsError) throw world.listModelsError;
        return world.models;
      },
      async getStatus() {
        if (world.status instanceof Error) throw world.status;
        return world.status;
      },
      async getAuthStatus() {
        world.authCalls++;
        const auth = typeof world.auth === 'function' ? world.auth(world.authCalls) : world.auth;
        if (auth instanceof Error) throw auth;
        return auth;
      },
      exitListeners: new Set(),
      onExit(listener) {
        runtime.exitListeners.add(listener);
        return () => runtime.exitListeners.delete(listener);
      },
      /** The CLI exits on its own (runtime-crash-recovery): onExit fires once. */
      crash(exit = {}) {
        if (runtime.status === 'ready' || runtime.status === 'starting') world.live--;
        runtime.status = 'stopped';
        const info = { code: null, signal: 'SIGKILL', lastStderr: [], ...exit };
        for (const listener of [...runtime.exitListeners]) listener(info);
      },
    };
    world.created.push(runtime);
    return runtime;
  }

  /** minCliVersion: null (no minimum check) unless a test sets it. */
  world.factory = { create: createRuntime, minCliVersion: null };
  world.launcher = {
    async prepare() {
      world.prepares++;
      if (world.holdPrepare) await world.holdPrepare.promise;
      return world.plans.length > 0 ? world.plans.shift() : world.defaultPlan;
    },
    async probeVersion() {
      return world.probedVersion;
    },
  };
  return world;
}

module.exports = { fakeRuntimeWorld, deferred };
