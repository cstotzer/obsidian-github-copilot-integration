// Editing a user message (message-edit): recording a message's place in the
// session, the rewind-or-reset plan, the CLI's answer and dropping messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { recordUserTurn, editPlan, mapRewindOutcome, dropFrom } = loadSource('core/chat-session/message-edit.ts');

const userTurn = (eventId, sessionId = 's2') => ({ type: 'user-turn', at: 0, sessionId, eventId });
const msg = (id, role, extra = {}) => ({ id, role, content: id, timestamp: 1, ...extra });
const cli = (eventId, sessionId = 's2') => ({ cli: { sessionId, eventId } });
const conversation = (extra = {}) => ({
  id: 't', model: 'auto', created: 1, updated: 1, sessionIds: ['s1', 's2'],
  messages: [msg('u1', 'user', cli('e1', 's1')), msg('a1', 'assistant'), msg('u2', 'user', cli('e2')), msg('a2', 'assistant'), msg('u3', 'user', cli('e3')), msg('a3', 'assistant')],
  ...extra,
});

test('recordUserTurn: the first user-turn of a turn is recorded, later ones and other events are ignored', () => {
  const m = msg('u', 'user');
  assert.equal(recordUserTurn(m, { type: 'idle', at: 0 }), false);
  assert.equal(m.cli, undefined);
  assert.equal(recordUserTurn(m, userTurn('e1')), true);
  assert.deepEqual(m.cli, { sessionId: 's2', eventId: 'e1' });
  assert.equal(recordUserTurn(m, userTurn('e2')), false);
  assert.deepEqual(m.cli, { sessionId: 's2', eventId: 'e1' });
  assert.equal(recordUserTurn(msg('a', 'assistant'), userTurn('e')), false);
});

test('editPlan: a message of the last session is rewound to; removed counts it and every later one', () => {
  const t = conversation();
  assert.deepEqual(editPlan(t, 'u2', { lastSessionUsable: true }), { kind: 'rewind', sessionId: 's2', eventId: 'e2', removed: 4 });
  assert.deepEqual(editPlan(t, 'u3', { lastSessionUsable: true }), { kind: 'rewind', sessionId: 's2', eventId: 'e3', removed: 2 });
  assert.equal(editPlan(t, 'u2', { lastSessionUsable: true }).removed - 1, 3, 'the dialog names 3 later messages');
});

test('editPlan: the first message of the last session, and a last message without a reply', () => {
  const t = conversation({ sessionIds: ['s1'], messages: [msg('u1', 'user', cli('e1', 's1'))] });
  assert.deepEqual(editPlan(t, 'u1', { lastSessionUsable: true }), { kind: 'rewind', sessionId: 's1', eventId: 'e1', removed: 1 });
});

test('editPlan: no cli, a malformed cli, an earlier session, a dropped session and a pending reset all reset', () => {
  const t = conversation();
  assert.deepEqual(editPlan(t, 'u1', { lastSessionUsable: true }), { kind: 'reset', removed: 6 }, 'from an earlier session');
  assert.deepEqual(editPlan(t, 'u2', { lastSessionUsable: false }), { kind: 'reset', removed: 4 }, 'a session this view dropped');
  assert.equal(editPlan(conversation({ newSessionNext: true }), 'u2', { lastSessionUsable: true }).kind, 'reset');
  const old = conversation({ messages: [msg('u2', 'user'), msg('a2', 'assistant')] });
  assert.deepEqual(editPlan(old, 'u2', { lastSessionUsable: true }), { kind: 'reset', removed: 2 }, 'saved before this feature');
  const bad = conversation({ messages: [msg('u2', 'user', { cli: { sessionId: 's2' } })] });
  assert.equal(editPlan(bad, 'u2', { lastSessionUsable: true }).kind, 'reset');
  assert.equal(editPlan(conversation({ sessionIds: undefined }), 'u2', { lastSessionUsable: true }).kind, 'reset', 'no recorded session');
  assert.equal(editPlan(t, 'nope', { lastSessionUsable: true }), null);
});

test('mapRewindOutcome: success and the two cleanup outcomes are done; everything else, also an unknown outcome, failed', () => {
  assert.deepEqual(mapRewindOutcome({ outcome: 'success', eventsRemoved: 21 }), { ok: true, eventsRemoved: 21 });
  assert.deepEqual(mapRewindOutcome({ outcome: 'checkpoint-cleanup-failed', error: 'x' }),
    { ok: true, cleanupWarning: { outcome: 'checkpoint-cleanup-failed', error: 'x' } });
  assert.deepEqual(mapRewindOutcome({ outcome: 'snapshot-prune-failed' }), { ok: true, cleanupWarning: { outcome: 'snapshot-prune-failed' } });
  for (const outcome of ['session-busy', 'file-change-tracking-disabled', 'unsupported-remote-session', 'something-new', 'unknown', '']) {
    assert.equal(mapRewindOutcome({ outcome }).ok, false, outcome);
  }
  assert.deepEqual(mapRewindOutcome({ outcome: 'session-busy', error: 'b' }), { ok: false, outcome: 'session-busy', error: 'b' });
});

test('dropFrom: removes the message and every later one, sets updated, keeps sessionIds; an unknown id removes nothing', () => {
  for (const [id, left] of [['u1', []], ['u2', ['u1', 'a1']], ['a3', ['u1', 'a1', 'u2', 'a2', 'u3']]]) {
    const t = conversation();
    const removed = dropFrom(t, id, () => 99);
    assert.deepEqual(t.messages.map((m) => m.id), left, id);
    assert.equal(removed.length, 6 - left.length);
    assert.equal(t.updated, 99);
    assert.deepEqual(t.sessionIds, ['s1', 's2']);
  }
  const t = conversation();
  assert.deepEqual(dropFrom(t, 'nope', () => 99), []);
  assert.equal(t.messages.length, 6);
  assert.equal(t.updated, 1);
});
