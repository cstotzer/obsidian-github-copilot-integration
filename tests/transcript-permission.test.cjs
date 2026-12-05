// The approval card's transcript item (tool-permissions, design.md Decision 8):
// placement by the reducer, the resolved state, the anomaly, the fold rule and
// the saved form. Driven by a core-event fixture turn with two parallel MCP
// calls and one sub-agent call, each asking for approval.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const R = loadSource('core/chat/transcript/reducer.ts');
const { foldItems } = loadSource('core/chat/transcript/fold.ts');
const S = loadSource('core/chat/transcript/saved.ts');
const { ReplyTranscript } = loadSource('core/chat/transcript/reply-transcript.ts');

const mcpCard = (tool) => ({ requestKind: 'mcp', toolName: `time-${tool}`, toolTitle: tool, mcpServer: 'time', readOnlyHint: true, argsText: '{\n  "tz": "UTC"\n}', reason: 'Needs the time' });

/** The fixture turn: two parallel MCP calls (P4: both starts before either request), then a sub-agent whose own MCP call asks. */
const FIXTURE = [
  { type: 'message', messageId: 'm1', content: 'Checking.', at: 1 },
  { type: 'tool-start', toolCallId: 'c1', toolName: 'time-now', title: 'now', mcpServer: 'time', at: 2 },
  { type: 'tool-start', toolCallId: 'c2', toolName: 'time-now', title: 'now', mcpServer: 'time', at: 3 },
  { type: 'permission-request', requestId: 'r1', toolCallId: 'c1', card: mcpCard('now'), sessionScope: { label: 'now on time' }, at: 4 },
  { type: 'permission-request', requestId: 'r2', toolCallId: 'c2', card: mcpCard('now'), sessionScope: { label: 'now on time' }, at: 5 },
  { type: 'permission-resolved', requestId: 'r1', toolCallId: 'c1', outcome: 'allowed-once', at: 6 },
  { type: 'tool-complete', toolCallId: 'c1', success: true, output: '12:00', at: 7 },
  { type: 'tool-start', toolCallId: 't1', toolName: 'task', arguments: { description: 'Look it up' }, at: 8 },
  { type: 'permission-request', requestId: 'r3', toolCallId: 't1', card: { requestKind: 'hook', toolName: 'task', mainArg: 'Look it up' }, sessionScope: { label: 'sub-agents' }, at: 9 },
  { type: 'permission-resolved', requestId: 'r3', toolCallId: 't1', outcome: 'allowed-session', scopeLabel: 'sub-agents', at: 10 },
  { type: 'subagent-start', toolCallId: 't1', childAgentId: 'a1', name: 'general', at: 11 },
  { type: 'tool-start', toolCallId: 's1', toolName: 'time-zone', mcpServer: 'time', agentId: 'a1', at: 12 },
  { type: 'permission-request', requestId: 'r4', toolCallId: 's1', card: mcpCard('zone'), at: 13 },
];

function run(events) {
  let state = R.emptyTranscript();
  const anomalies = [];
  for (const event of events) {
    const result = R.reduce(state, event);
    state = result.state;
    anomalies.push(...result.anomalies);
  }
  return { state, anomalies };
}

const ids = (items) => items.map((i) => i.id).join(' ');

test('reducer: each card goes right after its own call, also with parallel calls', () => {
  const { state, anomalies } = run(FIXTURE);
  assert.deepEqual(anomalies, []);
  assert.equal(ids(R.listItems(state)), 'm1 c1 r1 c2 r2 t1 r3');
  const r2 = state.byId.r2;
  assert.equal(r2.kind, 'permission');
  assert.equal(r2.state, 'open');
  assert.equal(r2.toolCallId, 'c2');
  assert.equal(r2.requestKind, 'mcp');
  assert.equal(r2.toolName, 'time-now');
  assert.equal(r2.toolTitle, 'now');
  assert.equal(r2.mcpServer, 'time');
  assert.equal(r2.readOnlyHint, true);
  assert.equal(r2.argsText, '{\n  "tz": "UTC"\n}');
  assert.equal(r2.reason, 'Needs the time');
  assert.equal(r2.sessionScopeLabel, 'now on time');
  assert.equal(r2.openedAt, 5);
  assert.equal(r2.resolvedAt, undefined);
});

test('reducer: a sub-agent call\'s card goes into the sub-agent\'s list (found by toolCallId, no agentId on the request)', () => {
  const { state } = run(FIXTURE);
  assert.equal(ids(R.listItems(state, 'a1')), 's1 r4');
  const tree = R.transcriptTree(state);
  assert.equal(ids(tree.find((i) => i.id === 't1').items), 's1 r4');
});

test('reducer: without a tool item the card goes at the end of the main list', () => {
  const { state } = run([
    { type: 'message', messageId: 'm1', content: 'Hi', at: 1 },
    { type: 'permission-request', requestId: 'rx', toolCallId: 'unknown', card: { requestKind: 'url', toolName: 'web_fetch' }, at: 2 },
    { type: 'permission-request', requestId: 'ry', card: { requestKind: 'url', toolName: 'web_fetch' }, at: 3 },
  ]);
  assert.equal(ids(R.listItems(state)), 'm1 rx ry');
});

test('reducer: resolved sets state, comment, scope and time; the other card stays open', () => {
  const { state } = run([
    ...FIXTURE,
    { type: 'permission-resolved', requestId: 'r2', toolCallId: 'c2', outcome: 'denied-user', comment: 'not now', at: 20 },
  ]);
  assert.equal(state.byId.r1.state, 'allowed-once');
  assert.equal(state.byId.r1.resolvedAt, 6);
  assert.equal(state.byId.r2.state, 'denied-user');
  assert.equal(state.byId.r2.comment, 'not now');
  assert.equal(state.byId.r3.state, 'allowed-session');
  assert.equal(state.byId.r3.sessionScopeLabel, 'sub-agents');
  assert.equal(state.byId.r4.state, 'open');
});

test('reducer: denied-left is a state of its own', () => {
  const { state } = run([...FIXTURE, { type: 'permission-resolved', requestId: 'r4', outcome: 'denied-left', at: 30 }]);
  assert.equal(state.byId.r4.state, 'denied-left');
});

test('reducer: a resolved event without a request is an anomaly, and ReplyTranscript logs it at warn', () => {
  const { anomalies } = run([{ type: 'permission-resolved', requestId: 'nope', outcome: 'denied-stopped', at: 1 }]);
  assert.deepEqual(anomalies, [{ kind: 'permission-without-request', requestId: 'nope' }]);
  const { logger, entries } = recordingLogger();
  const reply = new ReplyTranscript(logger.forSource('chat-session'), () => 0);
  reply.apply({ type: 'permission-resolved', requestId: 'nope', outcome: 'denied-stopped', at: 1 });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'warn');
  assert.match(entries[0].text, /Approval card answer without a matching request/);
});

test('fold: resolved cards join their call\'s run; an open card ends it', () => {
  const { state } = run(FIXTURE);
  const segments = foldItems(R.listItems(state));
  // c1 r1 (resolved) c2 fold; r2 is open and ends the run.
  assert.deepEqual(segments.map((s) => s.kind === 'fold' ? `fold(${ids(s.items)})` : s.item.id), ['m1', 'fold(c1 r1 c2)', 'r2', 't1', 'r3']);
  const fold = segments[1];
  assert.equal(fold.name, 'time-now');
  assert.equal(fold.status, 'running', 'status from the tool calls only');
});

test('fold: once every card is resolved, the whole run folds', () => {
  const { state } = run([
    ...FIXTURE.slice(0, 7),
    { type: 'permission-resolved', requestId: 'r2', toolCallId: 'c2', outcome: 'allowed-once', at: 8 },
    { type: 'tool-complete', toolCallId: 'c2', success: true, at: 9 },
  ]);
  const segments = foldItems(R.listItems(state));
  assert.deepEqual(segments.map((s) => s.kind === 'fold' ? `fold(${ids(s.items)})` : s.item.id), ['m1', 'fold(c1 r1 c2 r2)']);
  assert.equal(segments[1].status, 'succeeded');
});

test('fold: one call with its resolved card does not fold', () => {
  const { state } = run(FIXTURE.slice(0, 7).filter((e) => e.toolCallId !== 'c2'));
  assert.deepEqual(foldItems(R.listItems(state)).map((s) => s.kind), ['item', 'item', 'item']);
});

// ── Calls a session approval covers (task 5.5) ───────────────────────────────

const covered = (requestId, toolCallId, at, extra = {}) => ({
  type: 'permission-covered', requestId, toolCallId, card: mcpCard('now'), scopeLabel: 'now on time', at, ...extra,
});

test('reducer: a covered call gets a resolved line right after its call, with the approval\'s label', () => {
  const { state, anomalies } = run([
    ...FIXTURE.slice(0, 7),
    { type: 'tool-start', toolCallId: 'c3', toolName: 'time-now', title: 'now', mcpServer: 'time', at: 20 },
    covered('r5', 'c3', 21),
  ]);
  assert.deepEqual(anomalies, []);
  assert.equal(ids(R.listItems(state)), 'm1 c1 r1 c2 r2 c3 r5');
  const r5 = state.byId.r5;
  assert.equal(r5.kind, 'permission');
  assert.equal(r5.state, 'allowed-by-session');
  assert.equal(r5.toolCallId, 'c3');
  assert.equal(r5.toolName, 'time-now');
  assert.equal(r5.toolTitle, 'now');
  assert.equal(r5.mcpServer, 'time');
  assert.equal(r5.sessionScopeLabel, 'now on time');
  assert.equal(r5.openedAt, 21);
  assert.equal(r5.resolvedAt, 21);
});

test('reducer: a covered sub-agent call goes into the sub-agent\'s list; a repeated event changes nothing', () => {
  const { state } = run([
    ...FIXTURE,
    { type: 'tool-start', toolCallId: 's2', toolName: 'time-zone', mcpServer: 'time', agentId: 'a1', at: 14 },
    covered('r6', 's2', 15),
    covered('r6', 's2', 16),
  ]);
  assert.equal(ids(R.listItems(state, 'a1')), 's1 r4 s2 r6');
  assert.equal(state.byId.r6.resolvedAt, 15);
});

test('fold: a covered line joins its call\'s run', () => {
  const { state } = run([
    ...FIXTURE.slice(0, 7),
    { type: 'permission-resolved', requestId: 'r2', toolCallId: 'c2', outcome: 'allowed-session', scopeLabel: 'now on time', at: 8 },
    { type: 'tool-complete', toolCallId: 'c2', success: true, at: 9 },
    { type: 'tool-start', toolCallId: 'c3', toolName: 'time-now', title: 'now', mcpServer: 'time', at: 10 },
    covered('r5', 'c3', 11),
    { type: 'tool-complete', toolCallId: 'c3', success: true, at: 12 },
  ]);
  const segments = foldItems(R.listItems(state));
  assert.deepEqual(segments.map((s) => s.kind === 'fold' ? `fold(${ids(s.items)})` : s.item.id), ['m1', 'fold(c1 r1 c2 r2 c3 r5)']);
});

// ── Saved form ────────────────────────────────────────────────────────────────

const card = (extra = {}) => ({
  kind: 'permission', id: 'r1', toolCallId: 'c1', state: 'denied-user', requestKind: 'url', toolName: 'web_fetch', toolTitle: 'Fetch',
  mainArg: 'https://example.com/secret', argsText: '{"url":"https://example.com/secret"}', reason: 'Look it up', readOnlyHint: false,
  sessionScopeLabel: 'example.com', comment: 'use the note instead', openedAt: 1, resolvedAt: 2, ...extra,
});

test('saved: only the one-line fields are kept; arguments, main argument and reason are dropped', () => {
  const [saved] = S.toSavedItems([card()]);
  assert.deepEqual(saved, {
    kind: 'permission', id: 'r1', toolCallId: 'c1', state: 'denied-user', requestKind: 'url', toolName: 'web_fetch', toolTitle: 'Fetch',
    sessionScopeLabel: 'example.com', comment: 'use the note instead', openedAt: 1, resolvedAt: 2,
  });
});

test('saved: the comment is cut at 200 characters', () => {
  const [saved] = S.toSavedItems([card({ comment: 'c'.repeat(250) })]);
  assert.equal(saved.comment.length, 200);
  assert.equal(S.SAVED_COMMENT_MAX, 200);
});

test('saved: a card saved while open loads as denied-closed; a resolved one keeps its state', () => {
  const loaded = S.readSavedItems(S.toSavedItems([card({ id: 'a', state: 'open', comment: undefined }), card({ id: 'b', state: 'allowed-once' })]));
  assert.deepEqual(loaded.map((i) => i.state), ['denied-closed', 'allowed-once']);
});

test('saved: a card inside a sub-agent is saved and loaded the same way', () => {
  const sub = { kind: 'subagent', id: 't1', agentId: 'a1', name: 'general', status: 'running', items: [card({ state: 'open' })], startedAt: 0 };
  const [loaded] = S.readSavedItems(S.toSavedItems([sub]));
  assert.equal(loaded.items[0].state, 'denied-closed');
  assert.equal(loaded.items[0].argsText, undefined);
});

test('saved: a covered line keeps its state and label through save and load, without its main argument', () => {
  const [loaded] = S.readSavedItems(S.toSavedItems([card({ state: 'allowed-by-session', comment: undefined })]));
  assert.equal(loaded.state, 'allowed-by-session');
  assert.equal(loaded.sessionScopeLabel, 'example.com');
  assert.equal(loaded.mainArg, undefined);
});

test('saved: a malformed card is dropped on load', () => {
  assert.equal(S.isSavedItem(card()), true);
  assert.equal(S.isSavedItem({ kind: 'permission', id: 'x' }), false);
  assert.equal(S.isSavedItem(card({ toolName: 3 })), false);
});

// ── The write preview and the sub-agent label (vault-write-tools, task 4.1) ──

const { toCardData } = loadSource('core/permissions/card.ts');

const writeAsk = (preview) => ({
  requestId: 'w1', kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'vault_edit_note', toolCallId: 'cw', mainArg: 'VT/Plan.md',
  args: { path: 'VT/Plan.md' }, ...(preview ? { preview } : {}),
});
const DIFF = { path: 'VT/Plan.md', before: 'Status: draft\n', after: 'Status: final\n' };
const writeCard = (extra = {}) => ({ requestKind: 'custom-tool', toolName: 'vault_edit_note', mainArg: 'VT/Plan.md', diff: DIFF, ...extra });

test('card: a write\'s preview becomes the card\'s diff; other cards have none', () => {
  assert.deepEqual(toCardData({ requestId: 'w1', ask: writeAsk(DIFF), openedAt: 0 }).diff, DIFF);
  assert.deepEqual(toCardData({ requestId: 'w1', ask: writeAsk({ ...DIFF, before: null }), openedAt: 0 }).diff, { ...DIFF, before: null });
  assert.equal('diff' in toCardData({ requestId: 'w1', ask: writeAsk(), openedAt: 0 }), false);
});

test('card: the note of the main argument flows from the ask to the card and the item, and is never saved', () => {
  const card = toCardData({ requestId: 'w1', ask: { ...writeAsk(), mainArgNote: 'VT/Plan.md' }, openedAt: 0 });
  assert.equal(card.mainArgNote, 'VT/Plan.md');
  assert.equal('mainArgNote' in toCardData({ requestId: 'w1', ask: writeAsk(), openedAt: 0 }), false);
  const opened = run([{ type: 'permission-request', requestId: 'w1', toolCallId: 'cw', card: writeCard({ mainArgNote: 'VT/Plan.md' }), at: 2 }]).state;
  assert.equal(opened.byId.w1.mainArgNote, 'VT/Plan.md');
  const saved = S.toSavedItems(R.transcriptTree(opened));
  assert.equal('mainArgNote' in saved[0], false);
  assert.equal('mainArg' in saved[0], false);
});

test('reducer: an open write card has the diff; once resolved it is dropped', () => {
  const opened = run([
    { type: 'tool-start', toolCallId: 'cw', toolName: 'vault_edit_note', at: 1 },
    { type: 'permission-request', requestId: 'w1', toolCallId: 'cw', card: writeCard(), at: 2 },
  ]);
  assert.deepEqual(opened.state.byId.w1.diff, DIFF);
  const resolved = R.reduce(opened.state, { type: 'permission-resolved', requestId: 'w1', toolCallId: 'cw', outcome: 'allowed-once', at: 3 }).state;
  assert.equal(resolved.byId.w1.state, 'allowed-once');
  assert.equal('diff' in resolved.byId.w1, false);
});

test('saved: the diff is never saved; an open write card loads as denied-closed without it', () => {
  const opened = run([{ type: 'permission-request', requestId: 'w1', toolCallId: 'cw', card: writeCard(), at: 2 }]).state;
  const saved = S.toSavedItems(R.transcriptTree(opened));
  assert.equal('diff' in saved[0], false);
  assert.ok(!JSON.stringify(saved).includes('Status: draft'));
  const [loaded] = S.readSavedItems(saved);
  assert.equal(loaded.state, 'denied-closed');
  assert.equal(loaded.diff, undefined);
});

const SUBAGENT_WRITE = [
  { type: 'tool-start', toolCallId: 't1', toolName: 'task', at: 1 },
  { type: 'subagent-start', toolCallId: 't1', childAgentId: 'a1', name: 'general', description: 'Tidy notes', at: 2 },
  { type: 'tool-start', toolCallId: 'cw', toolName: 'vault_edit_note', agentId: 'a1', at: 3 },
  { type: 'permission-request', requestId: 'w1', toolCallId: 'cw', card: writeCard(), at: 4 },
];

test('reducer: a write card inside a sub-agent\'s block carries the sub-agent\'s label', () => {
  const { state } = run(SUBAGENT_WRITE);
  assert.equal(ids(R.listItems(state, 'a1')), 'cw w1');
  assert.equal(state.byId.w1.subagentLabel, 'general: Tidy notes');
});

test('reducer: the label is cut at 80 characters; without a description it is the name', () => {
  const long = SUBAGENT_WRITE.map((e) => (e.type === 'subagent-start' ? { ...e, description: 'd'.repeat(200) } : e));
  const label = run(long).state.byId.w1.subagentLabel;
  assert.equal(label.length, 80);
  assert.ok(label.endsWith('…'));
  const bare = SUBAGENT_WRITE.map((e) => (e.type === 'subagent-start' ? { ...e, description: undefined } : e));
  assert.equal(run(bare).state.byId.w1.subagentLabel, 'general');
});

test('reducer: a main-agent card has no label', () => {
  const { state } = run([
    { type: 'tool-start', toolCallId: 'cw', toolName: 'vault_edit_note', at: 1 },
    { type: 'permission-request', requestId: 'w1', toolCallId: 'cw', card: writeCard(), at: 2 },
  ]);
  assert.equal('subagentLabel' in state.byId.w1, false);
});

test('saved: the sub-agent label is kept through save and load, after the card is answered', () => {
  let { state } = run(SUBAGENT_WRITE);
  state = R.reduce(state, { type: 'permission-resolved', requestId: 'w1', toolCallId: 'cw', outcome: 'allowed-once', at: 5 }).state;
  const [sub] = S.readSavedItems(S.toSavedItems(R.transcriptTree(state)));
  const card = sub.items.find((i) => i.kind === 'permission');
  assert.equal(card.subagentLabel, 'general: Tidy notes');
  assert.equal(card.state, 'allowed-once');
  const [bad] = S.readSavedItems([{ ...card, subagentLabel: 3 }]);
  assert.equal(bad.state, 'allowed-once', 'a malformed label does not drop the card');
  assert.equal(bad.subagentLabel, undefined);
});

// ── A create given a link: the card's note reaches the tool item (note-link-create 3.3, Decision 11) ──

const createCard = (extra = {}) => ({ requestKind: 'custom-tool', toolName: 'vault_create_note', mainArg: '[[Ideas]]', mainArgNote: 'Inbox/Ideas.md', diff: { path: 'Inbox/Ideas.md', before: null, after: 'x\n' }, ...extra });
const createStart = { type: 'tool-start', toolCallId: 'cc', toolName: 'vault_create_note', arguments: { path: '[[Ideas]]', content: 'x' }, at: 1 };
const createRequest = (extra = {}) => ({ type: 'permission-request', requestId: 'cr', toolCallId: 'cc', card: createCard(extra), at: 2 });

function reduceAll(events) {
  let state = R.emptyTranscript();
  for (const event of events) state = R.reduce(state, event).state;
  return state;
}

test('reducer: the card\'s note reaches the tool item of the same call, whichever comes first', () => {
  const after = reduceAll([createStart, createRequest()]);
  assert.equal(after.byId.cc.mainArgNote, 'Inbox/Ideas.md', 'card after the tool start');
  assert.equal(after.byId.cc.mainArg, '[[Ideas]]');
  const before = reduceAll([createRequest(), createStart]);
  assert.equal(before.byId.cc.mainArgNote, 'Inbox/Ideas.md', 'card before the tool start');
  assert.equal(before.byId.cc.mainArgIsPath, true);
});

test('reducer: a card without a note, or for another call, gives the tool item none; a covered card counts too', () => {
  assert.equal('mainArgNote' in reduceAll([createStart, createRequest({ mainArgNote: undefined })]).byId.cc, false);
  const other = reduceAll([createStart, { ...createRequest(), toolCallId: 'other' }]);
  assert.equal('mainArgNote' in other.byId.cc, false);
  const covered = reduceAll([createStart, { type: 'permission-covered', requestId: 'cr', toolCallId: 'cc', card: createCard(), scopeLabel: 'notes', at: 2 }]);
  assert.equal(covered.byId.cc.mainArgNote, 'Inbox/Ideas.md');
});

test('saved: the tool item keeps the note of its card through save and read, and the card itself still keeps no note', () => {
  const state = reduceAll([createStart, createRequest(), { type: 'permission-resolved', requestId: 'cr', toolCallId: 'cc', outcome: 'denied-user', at: 3 }]);
  const saved = S.toSavedItems(R.transcriptTree(state));
  const tool = saved.find((i) => i.kind === 'tool');
  assert.equal(tool.mainArgNote, 'Inbox/Ideas.md');
  const [read] = S.readSavedItems(JSON.parse(JSON.stringify([tool])));
  assert.equal(read.mainArgNote, 'Inbox/Ideas.md');
  assert.equal('mainArgNote' in saved.find((i) => i.kind === 'permission'), false);
});
