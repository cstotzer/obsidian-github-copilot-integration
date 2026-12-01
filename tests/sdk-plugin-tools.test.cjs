// Plugin tools on the SDK (src/adapters/sdk/plugin-tools.ts; ADR 0022,
// design.md of vault-read-tools, Decision 3): the definition's flags, the
// result mapping and the handler guard.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { toSdkTool, FAILED_INSIDE_FOR_MODEL, FAILED_INSIDE_REASON } = loadSource('adapters/sdk/plugin-tools.ts', { '@microsoft/copilot-sdk': {} });

const params = { type: 'object', properties: { path: { type: 'string' } }, additionalProperties: false };
const tool = (access, handler) => ({ name: `vault_${access}_x`, description: 'desc', parameters: params, access, handler });
const invocation = { sessionId: 's', toolCallId: 'call-1', toolName: 'vault_read_x', arguments: {} };

function log() {
  const { logger, entries } = recordingLogger();
  return { log: logger.forSource('vault-tools'), entries };
}

test('a read tool maps to skipPermission, defer never, idempotent; name, description and parameters as given', () => {
  const def = toSdkTool(tool('read', async () => ({ ok: true, text: '' })), log().log);
  assert.equal(def.name, 'vault_read_x');
  assert.equal(def.description, 'desc');
  assert.deepEqual(def.parameters, params);
  assert.equal(def.skipPermission, true);
  assert.equal(def.defer, 'never');
  assert.equal(def.idempotent, true);
  assert.equal(def.overridesBuiltInTool, undefined, 'never overrides a built-in');
});

test('a write tool has no skipPermission and is not idempotent', () => {
  const def = toSdkTool(tool('write', async () => ({ ok: true, text: '' })), log().log);
  assert.equal('skipPermission' in def, false);
  assert.equal(def.idempotent, false);
  assert.equal(def.defer, 'never');
});

test('success and failure map to resultType, textResultForLlm, error and skipLargeOutputProcessing', async () => {
  const calls = [];
  const ok = toSdkTool(tool('read', async (args, call) => { calls.push([args, call]); return { ok: true, text: 'the text' }; }), log().log);
  assert.deepEqual(await ok.handler({ path: 'a.md' }, invocation), { resultType: 'success', textResultForLlm: 'the text', skipLargeOutputProcessing: true });
  assert.deepEqual(calls, [[{ path: 'a.md' }, { toolCallId: 'call-1' }]]);
  const failed = toSdkTool(tool('read', async () => ({ ok: false, forModel: 'Note not found: `a.md`.', reason: 'not found' })), log().log);
  assert.deepEqual(await failed.handler({}, invocation), {
    resultType: 'failure', textResultForLlm: 'Note not found: `a.md`.', error: 'not found', skipLargeOutputProcessing: true,
  });
});

test('a throwing handler gives the plugin failure and one vault-tools error line with the error', async () => {
  const { log: l, entries } = log();
  const def = toSdkTool(tool('read', async () => { throw new Error('boom'); }), l);
  assert.deepEqual(await def.handler({}, invocation), {
    resultType: 'failure', textResultForLlm: FAILED_INSIDE_FOR_MODEL, error: FAILED_INSIDE_REASON, skipLargeOutputProcessing: true,
  });
  assert.equal(FAILED_INSIDE_FOR_MODEL, 'The tool failed inside the plugin. Tell the user; do not retry.');
  const errors = entries.filter((e) => e.level === 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].source, 'vault-tools');
  assert.match(errors[0].text, /vault_read_x failed inside the plugin/);
  assert.match(errors[0].text, /boom/);
});
