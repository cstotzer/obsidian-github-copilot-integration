// decide() (tool-permissions, design.md Decision 3): one test per row of the
// policy table for chat sessions, plus session approvals and action sessions.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { decide } = loadSource('core/permissions/policy.ts');
const { SessionApprovals } = loadSource('core/permissions/approvals.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const { TOOL_DENIED_FEEDBACK, TOOL_NOT_AVAILABLE_FEEDBACK } = loadSource('core/permissions/feedback.ts');

function context(kind = 'chat') {
  const rules = new ToolRuleRegistry();
  rules.register({ name: 'read_note', access: 'read' });
  rules.register({ name: 'write_note', access: 'write' });
  return { kind, rules, approvals: new SessionApprovals() };
}

const ask = (kind, extra = {}) => ({ requestId: 'r1', kind, rawKind: kind, toolName: 'tool', ...extra });
const url = ask('url', { toolName: 'web_fetch', url: 'https://example.com/a', mainArg: 'https://example.com/a' });
const mcp = (extra = {}) => ask('mcp', { toolName: 'time-get_time', mcpServer: 'time', mcpTool: 'get_time', ...extra });
const task = ask('hook', { toolName: 'task' });

test('url asks with the host as session scope', () => {
  assert.deepEqual(decide(url, context()), { type: 'ask', sessionScope: { type: 'url', host: 'example.com' } });
});

test('mcp asks with server and tool as session scope', () => {
  assert.deepEqual(decide(mcp(), context()), {
    type: 'ask', sessionScope: { type: 'mcp', server: 'time', tool: 'get_time' },
  });
});

test('an MCP tool with readOnlyHint still asks', () => {
  assert.equal(decide(mcp({ readOnlyHint: true }), context()).type, 'ask');
});

test('hook for task asks with the sub-agent scope', () => {
  assert.deepEqual(decide(task, context()), { type: 'ask', sessionScope: { type: 'subagent' } });
});

test('hook for another tool is denied by rule as unknown', () => {
  assert.deepEqual(decide(ask('hook', { toolName: 'bash' }), context()), {
    type: 'deny', by: 'rule', reason: 'unknown', feedback: TOOL_NOT_AVAILABLE_FEEDBACK,
  });
});

test('a custom tool with a read rule is allowed by rule', () => {
  assert.deepEqual(decide(ask('custom-tool', { toolName: 'read_note' }), context()), { type: 'allow', by: 'rule' });
});

test('a custom tool with a write rule is allowed by rule in a chat, like a read tool (ADR 0037), with no session scope', () => {
  const outcome = decide(ask('custom-tool', { toolName: 'write_note' }), context());
  assert.deepEqual(outcome, { type: 'allow', by: 'rule' });
  assert.equal('sessionScope' in outcome, false);
});

test('a custom tool with a write rule is denied in an action session', () => {
  assert.deepEqual(decide(ask('custom-tool', { toolName: 'write_note' }), context('action')), {
    type: 'deny', by: 'rule', reason: 'action-session', feedback: TOOL_DENIED_FEEDBACK,
  });
});

test('a custom tool without a rule is denied as unknown', () => {
  assert.deepEqual(decide(ask('custom-tool', { toolName: 'someone_elses_tool' }), context()), {
    type: 'deny', by: 'rule', reason: 'unknown', feedback: TOOL_NOT_AVAILABLE_FEEDBACK,
  });
});

test('shell, read, write and memory are denied as excluded', () => {
  for (const kind of ['shell', 'read', 'write', 'memory']) {
    assert.deepEqual(decide(ask(kind), context()), {
      type: 'deny', by: 'rule', reason: 'excluded', feedback: TOOL_NOT_AVAILABLE_FEEDBACK,
    }, kind);
  }
});

test('workflow and extension kinds are denied as excluded', () => {
  for (const rawKind of ['workflow', 'extension-management', 'extension-launch', 'extension-env-access']) {
    assert.deepEqual(decide(ask('other', { rawKind }), context()), {
      type: 'deny', by: 'rule', reason: 'excluded', feedback: TOOL_NOT_AVAILABLE_FEEDBACK,
    }, rawKind);
  }
});

test('an unknown rawKind is denied as unknown', () => {
  assert.deepEqual(decide(ask('other', { rawKind: 'teleport' }), context()), {
    type: 'deny', by: 'rule', reason: 'unknown', feedback: TOOL_NOT_AVAILABLE_FEEDBACK,
  });
});

test('a request a session approval covers is allowed by session approval', () => {
  const ctx = context();
  ctx.approvals.add({ type: 'url', host: 'example.com' });
  ctx.approvals.add({ type: 'mcp', server: 'time', tool: 'get_time' });
  ctx.approvals.add({ type: 'subagent' });
  assert.deepEqual(decide(url, ctx), { type: 'allow', by: 'session-approval' });
  assert.deepEqual(decide(mcp(), ctx), { type: 'allow', by: 'session-approval' });
  assert.deepEqual(decide(task, ctx), { type: 'allow', by: 'session-approval' });
});

test('a request a session approval does not cover asks', () => {
  const ctx = context();
  ctx.approvals.add({ type: 'url', host: 'example.org' });
  ctx.approvals.add({ type: 'mcp', server: 'time', tool: 'convert_time' });
  assert.equal(decide(url, ctx).type, 'ask');
  assert.equal(decide(mcp(), ctx).type, 'ask');
  assert.equal(decide(task, ctx).type, 'ask');
});

test('a session approval never covers a write: it is allowed by rule', () => {
  const ctx = context();
  ctx.approvals.add({ type: 'subagent' });
  ctx.approvals.add({ type: 'url', host: 'example.com' });
  assert.deepEqual(decide(ask('custom-tool', { toolName: 'write_note', url: 'https://example.com' }), ctx), { type: 'allow', by: 'rule' });
});

test('an action session denies every kind with the old feedback', () => {
  const ctx = context('action');
  ctx.approvals.add({ type: 'subagent' });
  const asks = [url, mcp(), task, ask('custom-tool', { toolName: 'read_note' }), ask('shell'), ask('other', { rawKind: 'x' })];
  for (const a of asks) {
    assert.deepEqual(decide(a, ctx), {
      type: 'deny', by: 'rule', reason: 'action-session', feedback: TOOL_DENIED_FEEDBACK,
    }, a.kind);
  }
});

test('vault-read-tools: a request for a registered vault read tool is allowed by rule (spec "Plugin read tools run without a card")', () => {
  const { VaultTools } = loadSource('core/vault-tools/service.ts');
  const quiet = { error() {}, warn() {}, info() {}, debug() {} };
  const rules = new ToolRuleRegistry();
  new VaultTools({ port: {}, log: quiet, settings: () => ({ vaultWriteToolsEnabled: true, vaultToolsFolders: [] }) }).registerRules(rules);
  const request = ask('custom-tool', { toolName: 'vault_read_note' });
  assert.deepEqual(decide(request, { kind: 'chat', rules, approvals: new SessionApprovals() }), { type: 'allow', by: 'rule' });
});
