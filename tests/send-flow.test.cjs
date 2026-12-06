// SendFlow (chat-view-split, design.md Q1), without the chat view: fake deps and a
// session manager whose turns the test finishes itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeChatInput } = require('./helpers/fake-chat-input.cjs');

const notices = [];
class Notice { constructor(message) { notices.push(message); } }
const mocks = { obsidian: { Notice } };
const turnRunner = loadSource('core/turn/run-turn.ts', mocks);
mocks['../../core/turn/run-turn'] = turnRunner;
const { SendFlow, STARTING_TEXT } = loadSource('ui/chat/send-flow.ts', mocks);
const { ChatRunState } = loadSource('core/chat/run-state.ts');
const { RuntimeNotRunning } = loadSource('core/runtime/state.ts');

const flush = () => new Promise((resolve) => setImmediate(resolve));
const SEL = { text: 'chip', sourceFile: 'N', path: 'N.md', fromLine: 1, toLine: 1 };

function setup({ runtime = { waiting: false }, conversation = true } = {}) {
  const { logger, entries } = recordingLogger();
  const thread = { id: 't1', model: 'auto', messages: [], created: 0, updated: 0 };
  const run = new ChatRunState();
  run.setCurrentThread('t1');
  const input = fakeChatInput();
  const log = [];
  const state = { selection: null, updates: [], saves: 0, statusStops: 0, abortedSignals: [] };
  const turns = [];
  const sessions = {
    sendMessage(t, prompt, onEvent, signal) {
      return new Promise((resolve, reject) => {
        const built = typeof prompt === 'function' ? prompt({ id: 's1' }) : { text: prompt };
        turns.push({ prompt: built.text, onEvent, signal, finish: resolve, fail: reject });
      });
    },
    forgetAllSessions: () => log.push('forget'),
    rewind: async () => ({ kind: 'rewound', eventsRemoved: 1 }),
    resetSession() {},
  };
  const host = { runtime: () => runtime, log: (source) => logger.forSource(source), messagesRemoved: () => {} };
  const flow = new SendFlow(host, run, {
    sessions: () => sessions,
    input: () => input,
    messagesReady: () => true,
    queueView: () => ({ render: (items, s) => log.push(['queue', items.map((m) => m.text), s.held, s.turnRunning]) }),
    currentThread: () => (conversation ? thread : null),
    takeSelection: () => { const s = state.selection; state.selection = null; return s; },
    restoreSelection: (s) => { if (!state.selection) state.selection = s; },
    prepareContext: () => ({ build: (content) => ({ text: content, notes: [], labels: [] }) }),
    endWalk: () => log.push('endWalk'),
    recordPrompt: (text) => log.push(['record', text]),
    put: (text) => input.setText(text),
    hasDraft: () => input.text.trim() !== '',
    show: (m) => log.push(['show', m.role]),
    refreshRegenerate: () => {},
    renderReply: () => {},
    updateMessageContent: (id, content, streaming = true) => state.updates.push({ id, content, streaming }),
    setContextLabels: () => {},
    scrollToBottom: () => {},
    nearBottom: () => false,
    save: async () => { state.saves++; },
    refreshTitle: () => log.push('title'),
    statusLine: () => ({ start() {}, setIntent() {}, stop() { state.statusStops++; } }),
    idleStatus: () => ['Auto', undefined],
    recordContextUse: () => {},
    confirm: async () => true,
  });
  return { flow, run, input, thread, turns, log, state, entries };
}

test('send flow: Enter text starts a turn, clears the input and the walk, records the prompt and shows both messages', async () => {
  const { flow, input, thread, turns, log, run } = setup();
  input.setText('  hello  ');
  const pending = flow.sendInput();
  await flush();
  assert.equal(input.text, '');
  assert.deepEqual(thread.messages.map((m) => m.role), ['user', 'assistant']);
  assert.equal(thread.messages[0].content, 'hello');
  assert.equal(turns[0].prompt, 'hello');
  assert.ok(log.some((l) => l === 'endWalk'));
  assert.ok(log.some((l) => Array.isArray(l) && l[0] === 'record' && l[1] === 'hello'));
  assert.equal(run.turnActive, true);
  turns[0].finish({ status: 'completed', text: 'hi' });
  await pending;
  assert.equal(run.turnActive, false);
  assert.equal(thread.messages[1].streaming, false);
  assert.equal(thread.messages[1].content, 'hi');
});

test('send flow: an empty input sends nothing; without a conversation a notice says so and the text stays', async () => {
  notices.length = 0;
  const { flow, input, turns } = setup();
  await flow.sendInput();
  assert.equal(turns.length, 0);

  const none = setup({ conversation: false });
  none.input.setText('hello');
  await none.flow.sendInput();
  assert.deepEqual(notices, ['No active conversation']);
  assert.equal(none.input.text, 'hello');
  assert.equal(none.turns.length, 0);
  assert.equal(input.text, '');
});

test('send flow: a completed turn sends the next queued message', async () => {
  const { flow, input, turns } = setup();
  input.setText('one');
  const pending = flow.sendInput();
  await flush();
  input.setText('two');
  await flow.sendInput();
  assert.deepEqual(flow.queue.items.map((m) => m.text), ['two']);
  assert.equal(turns.length, 1);
  assert.equal(flow.busy, true);
  turns[0].finish({ status: 'completed', text: 'ok' });
  await flush();
  assert.equal(turns.length, 2);
  assert.equal(turns[1].prompt, 'two');
  assert.deepEqual(flow.queue.items, []);
  turns[1].finish({ status: 'completed', text: 'ok' });
  await pending;
});

test('send flow: a cancelled turn holds the queue, and Play sends the held message', async () => {
  const { flow, input, turns, log } = setup();
  input.setText('one');
  const pending = flow.sendInput();
  await flush();
  input.setText('two');
  await flow.sendInput();
  turns[0].finish({ status: 'cancelled', text: '', cancelConfirmed: true });
  await pending;
  assert.equal(flow.queue.held, true);
  assert.equal(turns.length, 1);
  assert.deepEqual(log.filter((l) => Array.isArray(l) && l[0] === 'queue').at(-1), ['queue', ['two'], true, false]);
  const id = flow.queue.items[0].id;
  flow.play(id);
  await flush();
  assert.equal(turns.length, 2);
  assert.equal(turns[1].prompt, 'two');
  turns[1].finish({ status: 'completed', text: 'ok' });
  await flush();
});

test('send flow: a turn that was not connected brings the selection chip back and ends failed with the notice', async () => {
  notices.length = 0;
  const { flow, input, turns, state, thread } = setup();
  state.selection = SEL;
  input.setText('hello');
  const pending = flow.sendInput();
  await flush();
  assert.equal(state.selection, null, 'the chip went with the message');
  turns[0].fail(new RuntimeNotRunning({ status: 'stopped' }));
  await pending;
  assert.deepEqual(state.selection, SEL);
  assert.equal(thread.messages[1].turn.status, 'failed');
  assert.ok(notices.some((n) => n.startsWith('Error: ')));
});

test('send flow: Stop twice gives one notice and aborts once; Escape does nothing without a turn', async () => {
  notices.length = 0;
  const { flow, input, turns, run } = setup();
  flow.abort();
  assert.deepEqual(notices, []);
  input.setText('hello');
  const pending = flow.sendInput();
  await flush();
  flow.abort();
  flow.abort();
  assert.deepEqual(notices, ['Request aborted']);
  assert.equal(turns[0].signal.aborted, true);
  assert.equal(run.stopRequested, true);
  turns[0].finish({ status: 'cancelled', text: '', cancelConfirmed: true });
  await pending;
  assert.equal(run.stopRequested, false);
});

test('send flow: the button stops a running turn and sends when idle', async () => {
  const { flow, input, turns } = setup();
  input.setText('hello');
  flow.onSendButton();
  await flush();
  assert.equal(turns.length, 1);
  flow.onSendButton();
  assert.equal(turns[0].signal.aborted, true);
  turns[0].finish({ status: 'cancelled', text: '', cancelConfirmed: true });
  await flush();
});

test('send flow: while the runtime waits the reply says Copilot is starting until the first output', async () => {
  const { flow, input, turns, state } = setup({ runtime: { waiting: true } });
  input.setText('hello');
  const pending = flow.sendInput();
  await flush();
  assert.equal(state.updates[0].content, STARTING_TEXT);
  turns[0].onEvent({ type: 'message-delta', messageId: 'm', delta: 'Hi', at: 0 });
  assert.equal(state.updates.at(-1).content, '', 'the first output clears it');
  turns[0].finish({ status: 'completed', text: 'Hi' });
  await pending;
});

test('send flow: endRunningTurn aborts with the reason and forgets the sessions; the reply ends stopped unexpectedly', async () => {
  const { flow, input, turns, log, thread } = setup();
  input.setText('hello');
  const pending = flow.sendInput();
  await flush();
  flow.endRunningTurn('CLI crashed');
  assert.equal(turns[0].signal.aborted, true);
  assert.equal(turns[0].signal.reason.message, 'CLI crashed');
  assert.ok(log.includes('forget'));
  turns[0].finish({ status: 'failed', text: 'part', error: 'CLI crashed', runtimeLost: true });
  await pending;
  assert.equal(thread.messages[1].turn.status, 'stopped-unexpectedly');
});

test('send flow: a failed turn logs at error and a runtime loss at warn, with the error text', async () => {
  notices.length = 0;
  const failed = setup();
  failed.input.setText('a');
  const p1 = failed.flow.sendInput();
  await flush();
  failed.turns[0].finish({ status: 'failed', text: '', error: 'bad' });
  await p1;
  const error = failed.entries.find((e) => e.text.startsWith('Error sending message:'));
  assert.deepEqual([error.level, error.source], ['error', 'chat-session']);
  assert.deepEqual(notices, ['Error: bad']);

  const lost = setup();
  lost.input.setText('a');
  const p2 = lost.flow.sendInput();
  await flush();
  lost.turns[0].finish({ status: 'failed', text: '', error: 'gone', runtimeLost: true });
  await p2;
  const warn = lost.entries.find((e) => e.text.startsWith('Reply ended:'));
  assert.deepEqual([warn.level, warn.source], ['warn', 'chat-session']);
});

// ── slash-menu 1.1: a leading slash is text today ──

test('send flow: "/x" and " /x" are sent as text prompts (pins what slash-menu changes for "/x")', async () => {
  for (const [typed, sent] of [['/x', '/x'], [' /x', '/x']]) {
    const { flow, input, thread, turns } = setup();
    input.setText(typed);
    const pending = flow.sendInput();
    await flush();
    assert.equal(turns[0].prompt, sent);
    assert.equal(thread.messages[0].content, sent);
    turns[0].finish({ status: 'completed', text: 'ok' });
    await pending;
  }
});
