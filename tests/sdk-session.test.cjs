// The SDK adapter's session (chat-transcript, design.md Decisions 2 and 8):
// mapSessionEvent() on the recorded, redacted fixtures, SdkSession's dropped
// events and their debug line, and the experimental todo read.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { mapSessionEvent, SdkSession, readTodoRows } = loadSource('adapters/sdk/session.ts');
const fixture = (name) => require(`./fixtures/turn-events/${name}.json`);

/** The mapped types, with `@sub` for sub-agent events, activity left out and repeats collapsed. */
function shape(events) {
  const seq = [];
  for (const e of events) {
    const m = mapSessionEvent(e);
    if (!m) continue;
    const t = m.type + (m.agentId ? '@sub' : '');
    if (seq[seq.length - 1] !== t) seq.push(t);
  }
  return seq.join(' ');
}

const mapped = (events) => events.map((e) => mapSessionEvent(e)).filter(Boolean);

test('denied tool: text, the denied call with code "denied", then text, in order', () => {
  const f = fixture('denied-tool');
  assert.equal(shape(f.events),
    'user-turn step-start context reasoning-delta message-start message-delta usage message reasoning tool-start tool-complete '
    + 'step-start context message-start message-delta usage message idle');
  const events = mapped(f.events);
  const start = events.find((e) => e.type === 'tool-start');
  assert.equal(start.toolName, 'view');
  assert.equal(start.title, 'Viewing file');
  assert.deepEqual(Object.keys(start.arguments), ['path']);
  const complete = events.find((e) => e.type === 'tool-complete');
  assert.equal(complete.toolCallId, start.toolCallId);
  assert.equal(complete.success, false);
  assert.equal(complete.errorCode, 'denied');
  assert.match(complete.errorMessage, /Tools are not available in this Obsidian plugin/);
  const context = events.find((e) => e.type === 'context');
  assert.ok(context.currentTokens > 0 && context.tokenLimit > context.currentTokens);
});

test('every mapped event has a time from the CLI\'s timestamp', () => {
  const f = fixture('denied-tool');
  for (const [i, e] of f.events.entries()) {
    const m = mapSessionEvent(e, () => -1);
    if (m) assert.equal(m.at, Date.parse(e.timestamp), `event ${i} (${e.type})`);
  }
});

test('sub-agent: the task call, the sub-agent\'s own events with agentId, its end, then the task result', () => {
  const f = fixture('subagent');
  assert.equal(shape(f.events),
    'user-turn step-start context usage message tool-start subagent-start step-start@sub context@sub usage@sub message@sub '
    + 'subagent-end tool-complete step-start context message-start message-delta usage message idle');
  const events = mapped(f.events);
  const task = events.find((e) => e.type === 'tool-start');
  assert.equal(task.toolName, 'task');
  const started = events.find((e) => e.type === 'subagent-start');
  assert.equal(started.toolCallId, task.toolCallId);
  assert.equal(started.agentId, undefined, 'the start belongs where its task call is');
  assert.equal(started.name, 'general-purpose');
  assert.equal(started.displayName, 'prime-lister');
  const own = events.filter((e) => e.agentId === started.childAgentId);
  assert.ok(own.some((e) => e.type === 'message'), 'the sub-agent\'s message carries its agentId');
  const ended = events.find((e) => e.type === 'subagent-end');
  assert.equal(ended.outcome, 'completed');
  assert.equal(ended.toolCallId, task.toolCallId);
  assert.equal(ended.agentId, undefined);
});

test('todos: sql tool calls and todos-changed; reasoning: reasoning deltas and the full reasoning', () => {
  const todos = mapped(fixture('todos').events);
  assert.ok(todos.filter((e) => e.type === 'todos-changed').length >= 3);
  assert.ok(todos.filter((e) => e.type === 'tool-start').every((e) => e.toolName === 'sql'));
  assert.ok(todos.some((e) => e.type === 'intent'), 'intent is mapped (empty text in the probe)');

  const reasoning = mapped(fixture('reasoning').events);
  const deltas = reasoning.filter((e) => e.type === 'reasoning-delta');
  assert.ok(deltas.length > 10);
  const full = reasoning.find((e) => e.type === 'reasoning');
  assert.equal(full.reasoningId, deltas[0].reasoningId);
  assert.equal(full.content.length, deltas.reduce((n, d) => n + d.delta.length, 0));
});

test('question without a handler: no question event, the turn ends with idle', () => {
  const events = mapped(fixture('question').events);
  assert.equal(events[events.length - 1].type, 'idle');
  assert.ok(!fixture('question').events.some((e) => e.type === 'user_input.requested'));
});

test('model.*, streaming_delta and permission events are not mapped', () => {
  for (const type of ['model.telemetry', 'assistant.streaming_delta', 'assistant.tool_call_delta', 'permission.requested', 'permission.completed', 'user_input.requested', 'assistant.turn_end', 'session.mcp_servers_loaded']) {
    assert.equal(mapSessionEvent({ type, data: {} }), null, type);
  }
});

test('a sub-agent\'s session.idle, session.error and todos_changed are not mapped', () => {
  for (const type of ['session.idle', 'session.error', 'session.todos_changed']) {
    assert.equal(mapSessionEvent({ type, data: { message: 'x' }, agentId: 'child' }), null, type);
  }
});

test('MCP tool: the display name is the server; the shell command is read from shellToolInfo', () => {
  const mcp = mapSessionEvent({ type: 'tool.execution_start', data: { toolCallId: 'a', toolName: 'search', mcpServerName: 'kb', mcpServerDisplayName: 'Knowledge base', mcpToolName: 'search' } });
  assert.equal(mcp.mcpServer, 'Knowledge base');
  const shell = mapSessionEvent({ type: 'tool.execution_start', data: { toolCallId: 'b', toolName: 'bash', arguments: { command: 'ls' }, shellToolInfo: { displayCommand: 'ls -la', hasWriteFileRedirection: false, possiblePaths: [] } } });
  assert.equal(shell.command, 'ls -la');
});

test('SdkSession: a dropped type arrives as activity, and is logged once per type at debug', () => {
  const { logger, entries } = recordingLogger();
  const handlers = [];
  const sdk = { on: (h) => { handlers.push(h); return () => {}; }, send: async () => 'id', abort: async () => {}, disconnect: async () => {}, rpc: { plan: { readSqlTodosWithDependencies: async () => ({ rows: [] }) } } };
  const session = new SdkSession(sdk, logger.forSource('chat-session'), () => 42);
  const got = [];
  session.on((e) => got.push(e));
  handlers[0]({ type: 'model.telemetry', data: {} });
  handlers[0]({ type: 'model.telemetry', data: {} });
  handlers[0]({ type: 'session.idle', data: {} });
  assert.deepEqual(got, [{ type: 'activity', at: 42 }, { type: 'activity', at: 42 }, { type: 'idle', at: 42 }]);
  const lines = entries.filter((e) => e.text.startsWith('Dropped SDK event type'));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].level, 'debug');
  assert.equal(lines[0].source, 'chat-session');
  assert.match(lines[0].text, /model\.telemetry/);
});

test('readTodos: rows are read; an unknown status is pending; a bad shape or a failing call is TodosUnavailable', async () => {
  const f = fixture('todos');
  assert.deepEqual(readTodoRows(f.todos).map((t) => [t.id, t.status]), f.todos.rows.map((r) => [r.id, r.status]));
  assert.equal(readTodoRows({ rows: [{ id: 'a', title: 'A', status: 'blocked' }] })[0].status, 'pending');
  assert.throws(() => readTodoRows({ items: [] }), (e) => e.name === 'TodosUnavailable' && /keys: items/.test(e.message));
  assert.throws(() => readTodoRows({ rows: [{ title: 'no id' }] }), { name: 'TodosUnavailable' });

  const { logger } = recordingLogger();
  const failing = new SdkSession({ on: () => () => {}, send: async () => 0, abort: async () => {}, disconnect: async () => {},
    rpc: { plan: { readSqlTodosWithDependencies: async () => { throw new Error('Unhandled method session.plan.readSqlTodosWithDependencies'); } } } },
  logger.forSource('chat-session'));
  await assert.rejects(failing.readTodos(), { name: 'TodosUnavailable' });
});

// ── Endings (tool-block-outcomes design.md, Decision 4) ──

const { PermissionBroker } = loadSource('core/permissions/broker.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const { EndingsSink } = loadSource('adapters/sdk/plugin-tools.ts', { '@microsoft/copilot-sdk': {} });

function endingSession() {
  const { logger } = recordingLogger();
  const log = logger.forSource('chat-session');
  const sdk = { on: () => () => {}, send: async () => 'id', abort: async () => {}, disconnect: async () => {}, rpc: { plan: { readSqlTodosWithDependencies: async () => ({ rows: [] }) } } };
  const broker = new PermissionBroker({ kind: 'chat', rules: new ToolRuleRegistry(), log: logger.forSource('tool-permissions'), now: () => 0 });
  const endings = new EndingsSink(log);
  const session = new SdkSession(sdk, log, () => 42, broker, endings);
  const got = [];
  const off = session.on((e) => got.push(e));
  return { session, broker, endings, got, off };
}

test('SdkSession: the broker\'s ended becomes tool-ending with the same fields', async () => {
  const { broker, got } = endingSession();
  await broker.handle({ requestId: 'r1', toolCallId: 'c1', kind: 'shell', rawKind: 'shell', toolName: 'bash' });
  assert.deepEqual(got, [{
    type: 'tool-ending', at: 42, toolCallId: 'c1', kind: 'shell', ending: 'denied-policy', reason: 'not allowed: excluded tool',
    reasonCode: 'excluded', detail: 'This tool is not available in this Obsidian plugin. Answer without it, and tell the user if the request needs it.',
  }]);
});

test('SdkSession: an ended without a tool call id is dropped', async () => {
  const { broker, got } = endingSession();
  await broker.handle({ requestId: 'r1', kind: 'shell', rawKind: 'shell', toolName: 'bash' });
  broker.noteHookDecision('task', 'deny');
  assert.deepEqual(got, []);
});

test('SdkSession: a plugin tool\'s ending becomes tool-ending (custom-tool); unsubscribing stops both', () => {
  const { endings, broker, got, off } = endingSession();
  endings.report({ toolCallId: 'c2', info: { ending: 'refused', reason: 'refused: config', detail: 'd' }, reasonCode: 'refused' });
  assert.deepEqual(got, [{ type: 'tool-ending', at: 42, toolCallId: 'c2', kind: 'custom-tool', ending: 'refused', reason: 'refused: config', reasonCode: 'refused', detail: 'd' }]);
  off();
  endings.report({ toolCallId: 'c3', info: { ending: 'failed', reason: 'x' }, reasonCode: 'tool-failed' });
  broker.noteHookDecision('task', 'deny', 'c4');
  assert.equal(got.length, 1);
});

test('SdkSession: its id is the SDK session id (conversation-store, Decision 8)', () => {
  const { logger } = recordingLogger();
  const sdk = { sessionId: 'sess-4f0c', on: () => () => {}, send: async () => 'id', abort: async () => {}, disconnect: async () => {}, rpc: { plan: { readSqlTodosWithDependencies: async () => ({ rows: [] }) } } };
  assert.equal(new SdkSession(sdk, logger.forSource('chat-session')).id, 'sess-4f0c');
});

// ── message-edit: user-turn and rewindTo ──────────────────────────────────────

test('user-turn: the main agent\'s user.message maps with the event envelope id; a sub-agent\'s stays unmapped', () => {
  const events = fixture('subagent').events.filter((e) => e.type === 'user.message');
  const main = events.find((e) => !e.agentId);
  const sub = events.find((e) => e.agentId);
  assert.deepEqual(mapSessionEvent(main), { at: Date.parse(main.timestamp), type: 'user-turn', sessionId: '', eventId: main.id });
  assert.equal(mapSessionEvent(sub), null);
  assert.equal(mapSessionEvent({ type: 'user.message', data: {} }), null, 'no envelope id, no place');
});

test('user-turn: SdkSession fills the session id, and the id comes from the event, not from send()', async () => {
  const { logger } = recordingLogger();
  const handlers = [];
  const sdk = { sessionId: 'sess-1', on: (h) => { handlers.push(h); return () => {}; }, send: async () => 'send-id', abort: async () => {}, disconnect: async () => {},
    rpc: { plan: {}, history: {} } };
  const session = new SdkSession(sdk, logger.forSource('chat-session'), () => 1);
  const got = [];
  session.on((e) => got.push(e));
  assert.equal(await session.send({ prompt: 'x' }), 'send-id');
  handlers[0]({ type: 'user.message', id: 'evt-9', data: { content: 'x' } });
  assert.deepEqual(got, [{ at: 1, type: 'user-turn', sessionId: 'sess-1', eventId: 'evt-9' }]);
});

test('rewindTo: calls history.rewind in conversation mode and returns the answer\'s fields; an RPC error rejects', async () => {
  const { logger } = recordingLogger();
  const calls = [];
  const make = (rewind) => new SdkSession({ sessionId: 's', on: () => () => {}, send: async () => 0, abort: async () => {}, disconnect: async () => {},
    rpc: { plan: {}, history: { rewind } } }, logger.forSource('chat-session'));
  const ok = make(async (params) => { calls.push(params); return { outcome: 'success', eventsRemoved: 21, restoredFiles: [] }; });
  assert.deepEqual(await ok.rewindTo('evt-2'), { outcome: 'success', eventsRemoved: 21 });
  assert.deepEqual(calls, [{ eventId: 'evt-2', mode: 'conversation' }]);
  const busy = make(async () => ({ outcome: 'session-busy', error: 'busy' }));
  assert.deepEqual(await busy.rewindTo('e'), { outcome: 'session-busy', error: 'busy' });
  const unknown = make(async () => ({}));
  assert.deepEqual(await unknown.rewindTo('e'), { outcome: 'unknown' });
  const gone = make(async () => { throw new Error('Unhandled method session.history.rewind'); });
  await assert.rejects(gone.rewindTo('e'), /Unhandled method/);
});
