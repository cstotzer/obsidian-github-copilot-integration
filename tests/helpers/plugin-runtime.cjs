// Gives a test plugin (Object.create(Plugin.prototype)) a real RuntimeManager
// on the fake ports of fake-runtime.cjs, through main.ts's createRuntime(), so
// the plugin's state listener (notices, catalog) runs as in Obsidian.
//   const world = await readyRuntime(plugin, { listModels: async () => [...] });
// `listModels` returns SDK-shaped models ({ id, name, policy }); they are mapped
// like the SDK adapter does. `createSession(options)` replaces the fake's.
const { fakeRuntimeWorld } = require('./fake-runtime.cjs');

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };

function attachRuntime(plugin, { listModels, createSession } = {}) {
  const world = fakeRuntimeWorld();
  const factory = {
    get minCliVersion() { return world.factory.minCliVersion; },
    create() {
      const runtime = world.factory.create();
      if (listModels) {
        runtime.listModels = async () => (await listModels()).map((m) => ({
          id: m.id, name: m.name, disabledByPolicy: m.policy?.state === 'disabled',
        }));
      }
      if (createSession) runtime.createSession = createSession;
      return runtime;
    },
  };
  plugin.runtime = plugin.createRuntime({ launcher: world.launcher, factory });
  return world;
}

/** Attaches a runtime, starts it and waits for the catalog load that follows. */
async function readyRuntime(plugin, overrides) {
  const world = attachRuntime(plugin, overrides);
  await plugin.runtime.start();
  await settle();
  return world;
}

/**
 * A runtime that is simply ready, without the plugin's state listener (no
 * catalog load of its own): for tests that drive the catalog and sessions
 * themselves. `listModels` returns SDK-shaped models; `createSession(options)`.
 */
function stubRuntime({ listModels = async () => [], createSession, state = { status: 'ready', cliPath: '/bin/copilot', foundBy: 'override', since: 0 } } = {}) {
  return {
    state,
    pendingRestart: null,
    waiting: false,
    subscribe: () => () => {},
    beginActivity: () => () => {},
    reconnect: async () => state,
    shutdown: async () => 'none',
    async listModels() {
      return (await listModels()).filter((m) => m.policy?.state !== 'disabled').map(({ id, name }) => ({ id, name }));
    },
    createSession: async (options) => {
      if (!createSession) throw new Error('no sessions in this test');
      return createSession(options);
    },
  };
}

module.exports = { attachRuntime, readyRuntime, stubRuntime, settle };
