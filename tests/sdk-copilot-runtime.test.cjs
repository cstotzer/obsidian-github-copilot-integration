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
  async start() { this.calls.push('start'); if (CopilotClient.startError) throw CopilotClient.startError; }
  async stop() { this.calls.push('stop'); }
  async forceStop() { this.calls.push('forceStop'); }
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
  for (const [config, model, content] of [[created.config, 'auto', 'sys'], [resumed.config, 'gpt', 'sys2']]) {
    assert.equal(config.model, model);
    assert.equal(config.permissions.onRequest, sessionPolicy.denyAllTools);
    assert.equal(config.workingDirectory, '/state/copilot-agents/workspace');
    assert.deepEqual(config.events, { streaming: true, includeSubAgentStreamingEvents: false });
    assert.deepEqual(config.systemMessage, { content });
  }
  assert.equal(resumed.id, 's-1');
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
