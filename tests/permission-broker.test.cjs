// PermissionBroker (tool-permissions, design.md Decision 6): one per session;
// runs the policy, holds the session approvals, opens and resolves requests.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { PermissionBroker } = loadSource('core/permissions/broker.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const feedback = loadSource('core/permissions/feedback.ts');

const quietLog = { error() {}, warn() {}, info() {}, debug() {} };

function makeBroker(options = {}) {
  let now = 1000;
  const broker = new PermissionBroker({
    kind: 'chat',
    rules: new ToolRuleRegistry(),
    log: quietLog,
    now: () => now,
    ...options,
  });
  const events = [];
  broker.subscribe('opened', (e) => events.push(['opened', e]));
  broker.subscribe('resolved', (e) => events.push(['resolved', e]));
  broker.subscribe('covered', (e) => events.push(['covered', e]));
  return { broker, events, advance: (ms) => { now += ms; } };
}

const urlAsk = (requestId, url = 'https://example.com/a') => ({
  requestId, kind: 'url', rawKind: 'url', toolName: 'web_fetch', toolCallId: `call-${requestId}`, url, mainArg: url,
});
const mcpAsk = (requestId, tool = 'get_time') => ({
  requestId, kind: 'mcp', rawKind: 'mcp', toolName: `time-${tool}`, toolCallId: `call-${requestId}`, mcpServer: 'time', mcpTool: tool,
});

test('an ask opens a request with its scope and waits for the answer', async () => {
  const { broker, events } = makeBroker();
  const pending = broker.handle(urlAsk('r1'));
  assert.equal(broker.openCount, 1);
  assert.equal(events.length, 1);
  const [type, opened] = events[0];
  assert.equal(type, 'opened');
  assert.equal(opened.requestId, 'r1');
  assert.equal(opened.ask.requestId, 'r1');
  assert.deepEqual(opened.sessionScope, { type: 'url', host: 'example.com' });
  assert.equal(opened.scopeLabel, 'example.com');
  assert.equal(opened.openedAt, 1000);

  broker.answer('r1', { type: 'allow-once' });
  assert.deepEqual(await pending, { type: 'allow', by: 'user' });
  assert.equal(broker.openCount, 0);
  assert.deepEqual(events[1], ['resolved', { requestId: 'r1', toolCallId: 'call-r1', outcome: 'allowed-once' }]);
});

test('two open requests are answered in either order, each with its own answer', async () => {
  const { broker } = makeBroker();
  const first = broker.handle(mcpAsk('a'));
  const second = broker.handle(mcpAsk('b', 'convert_time'));
  assert.equal(broker.openCount, 2);
  broker.answer('b', { type: 'deny', comment: 'no' });
  assert.equal(broker.openCount, 1);
  broker.answer('a', { type: 'allow-once' });
  assert.deepEqual(await first, { type: 'allow', by: 'user' });
  assert.deepEqual(await second, { type: 'deny', by: 'user', feedback: 'no' });

  const { broker: other } = makeBroker();
  const x = other.handle(mcpAsk('x'));
  const y = other.handle(mcpAsk('y'));
  other.answer('x', { type: 'allow-once' });
  other.answer('y', { type: 'deny' });
  assert.equal((await x).type, 'allow');
  assert.deepEqual(await y, { type: 'deny', by: 'user', feedback: feedback.deniedByUser() });
});

test('a deny without a comment tells the agent the user denied it; with one, the comment', async () => {
  const { broker, events } = makeBroker();
  const p = broker.handle(urlAsk('r1'));
  broker.answer('r1', { type: 'deny', comment: '  use the note instead ' });
  assert.deepEqual(await p, { type: 'deny', by: 'user', feedback: 'use the note instead' });
  assert.deepEqual(events[1][1], {
    requestId: 'r1', toolCallId: 'call-r1', outcome: 'denied-user', comment: 'use the note instead',
  });
  assert.match(feedback.deniedByUser(), /user denied/i);
  assert.equal(feedback.deniedByUser('   '), feedback.deniedByUser());
});

test('a render failure denies on the user\'s behalf', async () => {
  const { broker, events } = makeBroker();
  const p = broker.handle(urlAsk('r1'));
  broker.answer('r1', { type: 'deny', reason: 'render-failed' });
  assert.deepEqual(await p, { type: 'deny', by: 'plugin', feedback: feedback.DENY_OPEN_FEEDBACK['render-failed'] });
  assert.equal(events[1][1].outcome, 'denied-error');
});

test('denyOpen resolves all open requests with the matching feedback', async () => {
  const outcomes = {
    cancelled: 'denied-stopped', 'turn-ended': 'denied-stopped', closed: 'denied-closed', left: 'denied-left', 'render-failed': 'denied-error',
  };
  for (const [reason, outcome] of Object.entries(outcomes)) {
    const { broker, events } = makeBroker();
    const a = broker.handle(urlAsk('a'));
    const b = broker.handle(mcpAsk('b'));
    broker.denyOpen(reason);
    assert.equal(broker.openCount, 0);
    const expected = { type: 'deny', by: 'plugin', feedback: feedback.DENY_OPEN_FEEDBACK[reason] };
    assert.deepEqual(await a, expected, reason);
    assert.deepEqual(await b, expected, reason);
    assert.deepEqual(events.filter(([t]) => t === 'resolved').map(([, e]) => [e.requestId, e.outcome]), [['a', outcome], ['b', outcome]]);
  }
  assert.match(feedback.DENY_OPEN_FEEDBACK.cancelled, /stopped the turn/);
});

test('denyOpen with nothing open does nothing', () => {
  const { broker, events } = makeBroker();
  broker.denyOpen('closed');
  assert.equal(events.length, 0);
});

test('an answer after denyOpen is ignored', async () => {
  const { broker, events } = makeBroker();
  const p = broker.handle(urlAsk('r1'));
  broker.denyOpen('cancelled');
  broker.answer('r1', { type: 'allow-session' });
  assert.equal((await p).type, 'deny');
  assert.equal(events.filter(([t]) => t === 'resolved').length, 1);
  // The scope was not added: the next request still asks.
  broker.handle(urlAsk('r2'));
  assert.equal(broker.openCount, 1);
});

test('after "allow for this session" the next matching request is allowed at once and emits covered with the approval\'s label', async () => {
  const { broker, events, advance } = makeBroker();
  const first = broker.handle(urlAsk('r1'));
  broker.answer('r1', { type: 'allow-session' });
  assert.deepEqual(await first, { type: 'allow', by: 'user' });
  assert.deepEqual(events[1][1], { requestId: 'r1', toolCallId: 'call-r1', outcome: 'allowed-session', scopeLabel: 'example.com' });

  const count = events.length;
  advance(50);
  const ask = urlAsk('r2', 'https://www.example.com/b');
  assert.deepEqual(await broker.handle(ask), { type: 'allow', by: 'session-approval' });
  assert.equal(events.length, count + 1);
  // The label is the approved scope (example.com), not the call's own host.
  assert.deepEqual(events[count], ['covered', { requestId: 'r2', toolCallId: 'call-r2', ask, scopeLabel: 'example.com', at: 1050 }]);
  assert.equal(broker.openCount, 0);
  // Another host still asks.
  broker.handle(urlAsk('r3', 'https://example.org/'));
  assert.equal(broker.openCount, 1);
});

test('"allow for this session" on a request without a scope is allow once and adds nothing', async () => {
  const { broker, events } = makeBroker({ decide: () => ({ type: 'ask' }) });
  const write = (id) => ({ requestId: id, kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'write_note' });
  const p = broker.handle(write('w1'));
  assert.equal(events[0][1].sessionScope, undefined);
  assert.equal(events[0][1].scopeLabel, undefined);
  broker.answer('w1', { type: 'allow-session' });
  assert.deepEqual(await p, { type: 'allow', by: 'user' });
  assert.equal(events[1][1].outcome, 'allowed-once');
  broker.handle(write('w2'));
  assert.equal(broker.openCount, 1);
});

test('a new broker (a new session) has no approvals', async () => {
  const { broker } = makeBroker();
  const p = broker.handle(mcpAsk('r1'));
  broker.answer('r1', { type: 'allow-session' });
  await p;
  const { broker: next } = makeBroker();
  next.handle(mcpAsk('r2'));
  assert.equal(next.openCount, 1);
});

test('allow and deny by the policy resolve at once without an event; a write tool is allowed by its rule like a read tool (ADR 0037)', async () => {
  const rules = new ToolRuleRegistry();
  rules.register({ name: 'read_note', access: 'read' });
  rules.register({ name: 'write_note', access: 'write' });
  const { broker, events } = makeBroker({ rules });
  assert.deepEqual(await broker.handle({ requestId: 'a', kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'read_note' }), { type: 'allow', by: 'rule' });
  assert.deepEqual(await broker.handle({ requestId: 'a2', kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'write_note', args: { path: 'x', new_text: 'secret' } }), { type: 'allow', by: 'rule' });
  assert.deepEqual(await broker.handle({ requestId: 'b', kind: 'shell', rawKind: 'shell', toolName: 'bash' }), {
    type: 'deny', by: 'rule', feedback: feedback.TOOL_NOT_AVAILABLE_FEEDBACK,
  });
  assert.equal(events.length, 0);
});

test('an action broker denies everything with the old feedback', async () => {
  const { broker, events } = makeBroker({ kind: 'action' });
  assert.deepEqual(await broker.handle(urlAsk('r1')), { type: 'deny', by: 'rule', feedback: feedback.TOOL_DENIED_FEEDBACK });
  assert.equal(events.length, 0);
});

test('fails closed when decide throws', async () => {
  const { broker, events } = makeBroker({ decide: () => { throw new Error('boom'); } });
  assert.deepEqual(await broker.handle(urlAsk('r1')), { type: 'deny', by: 'plugin', feedback: feedback.TOOL_NOT_AVAILABLE_FEEDBACK });
  assert.equal(broker.openCount, 0);
  assert.equal(events.length, 0);
});

test('a listener that throws does not break the broker', async () => {
  const { broker } = makeBroker();
  broker.subscribe('opened', () => { throw new Error('listener'); });
  const p = broker.handle(urlAsk('r1'));
  assert.equal(broker.openCount, 1);
  broker.answer('r1', { type: 'allow-once' });
  assert.equal((await p).type, 'allow');
});
