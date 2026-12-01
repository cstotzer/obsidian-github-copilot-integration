// The broker reports every denial without a card as `ended`, with who decided
// and why (tool-block-outcomes design.md, Decision 4; ADR 0023).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { PermissionBroker } = loadSource('core/permissions/broker.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const feedback = loadSource('core/permissions/feedback.ts');

const quietLog = { error() {}, warn() {}, info() {}, debug() {} };
const flush = () => new Promise((resolve) => setImmediate(resolve));
const PREFIX = feedback.REFUSAL_PREFIX;

function writeRule(next) {
  return {
    name: 'vault_edit_note',
    access: 'write',
    next,
    async prepare() {
      if (this.next instanceof Error) throw this.next;
      if (typeof this.next === 'function') return this.next();
      return this.next;
    },
    release() {},
  };
}

function makeBroker({ kind = 'chat', rule, decide } = {}) {
  const rules = new ToolRuleRegistry();
  if (rule) rules.register(rule);
  rules.register({ name: 'vault_read_note', access: 'read' });
  const broker = new PermissionBroker({ kind, rules, log: quietLog, now: () => 0, ...(decide ? { decide } : {}) });
  const ended = [];
  const other = [];
  broker.subscribe('ended', (e) => ended.push(e));
  for (const type of ['opened', 'resolved', 'covered']) broker.subscribe(type, (e) => other.push([type, e]));
  return { broker, ended, other };
}

const ask = (kind, toolName, extra = {}) => ({ requestId: 'r1', toolCallId: 'c1', kind, rawKind: kind, toolName, ...extra });
const writeAsk = () => ask('custom-tool', 'vault_edit_note', { args: { path: 'VT/Plan.md' } });

test('a policy rule: excluded, unknown and an editor action are denied by policy', async () => {
  const cases = [
    [{}, ask('shell', 'bash'), 'excluded', 'not allowed: excluded tool', feedback.TOOL_NOT_AVAILABLE_FEEDBACK],
    [{}, ask('custom-tool', 'not_ours'), 'unknown', 'not allowed: unknown request', feedback.TOOL_NOT_AVAILABLE_FEEDBACK],
    [{ kind: 'action' }, ask('url', 'web_fetch'), 'action-session', 'not allowed: editor action', feedback.TOOL_DENIED_FEEDBACK],
  ];
  for (const [opts, a, reasonCode, reason, detail] of cases) {
    const { broker, ended } = makeBroker(opts);
    await broker.handle(a);
    assert.deepEqual(ended, [{ requestId: 'r1', toolCallId: 'c1', kind: a.kind, ending: 'denied-policy', reasonCode, reason, detail }]);
  }
});

test('a refused write: refused, "refused: <reason>", the prefix added when missing and not doubled', async () => {
  for (const [reason, expected] of [['old text found 2 times', 'refused: old text found 2 times'], ['refused: config', 'refused: config']]) {
    const { broker, ended, other } = makeBroker({ rule: writeRule({ type: 'refused', feedback: 'old_text occurs 2 times.', reason }) });
    await broker.handle(writeAsk());
    assert.deepEqual(ended, [{
      requestId: 'r1', toolCallId: 'c1', kind: 'custom-tool', ending: 'refused', reasonCode: 'refused', reason: expected,
      detail: `${PREFIX}old_text occurs 2 times.`,
    }]);
    assert.deepEqual(other, [], 'no card');
  }
});

test('plugin failures: deciding threw, prepare threw, no tool call id: failed inside the plugin', async () => {
  const threw = makeBroker({ decide: () => { throw new Error('boom'); } });
  await threw.broker.handle(ask('url', 'web_fetch'));
  assert.deepEqual(threw.ended, [{ requestId: 'r1', toolCallId: 'c1', kind: 'url', ending: 'failed', reasonCode: 'plugin-error', reason: 'failed inside the plugin', detail: feedback.TOOL_NOT_AVAILABLE_FEEDBACK }]);

  const prepare = makeBroker({ rule: writeRule(new Error('disk')) });
  await prepare.broker.handle(writeAsk());
  assert.deepEqual(prepare.ended.map((e) => [e.ending, e.reasonCode, e.reason, e.detail]), [['failed', 'plugin-error', 'failed inside the plugin', feedback.PREPARE_FAILED_FEEDBACK]]);

  const noId = makeBroker({ rule: writeRule({ type: 'planned', preview: { path: 'a', before: 'x', after: 'y' } }) });
  const { toolCallId, ...withoutId } = writeAsk();
  void toolCallId;
  await noId.broker.handle(withoutId);
  assert.equal(noId.ended.length, 1);
  assert.equal(noId.ended[0].ending, 'failed');
  assert.equal('toolCallId' in noId.ended[0], false);
});

test('a denyOpen while the write is prepared: cancelled, with the reason of that denyOpen', async () => {
  const cases = [
    ['cancelled', 'cancelled: turn stopped'],
    ['turn-ended', 'cancelled: turn stopped'],
    ['closed', 'cancelled: chat closed'],
    ['left', 'cancelled: conversation switched'],
  ];
  for (const [denyReason, reason] of cases) {
    let release;
    const gate = new Promise((r) => { release = r; });
    const { broker, ended, other } = makeBroker({ rule: writeRule(async () => { await gate; return { type: 'planned', preview: { path: 'a', before: 'x', after: 'y' } }; }) });
    const pending = broker.handle(writeAsk());
    await flush();
    broker.denyOpen(denyReason);
    release();
    await pending;
    assert.equal(ended.length, 1, denyReason);
    assert.deepEqual([ended[0].ending, ended[0].reasonCode, ended[0].reason], ['cancelled', denyReason, reason]);
    assert.ok(ended[0].detail);
    assert.deepEqual(other, [], 'no card');
  }
});

test('the hook\'s denial (the hook threw): failed inside the plugin, hook-error, with the tool call id; an allow emits nothing', () => {
  const { broker, ended } = makeBroker();
  broker.noteHookDecision('report_intent', 'allow', 'c0');
  assert.deepEqual(ended, []);
  broker.noteHookDecision('task', 'deny', 'c1');
  assert.equal(ended.length, 1);
  assert.deepEqual({ ...ended[0], detail: undefined }, { toolCallId: 'c1', kind: 'hook', ending: 'failed', reasonCode: 'hook-error', reason: 'failed inside the plugin', detail: undefined });
});

test('no ended event for an allow, a covered call or a card (open, answered or denied by denyOpen)', async () => {
  const { broker, ended } = makeBroker();
  await broker.handle(ask('custom-tool', 'vault_read_note'));
  const pending = broker.handle(ask('url', 'web_fetch', { url: 'https://example.com/a' }));
  broker.answer('r1', { type: 'allow-session' });
  await pending;
  await broker.handle({ ...ask('url', 'web_fetch', { url: 'https://example.com/b' }), requestId: 'r2', toolCallId: 'c2' });
  const denied = broker.handle({ ...ask('mcp', 'time-get', { mcpServer: 'time', mcpTool: 'get' }), requestId: 'r3', toolCallId: 'c3' });
  broker.answer('r3', { type: 'deny', comment: 'no' });
  await denied;
  const open = broker.handle({ ...ask('mcp', 'time-get', { mcpServer: 'time', mcpTool: 'get' }), requestId: 'r4', toolCallId: 'c4' });
  broker.denyOpen('cancelled');
  await open;
  assert.deepEqual(ended, []);
});
