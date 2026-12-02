// The broker prepares a plugin write before its card (tool-permissions;
// vault-write-tools design.md, Decisions 3, 4 and 8, tasks 3.2 and 3.3).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');

const { PermissionBroker } = loadSource('core/permissions/broker.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const { TOOL_NOT_AVAILABLE_FEEDBACK } = loadSource('core/permissions/feedback.ts');
const { VaultTools } = loadSource('core/vault-tools/service.ts');

const PREFIX = 'Not a user decision: the plugin refused this call because ';
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** A write rule whose prepare is scripted per call; records prepares and releases. */
function fakeWriteRule(name = 'vault_edit_note') {
  const rule = {
    name,
    access: 'write',
    prepared: [],
    released: [],
    next: { type: 'planned', preview: { path: 'VT/Plan.md', before: 'a', after: 'b' } },
    describe: (args) => ({ mainArg: args?.path }),
    async prepare(args, ctx) {
      rule.prepared.push(ctx.toolCallId);
      if (rule.next instanceof Error) throw rule.next;
      return rule.next;
    },
    release(id) { rule.released.push(id); },
  };
  return rule;
}

function makeBroker(rule = fakeWriteRule()) {
  const rules = new ToolRuleRegistry();
  rules.register(rule);
  const { logger, entries } = recordingLogger();
  const broker = new PermissionBroker({ kind: 'chat', rules, log: logger.forSource('tool-permissions'), now: () => 0 });
  const events = [];
  broker.subscribe('opened', (e) => events.push(['opened', e]));
  broker.subscribe('resolved', (e) => events.push(['resolved', e]));
  return { broker, rule, rules, events, entries, logText: () => entries.map((e) => `${e.level} ${e.text}`).join('\n') };
}

const writeAsk = (id, extra = {}) => ({
  requestId: `r-${id}`, kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'vault_edit_note', toolCallId: id,
  args: { path: 'VT/Plan.md', old_text: 'secret old', new_text: 'secret new' }, mainArg: 'VT/Plan.md', ...extra,
});

test('planned: the card opens with the preview and no session scope', async () => {
  const { broker, events, rule } = makeBroker();
  const pending = broker.handle(writeAsk('c1'));
  await flush();
  assert.deepEqual(rule.prepared, ['c1']);
  const [type, opened] = events[0];
  assert.equal(type, 'opened');
  assert.deepEqual(opened.ask.preview, { path: 'VT/Plan.md', before: 'a', after: 'b' });
  assert.equal(opened.sessionScope, undefined);
  assert.equal(opened.scopeLabel, undefined);
  broker.answer('r-c1', { type: 'allow-once' });
  assert.deepEqual(await pending, { type: 'allow', by: 'user' });
  assert.deepEqual(rule.released, [], 'allowed once: the handler takes the plan');
});

test('refused: denied by rule without a card; the feedback starts "Not a user decision"', async () => {
  const { broker, events, rule, logText } = makeBroker();
  rule.next = { type: 'refused', feedback: `${PREFIX}old_text occurs 2 times in \`VT/Plan.md\`.`, reason: 'old text found 2 times' };
  const result = await broker.handle(writeAsk('c1'));
  assert.deepEqual(result, { type: 'deny', by: 'rule', feedback: `${PREFIX}old_text occurs 2 times in \`VT/Plan.md\`.` });
  assert.equal(events.length, 0);
  assert.match(logText(), /info Decision: custom-tool vault_edit_note → denied by rule \(refused\) after 0 ms$/m);
  assert.ok(!/VT\/Plan|occurs/.test(logText().split('\n').filter((l) => l.startsWith('info')).join('\n')), 'neither path nor reason in the decision line');
});

test('refused without the prefix: the broker adds it', async () => {
  const { broker, rule } = makeBroker();
  rule.next = { type: 'refused', feedback: 'something is off.', reason: 'x' };
  const result = await broker.handle(writeAsk('c1'));
  assert.equal(result.feedback, `${PREFIX}something is off.`);
});

test('a throwing prepare: denied by plugin, error line, no card', async () => {
  const { broker, events, rule, entries } = makeBroker();
  rule.next = new Error('disk gone');
  const result = await broker.handle(writeAsk('c1'));
  assert.equal(result.type, 'deny');
  assert.equal(result.by, 'plugin');
  assert.ok(result.feedback.startsWith(PREFIX), result.feedback);
  assert.notEqual(result.feedback, TOOL_NOT_AVAILABLE_FEEDBACK);
  assert.equal(events.length, 0);
  const error = entries.find((e) => e.level === 'error');
  assert.match(error.text, /^Preparing vault_edit_note failed, denied/);
  assert.match(error.text, /disk gone/);
  assert.ok(entries.some((e) => e.level === 'info' && /denied by plugin \(prepare failed\)/.test(e.text)));
});

test('no toolCallId: denied by plugin without calling prepare', async () => {
  const { broker, rule, entries } = makeBroker();
  const ask = writeAsk('c1');
  delete ask.toolCallId;
  const result = await broker.handle(ask);
  assert.equal(result.by, 'plugin');
  assert.deepEqual(rule.prepared, []);
  assert.ok(entries.some((e) => e.level === 'error' && /Preparing vault_edit_note failed, denied/.test(e.text)));
});

test('a read rule and a tool without a rule are not prepared', async () => {
  const { broker, rules, rule } = makeBroker();
  rules.register({ name: 'vault_read_note', access: 'read', prepare: async () => { throw new Error('never'); } });
  assert.deepEqual(await broker.handle({ ...writeAsk('c1'), toolName: 'vault_read_note' }), { type: 'allow', by: 'rule' });
  assert.equal((await broker.handle({ ...writeAsk('c2'), toolName: 'other_tool' })).type, 'deny');
  assert.deepEqual(rule.prepared, []);
});

// ── Cleanup (design.md Decision 3, one test per row) ──

test('cleanup: a user deny releases that plan', async () => {
  const { broker, rule } = makeBroker();
  const pending = broker.handle(writeAsk('c1'));
  await flush();
  broker.answer('r-c1', { type: 'deny', comment: 'keep it' });
  await pending;
  assert.deepEqual(rule.released, ['c1']);
});

test('cleanup: a render failure releases that plan', async () => {
  const { broker, rule } = makeBroker();
  const pending = broker.handle(writeAsk('c1'));
  await flush();
  broker.answer('r-c1', { type: 'deny', reason: 'render-failed' });
  await pending;
  assert.deepEqual(rule.released, ['c1']);
});

for (const reason of ['cancelled', 'turn-ended', 'left', 'closed']) {
  test(`cleanup: denyOpen('${reason}') releases every prepared plan, also one allowed but not yet run`, async () => {
    const { broker, rule } = makeBroker();
    const allowed = broker.handle(writeAsk('c1'));
    const open = broker.handle(writeAsk('c2'));
    await flush();
    broker.answer('r-c1', { type: 'allow-once' });
    await allowed;
    broker.denyOpen(reason);
    await open;
    assert.deepEqual(rule.released.sort(), ['c1', 'c2']);
    broker.denyOpen(reason);
    assert.equal(rule.released.length, 2, 'released once');
  });
}

test('cleanup: a denyOpen while prepare is still running releases the plan when it arrives, and opens no card', async () => {
  const { broker, rule, events } = makeBroker();
  let finish;
  rule.prepare = (args, ctx) => { rule.prepared.push(ctx.toolCallId); return new Promise((resolve) => { finish = resolve; }); };
  const pending = broker.handle(writeAsk('c1'));
  await flush();
  broker.denyOpen('cancelled');
  const releasedBefore = rule.released.length;
  finish({ type: 'planned', preview: { path: 'p.md', before: 'a', after: 'b' } });
  const result = await pending;
  assert.equal(result.type, 'deny');
  assert.equal(events.length, 0);
  assert.equal(rule.released.length, releasedBefore + 1, 'released again once the late plan is kept');
  assert.equal(rule.released.at(-1), 'c1');
});

// ── With the real vault tools ──

function realSetup() {
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'Status: draft\n' } });
  const { logger } = recordingLogger();
  const tools = new VaultTools({ port: vault, log: logger.forSource('vault-tools'), settings: () => ({ vaultWriteToolsEnabled: true, vaultToolsFolders: [] }) });
  const rules = new ToolRuleRegistry();
  tools.registerRules(rules);
  const broker = new PermissionBroker({ kind: 'chat', rules, log: logger.forSource('tool-permissions'), now: () => 0 });
  const handler = tools.tools().find((t) => t.name === 'vault_edit_note').handler;
  const args = { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: final' };
  return { vault, tools, broker, handler, args };
}

test('real tools: a cancel after Allow once releases the plan, so a late handler writes nothing', async () => {
  const { vault, tools, broker, handler, args } = realSetup();
  const pending = broker.handle(writeAsk('c1', { args }));
  await flush();
  broker.answer('r-c1', { type: 'allow-once' });
  await pending;
  broker.denyOpen('cancelled');
  assert.equal(tools.pendingWrites, 0);
  const result = await handler(args, { toolCallId: 'c1' });
  assert.equal(result.reason, 'refused: no approved change');
  assert.equal(vault.textOf('VT/Plan.md'), 'Status: draft\n');
});

test('real tools: Allow once, then the handler takes the plan; the turn end has nothing left to release', async () => {
  const { vault, tools, broker, handler, args } = realSetup();
  const pending = broker.handle(writeAsk('c1', { args }));
  await flush();
  broker.answer('r-c1', { type: 'allow-once' });
  await pending;
  assert.equal((await handler(args, { toolCallId: 'c1' })).ok, true);
  assert.equal(tools.pendingWrites, 0);
  broker.denyOpen('turn-ended');
  assert.equal(vault.textOf('VT/Plan.md'), 'Status: final\n');
});

// ── Arguments at debug (task 3.3) ──

test('debug: a plugin tool\'s arguments are not logged; an MCP tool\'s still are, redacted', async () => {
  const { broker, entries } = makeBroker();
  const pending = broker.handle(writeAsk('c1'));
  await flush();
  broker.denyOpen('closed');
  await pending;
  const mcp = broker.handle({ requestId: 'm1', kind: 'mcp', rawKind: 'mcp', toolName: 'time-get_time', mcpServer: 'time', args: { zone: 'Europe/Zurich' } });
  broker.denyOpen('closed');
  await mcp;
  const debug = entries.filter((e) => e.level === 'debug').map((e) => e.text);
  assert.ok(debug.includes('Arguments: custom-tool vault_edit_note [plugin tool: not logged]'), debug.join('\n'));
  assert.ok(debug.some((t) => t.startsWith('Arguments: mcp time-get_time [time] ') && t.includes('Europe/Zurich')));
  assert.ok(!entries.some((e) => e.text.includes('secret')));
});

test('debug: a sub-agent start\'s arguments log the prompt and description as lengths, as chat-session does', async () => {
  const { broker, entries } = makeBroker();
  const pending = broker.handle({
    requestId: 'h1', kind: 'hook', rawKind: 'hook', toolName: 'task', toolCallId: 't1',
    args: { agent_type: 'general-purpose', name: 'status-edit', description: 'Edit Status: final', prompt: "Change 'Status: final' to 'Status: draft' in VT/Plan.md", mode: 'sync' },
  });
  broker.denyOpen('closed');
  await pending;
  const line = entries.find((e) => e.level === 'debug' && e.text.startsWith('Arguments: hook task')).text;
  assert.match(line, /"agent_type":"general-purpose"/);
  assert.match(line, /"name":"status-edit"/);
  assert.match(line, /"prompt":"\[sub-agent prompt: 55 characters\]"/);
  assert.match(line, /"description":"\[18 characters\]"/);
  assert.ok(!line.includes('Status'), line);
});
