// Regenerate (message-regenerate, design.md Decisions 1 to 4, 7 and 9): the core decisions
// (which reply, the plan, the dialog text) and the flow with fake deps and a recording Log.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { regenerableReplyId, planRegenerate, regenerateDialogText } = loadSource('core/chat-session/message-regenerate.ts');
const { regenerateReply, REGENERATE_FAILED_NOTICE } = loadSource('ui/chat/message-regenerate.ts');
const { RuntimeNotRunning } = loadSource('core/runtime/state.ts');

const user = (id, extra = {}) => ({ id, role: 'user', content: `Prompt **${id}**`, timestamp: 1, ...extra });
const reply = (id, extra = {}) => ({ id, role: 'assistant', content: `reply ${id}`, timestamp: 1, ...extra });
const cli = (sessionId, eventId) => ({ cli: { sessionId, eventId } });
function threeTurns(extra = {}) {
  return {
    id: 't', model: 'auto', created: 0, updated: 0, sessionIds: ['s1', 's2'],
    messages: [user('u1', cli('s2', 'e1')), reply('a1'), user('u2', cli('s2', 'e2')), reply('a2'), user('u3', cli('s2', 'e3')), reply('a3')],
    ...extra,
  };
}

// ── regenerableReplyId ──

test('regenerableReplyId: the last reply of an ended turn, any status, also without text', () => {
  assert.equal(regenerableReplyId(threeTurns()), 'a3');
  for (const status of ['completed', 'cancelled', 'failed', 'inactive', 'interrupted']) {
    const t = threeTurns();
    t.messages[5] = reply('a3', { turn: { status, durationMs: 1 }, content: '' });
    assert.equal(regenerableReplyId(t), 'a3', status);
  }
});

test('regenerableReplyId: null while streaming, for a last user message, an empty conversation, a reply not after a user message', () => {
  const streaming = threeTurns();
  streaming.messages[5] = reply('a3', { streaming: true });
  assert.equal(regenerableReplyId(streaming), null);
  const lastUser = threeTurns();
  lastUser.messages.pop();
  assert.equal(regenerableReplyId(lastUser), null);
  assert.equal(regenerableReplyId({ ...threeTurns(), messages: [] }), null);
  assert.equal(regenerableReplyId({ ...threeTurns(), messages: [reply('only')] }), null);
  assert.equal(regenerableReplyId({ ...threeTurns(), messages: [user('u'), reply('a'), reply('b')] }), null);
  assert.equal(regenerableReplyId(null), null);
  assert.equal(regenerableReplyId(undefined), null);
});

// ── planRegenerate ──

test('planRegenerate: a rewind plan that removes two messages, with the text as typed and no question', () => {
  const plan = planRegenerate(threeTurns(), 'a3');
  assert.deepEqual(plan, {
    userIndex: 4,
    text: 'Prompt **u3**',
    edit: { index: 4, removed: 2, mode: { kind: 'rewind', sessionId: 's2', eventId: 'e3' } },
    ask: false,
  });
});

test('planRegenerate: only the last reply is planned', () => {
  assert.equal(planRegenerate(threeTurns(), 'a2'), null);
  assert.equal(planRegenerate(threeTurns(), 'u3'), null);
  assert.equal(planRegenerate(threeTurns(), 'nope'), null);
  assert.equal(planRegenerate(null, 'a3'), null);
});

test('planRegenerate: a reset with earlier messages asks; a reset of the only turn does not', () => {
  const t = threeTurns();
  delete t.messages[4].cli;
  const plan = planRegenerate(t, 'a3');
  assert.deepEqual(plan.edit.mode, { kind: 'reset', reason: 'no-record' });
  assert.equal(plan.ask, true);
  const older = threeTurns({ newSessionNext: true });
  assert.equal(planRegenerate(older, 'a3').ask, true);
  const only = { ...threeTurns(), messages: [user('u1'), reply('a1')] };
  const onlyPlan = planRegenerate(only, 'a1');
  assert.equal(onlyPlan.edit.mode.kind, 'reset');
  assert.equal(onlyPlan.ask, false);
});

// ── regenerateDialogText ──

test('regenerateDialogText: the accepted texts', () => {
  assert.deepEqual(regenerateDialogText(), {
    title: 'Regenerate reply',
    body: 'Regenerate this reply? Copilot cannot go back to just before this message, so its memory of this conversation is reset. The reply is removed and the message is sent again. This cannot be undone.',
    confirm: 'Reset and regenerate',
    cancel: 'Cancel',
  });
});

// ── regenerateReply ──

function setup({ thread = threeTurns(), rewind, confirm = true, turnRunning = false } = {}) {
  const { logger, entries } = recordingLogger();
  const calls = [];
  const t = thread;
  const deps = {
    confirm: async (options) => { calls.push(['confirm', options]); return confirm; },
    turnRunning: () => turnRunning,
    rewind: async (th, eventId) => {
      calls.push(['rewind', eventId, th.messages.length]);
      const outcome = typeof rewind === 'function' ? rewind() : rewind ?? { kind: 'rewound', eventsRemoved: 5 };
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    resetSession: (id) => calls.push(['reset', id]),
    save: async (id) => { calls.push(['save', id, t.messages.length]); },
    messagesRemoved: (id, options) => calls.push(['removed', id, options]),
    notice: (text) => calls.push(['notice', text]),
    send: (text) => calls.push(['send', text]),
    busy: (on) => calls.push(['busy', on]),
    log: logger.forSource('chat-session'),
    now: () => 99,
  };
  const names = () => calls.map((c) => c[0]);
  const info = (text) => entries.filter((e) => e.level === 'info' && e.text.startsWith(text));
  return { deps, calls, entries, thread: t, names, info };
}

test('regenerateReply: rewind path drops both messages, saves before send, sends the text as typed, logs without text', async () => {
  const { deps, calls, thread, names, info } = setup();
  await regenerateReply(deps, thread, 'a3');
  assert.deepEqual(thread.messages.map((m) => m.id), ['u1', 'a1', 'u2', 'a2']);
  assert.deepEqual(thread.sessionIds, ['s1', 's2']);
  assert.equal('newSessionNext' in thread, false);
  assert.deepEqual(names(), ['busy', 'rewind', 'save', 'removed', 'send', 'busy']);
  assert.deepEqual(calls[0], ['busy', true]);
  assert.deepEqual(calls[1], ['rewind', 'e3', 6], 'rewound while the messages were still there');
  assert.deepEqual(calls[2], ['save', 't', 4], 'saved after the drop, before the send');
  assert.deepEqual(calls[3], ['removed', 't', { reset: false }]);
  assert.deepEqual(calls[4], ['send', 'Prompt **u3**']);
  assert.deepEqual(calls[5], ['busy', false]);
  const lines = info('Reply regenerated');
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /"conversation":"t"/);
  assert.match(lines[0].text, /"session":"s2"/);
  assert.match(lines[0].text, /"events":5/);
  assert.doesNotMatch(lines[0].text, /Prompt|reply a/);
  assert.equal(info('Conversation rewound').length, 0);
});

test('regenerateReply: send is called before busy(false) and its turn is not awaited', async () => {
  const { deps, thread } = setup();
  const order = [];
  let release;
  deps.send = (text) => { order.push(`send ${text}`); return new Promise((r) => { release = r; }); };
  deps.busy = (on) => order.push(`busy ${on}`);
  await regenerateReply(deps, thread, 'a3');
  assert.deepEqual(order, ['busy true', 'send Prompt **u3**', 'busy false']);
  assert.ok(release, 'send ran and its promise was left alone');
});

test('regenerateReply: a failed rewind and session-busy send nothing, remove nothing, say so, and do not log "Reply regenerated"', async () => {
  for (const outcome of [{ kind: 'failed', reason: 'session-busy' }, { kind: 'failed', reason: 'turn-running' }]) {
    const { deps, calls, thread, names, info } = setup({ rewind: outcome });
    await regenerateReply(deps, thread, 'a3');
    assert.equal(thread.messages.length, 6);
    assert.deepEqual(names(), ['busy', 'rewind', 'notice', 'busy']);
    assert.deepEqual(calls[2], ['notice', 'Could not regenerate this reply: Copilot did not rewind the conversation']);
    assert.equal(REGENERATE_FAILED_NOTICE, calls[2][1]);
    assert.equal(info('Reply regenerated').length, 0);
  }
});

test('regenerateReply: Copilot not running shows its message; any other rejection warns "Rewind failed" and shows the notice', async () => {
  const stopped = new RuntimeNotRunning({ status: 'stopped' });
  const a = setup({ rewind: stopped });
  await regenerateReply(a.deps, a.thread, 'a3');
  assert.deepEqual(a.calls.filter((c) => c[0] === 'notice'), [['notice', stopped.message]]);
  assert.equal(a.thread.messages.length, 6);
  assert.deepEqual(a.names().slice(-1), ['busy']);
  assert.ok(!a.names().includes('send'));

  const b = setup({ rewind: new Error('boom') });
  await regenerateReply(b.deps, b.thread, 'a3');
  assert.deepEqual(b.calls.filter((c) => c[0] === 'notice'), [['notice', REGENERATE_FAILED_NOTICE]]);
  assert.equal(b.entries.filter((e) => e.level === 'warn' && e.text.startsWith('Rewind failed')).length, 1);
  assert.equal(b.thread.messages.length, 6);
  assert.ok(!b.names().includes('send'));
});

test('regenerateReply: a reset with earlier messages asks first; Cancel changes nothing and never turns busy on', async () => {
  const t = threeTurns();
  delete t.messages[4].cli;
  const { deps, calls, thread, names } = setup({ thread: t, confirm: false });
  await regenerateReply(deps, thread, 'a3');
  assert.deepEqual(names(), ['confirm']);
  assert.equal(calls[0][1].title, 'Regenerate reply');
  assert.equal(calls[0][1].confirmText, 'Reset and regenerate');
  assert.equal(thread.messages.length, 6);
  assert.equal('newSessionNext' in thread, false);
});

test('regenerateReply: a confirmed reset drops the session, sets newSessionNext, sends, and logs the reset', async () => {
  const t = threeTurns();
  delete t.messages[4].cli;
  const { deps, calls, thread, names, info } = setup({ thread: t });
  await regenerateReply(deps, thread, 'a3');
  assert.deepEqual(names(), ['confirm', 'busy', 'reset', 'save', 'removed', 'send', 'busy']);
  assert.equal(thread.newSessionNext, true);
  assert.deepEqual(calls.find((c) => c[0] === 'removed'), ['removed', 't', { reset: true }]);
  assert.deepEqual(calls.find((c) => c[0] === 'send'), ['send', 'Prompt **u3**']);
  const lines = info('Rewind not possible; session reset');
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /"reason":"no-record"/);
  assert.match(lines[0].text, /"messages":2/);
  assert.equal(info('Reply regenerated').length, 0);
});

test('regenerateReply: the only turn resets without a dialog', async () => {
  const t = { ...threeTurns(), messages: [user('u1'), reply('a1')] };
  const { deps, thread, names } = setup({ thread: t });
  await regenerateReply(deps, thread, 'a1');
  assert.ok(!names().includes('confirm'));
  assert.ok(!names().includes('rewind'));
  assert.deepEqual(thread.messages, []);
  assert.equal(thread.newSessionNext, true);
  assert.ok(names().includes('send'));
});

test('regenerateReply: a session that cannot be resumed continues as a reset without a dialog', async () => {
  const { deps, calls, thread, names, info } = setup({ rewind: { kind: 'not-resumable' } });
  await regenerateReply(deps, thread, 'a3');
  assert.ok(!names().includes('confirm'));
  assert.deepEqual(names(), ['busy', 'rewind', 'reset', 'save', 'removed', 'send', 'busy']);
  assert.equal(thread.newSessionNext, true);
  assert.deepEqual(calls.find((c) => c[0] === 'removed'), ['removed', 't', { reset: true }]);
  assert.match(info('Rewind not possible; session reset')[0].text, /"reason":"not-resumable"/);
});

test('regenerateReply: nothing happens while a turn runs, for an unknown reply or a reply that is not the last', async () => {
  const running = setup({ turnRunning: true });
  await regenerateReply(running.deps, running.thread, 'a3');
  assert.deepEqual(running.calls, []);
  const other = setup();
  await regenerateReply(other.deps, other.thread, 'a2');
  await regenerateReply(other.deps, other.thread, 'nope');
  assert.deepEqual(other.calls, []);
  assert.equal(other.thread.messages.length, 6);
});

test('regenerateReply: busy(false) runs on every early return, and the flow never touches an input', async () => {
  const { deps, thread, names } = setup({ rewind: { kind: 'failed', reason: 'x' } });
  assert.equal('setInput' in deps, false);
  assert.equal('hasDraft' in deps, false);
  await regenerateReply(deps, thread, 'a3');
  assert.equal(names().filter((n) => n === 'busy').length, 2);
});

test('regenerateReply: log lines hold no message text', async () => {
  const t = threeTurns();
  const ok = setup({ thread: t });
  await regenerateReply(ok.deps, ok.thread, 'a3');
  const reset = threeTurns();
  delete reset.messages[4].cli;
  const r = setup({ thread: reset });
  await regenerateReply(r.deps, r.thread, 'a3');
  for (const e of [...ok.entries, ...r.entries]) assert.doesNotMatch(e.text, /Prompt|reply a/);
});

// ── slash-menu 3.3: command blocks after the reply are stepped over ──

const sysBlock = { id: 'sys', role: 'system', content: 'block', timestamp: 2 };

test('regenerableReplyId: a reply followed only by command blocks still offers Regenerate', () => {
  const t = threeTurns();
  t.messages.push(sysBlock, { ...sysBlock, id: 'sys2' });
  assert.equal(regenerableReplyId(t), 'a3');
  const onlyBlocks = { ...threeTurns(), messages: [sysBlock] };
  assert.equal(regenerableReplyId(onlyBlocks), null);
});

test('planRegenerate: with a block after the reply the plan starts at the user message and removes the blocks too', () => {
  const t = threeTurns();
  t.messages.push(sysBlock);
  const plan = planRegenerate(t, 'a3');
  assert.equal(plan.userIndex, 4);
  assert.equal(plan.text, 'Prompt **u3**');
  assert.equal(plan.edit.removed, 2, 'the block goes too, but is not counted');
});
