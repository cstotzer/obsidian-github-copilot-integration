// Turn handling in chat (ChatSessionManager, CopilotChatView) and editor
// actions (executeAction) with the real turn runner, a fake client and fake timers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

/** One recording logger for the whole file; tests that check log lines clear `logged` first. */
const { logger: testLogger, entries: logged } = recordingLogger();
const chatLog = testLogger.forSource('chat-session');

const notices = [];
class Notice {
  constructor(message) {
    notices.push(message);
  }
}

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, PluginSettingTab: class {}, FuzzySuggestModal: class {}, ItemView: class {}, Notice,
  },
  '@microsoft/copilot-sdk': { CopilotClient: class {}, RuntimeConnection: {} },
  './chatTypes': { VIEW_TYPE_COPILOT_CHAT: 'copilot-chat', DEFAULT_CHAT_SETTINGS: {} },
  './spinnerPlugin': {},
  './requestPositionTracker': {
    trackSelectionRange: () => null,
    getTrackedRange: () => null,
    releaseTrackedRange: () => {},
  },
  './inlineEditPopup': {},
  './inlineDiffView': {},
  fs: { existsSync: () => false, mkdirSync: () => {} },
};

mocks['./sessionPolicy'] = loadSource('sessionPolicy.ts', mocks);
const turnRunner = loadSource('turnRunner.ts', mocks);
mocks['./turnRunner'] = turnRunner;
const { ChatSessionManager } = loadSource('chatSession.ts', mocks);
mocks['./chatSession'] = { ChatSessionManager };
const { CopilotChatView } = loadSource('chatView.ts', mocks);
mocks['./chatView'] = { CopilotChatView, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' };
const Plugin = loadSource('main.ts', mocks).default;

function fakeSession() {
  const handlers = new Set();
  const session = {
    sent: [],
    aborts: 0,
    disconnected: false,
    on(handler) { handlers.add(handler); return () => handlers.delete(handler); },
    async send(options) { session.sent.push(options.prompt); return 'id'; },
    async abort() { session.aborts++; },
    async disconnect() { session.disconnected = true; },
    emit(type, data = {}) { for (const handler of [...handlers]) handler({ type, data }); },
  };
  return session;
}

function fakeClient() {
  const client = {
    sessions: [],
    async createSession() {
      const session = fakeSession();
      client.sessions.push(session);
      return session;
    },
  };
  return client;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const thread = () => ({ id: 't1', model: 'auto', messages: [], created: 0, updated: 0 });

// ── ChatSessionManager ────────────────────────────────────────────────────────

test('chat: an unconfirmed cancel drops the session and the next message gets a new one', async () => {
  const timers = fakeTimers();
  const client = fakeClient();
  const manager = new ChatSessionManager({ copilotClient: client, workspaceDirectory: '/ws' }, chatLog, { timers });
  const t = thread();
  const controller = new AbortController();

  const first = manager.sendMessage(t, 'one', () => {}, controller.signal);
  await flush();
  controller.abort();
  timers.advance(turnRunner.ABORT_CONFIRM_MS);
  const result = await first;
  assert.equal(result.status, 'cancelled');
  assert.equal(result.cancelConfirmed, false);
  assert.equal(client.sessions[0].aborts, 1);
  assert.equal(client.sessions[0].disconnected, true);

  const second = manager.sendMessage(t, 'two', () => {});
  await flush();
  assert.equal(client.sessions.length, 2, 'a new session was created');
  client.sessions[1].emit('session.idle');
  assert.equal((await second).status, 'completed');
});

test('chat: a confirmed cancel keeps the session for the next message', async () => {
  const timers = fakeTimers();
  const client = fakeClient();
  const manager = new ChatSessionManager({ copilotClient: client, workspaceDirectory: '/ws' }, chatLog, { timers });
  const t = thread();
  const controller = new AbortController();

  const first = manager.sendMessage(t, 'one', () => {}, controller.signal);
  await flush();
  controller.abort();
  client.sessions[0].emit('session.idle');
  assert.equal((await first).cancelConfirmed, true);

  const deltas = [];
  const second = manager.sendMessage(t, 'two', (d) => deltas.push(d));
  await flush();
  assert.equal(client.sessions.length, 1);
  client.sessions[0].emit('assistant.message_delta', { deltaContent: 'new' });
  client.sessions[0].emit('session.idle');
  assert.deepEqual(await second, { status: 'completed', text: 'new' });
  assert.deepEqual(deltas, ['new']);
});

// ── CopilotChatView ───────────────────────────────────────────────────────────

/** A chat view with the DOM replaced by plain objects and a controllable session manager. */
function createChat() {
  const chat = Object.create(CopilotChatView.prototype);
  const t = thread();
  chat.plugin = { copilotClient: {}, logger: testLogger };
  chat.settings = { threads: [t], currentThreadId: t.id, defaultChatModel: 'auto', autoIncludeContext: false };
  chat.currentThreadId = t.id;
  chat.messagesContainer = { appendChild() {} };
  chat.inputElement = { value: '', setCssProps() {} };
  chat.sendButton = {
    disabled: false,
    text: 'Send',
    classes: new Set(['mod-cta']),
    attributes: {},
    setText(text) { this.text = text; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addClass(cls) { this.classes.add(cls); },
    removeClass(cls) { this.classes.delete(cls); },
  };
  chat.modelSelect = { disabled: false };
  chat.messageElements = new Map();
  chat.pendingSelectionContext = null;
  chat.selectionContextChip = null;
  chat.abortController = null;
  chat.renderMessage = () => ({ removeClass() {} });
  chat.scrollToBottom = () => {};
  chat.saveCount = 0;
  chat.saveSettings = async () => { chat.saveCount++; };
  chat.updates = [];
  chat.updateMessageContent = (id, content, streaming = true) => chat.updates.push({ id, content, streaming });
  chat.turns = [];
  chat.sessionManager = {
    sendMessage(threadArg, prompt, onDelta, signal) {
      let finish;
      const done = new Promise((resolve) => { finish = resolve; });
      chat.turns.push({ prompt, onDelta, signal, finish });
      return done;
    },
  };
  chat.send = async (text) => {
    chat.inputElement.value = text;
    const pending = chat.handleSendMessage();
    await flush();
    return pending;
  };
  return { chat, thread: t };
}

test('chat view: after Escape no new turn starts until the turn has ended', async () => {
  notices.length = 0;
  const { chat, thread: t } = createChat();
  const first = chat.send('one');
  await flush();
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.modelSelect.disabled, true);

  chat.handleAbort();
  assert.equal(chat.turns[0].signal.aborted, true);
  assert.equal(chat.sendButton.disabled, true, 'disabled while the CLI confirms');

  await chat.send('two');
  assert.equal(chat.turns.length, 1, 'no second turn while the first is ending');

  chat.turns[0].finish({ status: 'cancelled', text: 'partial', cancelConfirmed: true });
  await first;
  assert.equal(chat.sendButton.disabled, false);
  assert.equal(chat.modelSelect.disabled, false);
  const reply = t.messages[1];
  assert.equal(reply.streaming, false);
  assert.equal(reply.content, 'partial\n\n_Cancelled_');
  assert.ok(chat.saveCount > 0);
});

test('chat view: the button reads Stop during a turn and a click cancels it', async () => {
  notices.length = 0;
  const { chat, thread: t } = createChat();
  chat.inputElement.value = 'one';
  chat.handleSendButtonClick();
  await flush();
  assert.equal(chat.turns.length, 1, 'clicking the idle button sends');
  assert.equal(chat.sendButton.text, 'Stop');
  assert.equal(chat.sendButton.disabled, false, 'Stop can be clicked');
  assert.equal(chat.sendButton.classes.has('mod-cta'), false);

  chat.handleSendButtonClick();
  assert.equal(chat.turns[0].signal.aborted, true, 'clicking Stop aborts the turn');
  assert.equal(chat.turns.length, 1, 'clicking Stop does not send');
  assert.equal(chat.sendButton.disabled, true, 'disabled while the cancel is pending');
  chat.handleSendButtonClick();
  assert.equal(chat.turns.length, 1);

  chat.turns[0].finish({ status: 'cancelled', text: 'part', cancelConfirmed: true });
  await flush();
  assert.equal(chat.sendButton.text, 'Send');
  assert.equal(chat.sendButton.disabled, false);
  assert.equal(chat.sendButton.classes.has('mod-cta'), true);
  assert.equal(t.messages[1].content, 'part\n\n_Cancelled_');
});

test('chat view: the button reads Send again after a completed or failed turn', async () => {
  for (const result of [{ status: 'completed', text: 'ok' }, { status: 'failed', text: '', error: 'x', cancelConfirmed: true }]) {
    const { chat } = createChat();
    const pending = chat.send('one');
    await flush();
    assert.equal(chat.sendButton.text, 'Stop');
    chat.turns[0].finish(result);
    await pending;
    assert.equal(chat.sendButton.text, 'Send', result.status);
    assert.equal(chat.sendButton.disabled, false, result.status);
  }
});

test('chat view: output of a second turn is not added to the first message', async () => {
  const { chat, thread: t } = createChat();
  const first = chat.send('one');
  await flush();
  chat.turns[0].onDelta('first reply');
  chat.turns[0].finish({ status: 'completed', text: 'first reply' });
  await first;
  chat.turns[0].onDelta(' late output of turn one');

  const second = chat.send('two');
  await flush();
  chat.turns[1].onDelta('second reply');
  chat.turns[1].finish({ status: 'completed', text: 'second reply' });
  await second;

  assert.equal(t.messages[1].content, 'first reply');
  assert.equal(t.messages[3].content, 'second reply');
});

test('chat view: a failed turn shows the received text and the error', async () => {
  notices.length = 0;
  const { chat, thread: t } = createChat();
  const pending = chat.send('one');
  await flush();
  chat.turns[0].onDelta('part');
  chat.turns[0].finish({ status: 'failed', text: 'part', error: 'model unavailable', cancelConfirmed: true });
  await pending;
  assert.equal(t.messages[1].content, 'part\n\n_Error: model unavailable_');
  assert.equal(t.messages[1].streaming, false);
  assert.ok(notices.some((n) => n.includes('model unavailable')));
});

test('chat view: an inactive turn shows the inactivity message', async () => {
  const { chat, thread: t } = createChat();
  const pending = chat.send('one');
  await flush();
  chat.turns[0].finish({ status: 'inactive', text: '', error: turnRunner.INACTIVITY_MESSAGE, cancelConfirmed: true });
  await pending;
  assert.equal(t.messages[1].content, `_Error: ${turnRunner.INACTIVITY_MESSAGE}_`);
});

// Baseline next to the replaced console calls (diagnostics-logging, task 1.3).

test('chat view: a session that cannot be created fails the turn with "Failed to create session"', async () => {
  notices.length = 0;
  const { chat, thread: t } = createChat();
  chat.plugin = { copilotClient: { createSession: async () => { throw new Error('not signed in'); } }, logger: testLogger };
  chat.sessionManager = new ChatSessionManager(chat.plugin, chatLog);
  await chat.send('one');
  assert.equal(t.messages[1].content, '_Error: Failed to create session_');
  assert.equal(t.messages[1].streaming, false);
  assert.ok(notices.some((n) => n.includes('Failed to create session')));
});

test('chat view: when the active note cannot be read, the message is still sent without it', async () => {
  const { chat } = createChat();
  chat.settings.autoIncludeContext = true;
  chat.app = {
    workspace: { getActiveFile: () => ({ basename: 'Note' }) },
    vault: { read: async () => { throw new Error('EIO'); } },
  };
  const pending = chat.send('hello');
  await flush();
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].prompt, 'hello');
  chat.turns[0].finish({ status: 'completed', text: 'ok', cancelConfirmed: true });
  await pending;
});

// diagnostics-logging "Messages the plugin already reports are logged" (task 6.2).

test('log: a session that cannot be created and the failed send are logged at error from chat-session', async () => {
  logged.length = 0;
  const { chat } = createChat();
  chat.plugin = { copilotClient: { createSession: async () => { throw new Error('not signed in'); } }, logger: testLogger };
  chat.sessionManager = new ChatSessionManager(chat.plugin, chatLog);
  await chat.send('one');
  assert.ok(logged.some((e) => e.level === 'error' && e.source === 'chat-session' && e.text.startsWith('Failed to create Copilot session: Error: not signed in')));
  assert.ok(logged.some((e) => e.level === 'error' && e.source === 'chat-session' && e.text === 'Error sending message: Failed to create session'));
});

test('log: a note that cannot be read for context is logged at error from vault-context', async () => {
  logged.length = 0;
  const { chat } = createChat();
  chat.settings.autoIncludeContext = true;
  chat.app = { workspace: { getActiveFile: () => ({ basename: 'Note' }) }, vault: { read: async () => { throw new Error('EIO'); } } };
  const pending = chat.send('hello');
  await flush();
  chat.turns[0].finish({ status: 'completed', text: 'ok', cancelConfirmed: true });
  await pending;
  assert.ok(logged.some((e) => e.level === 'error' && e.source === 'vault-context' && e.text.startsWith('Error reading file for context: Error: EIO')));
});

// ── executeAction ─────────────────────────────────────────────────────────────

function createActionPlugin() {
  const plugin = Object.create(Plugin.prototype);
  Object.defineProperty(plugin, 'logger', { value: testLogger, configurable: true });
  const client = fakeClient();
  plugin.copilotClient = client;
  plugin.workspaceDirectory = '/ws';
  plugin.settingsStore = storeWith({ defaultModel: 'auto', actions: [] });
  plugin.abortControllers = [];
  plugin.pendingDiffReview = false;
  plugin.escapeHandler = (event) => {
    if (event.key === 'Escape') {
      plugin.abortControllers.forEach((ac) => ac.abort());
      plugin.abortControllers = [];
    }
  };
  plugin.app = { workspace: { updateOptions: () => {} } };
  const inserted = [];
  const editor = {
    getSelection: () => 'selected text',
    getCursor: () => ({ line: 0, ch: 0 }),
    posToOffset: () => 0,
    offsetToPos: () => ({ line: 0, ch: 0 }),
    lastLine: () => 3,
    replaceRange: (text) => inserted.push(text),
    cm: { plugin: () => undefined },
  };
  return { plugin, client, editor, inserted };
}

const appendAction = { name: 'Summarize', icon: '', system: 'sys', prompt: 'Summarize', replaceSelection: false };

test('action: a completed reply is inserted', async () => {
  const { plugin, client, editor, inserted } = createActionPlugin();
  const run = plugin.executeAction(editor, appendAction);
  await flush();
  const session = client.sessions[0];
  session.emit('assistant.message_delta', { deltaContent: 'The summary.' });
  session.emit('session.idle');
  await run;
  assert.equal(inserted.length, 1);
  assert.match(inserted[0], /The summary\./);
  assert.equal(session.disconnected, true);
});

test('action: a failed turn inserts nothing and shows a notice', async () => {
  notices.length = 0;
  const { plugin, client, editor, inserted } = createActionPlugin();
  const run = plugin.executeAction(editor, appendAction);
  await flush();
  const session = client.sessions[0];
  session.emit('assistant.message_delta', { deltaContent: 'partial' });
  session.emit('session.error', { message: 'model unavailable' });
  session.emit('session.idle');
  await run;
  assert.deepEqual(inserted, []);
  assert.ok(notices.some((n) => n.includes('model unavailable')));
});

test('log: a failed action is logged at error from editor-actions', async () => {
  const { plugin, client, editor } = createActionPlugin();
  logged.length = 0;
  const run = plugin.executeAction(editor, appendAction);
  await flush();
  const session = client.sessions[0];
  session.emit('session.error', { message: 'model unavailable' });
  session.emit('session.idle');
  await run;
  assert.ok(logged.some((e) => e.level === 'error' && e.source === 'editor-actions' && e.text === 'Copilot SDK error: model unavailable'));
});

test('action: Escape stops the turn on the CLI and inserts nothing', async () => {
  const { plugin, client, editor, inserted } = createActionPlugin();
  const run = plugin.executeAction(editor, { ...appendAction, replaceSelection: true });
  await flush();
  const session = client.sessions[0];
  session.emit('assistant.message_delta', { deltaContent: 'partial' });
  plugin.escapeHandler({ key: 'Escape' });
  assert.equal(session.aborts, 1);
  session.emit('session.idle');
  await run;
  assert.deepEqual(inserted, []);
});

// The action path through executeAction, with node:test's mock timers
// (executeAction uses runTurn's default timers).

test('action: a reply that streams for more than 60 seconds is inserted when it completes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { plugin, client, editor, inserted } = createActionPlugin();
  const run = plugin.executeAction(editor, appendAction);
  await flush();
  const session = client.sessions[0];
  session.emit('assistant.message_delta', { deltaContent: 'Part one. ' });
  t.mock.timers.tick(90_000);
  session.emit('assistant.message_delta', { deltaContent: 'Part two. ' });
  t.mock.timers.tick(90_000);
  session.emit('assistant.message_delta', { deltaContent: 'Part three.' });
  session.emit('session.idle');
  await run;
  assert.equal(inserted.length, 1);
  assert.match(inserted[0], /Part one\. Part two\. Part three\./);
  assert.equal(session.aborts, 0);
});

test('action: 5 minutes without an event stops the turn on the CLI, inserts nothing and says Copilot did not respond', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  notices.length = 0;
  const { plugin, client, editor, inserted } = createActionPlugin();
  const run = plugin.executeAction(editor, appendAction);
  await flush();
  const session = client.sessions[0];
  session.emit('assistant.message_delta', { deltaContent: 'partial' });
  t.mock.timers.tick(turnRunner.INACTIVITY_LIMIT_MS - 1);
  assert.equal(session.aborts, 0, 'not before the limit');
  t.mock.timers.tick(1);
  assert.equal(session.aborts, 1, 'stopped on the CLI');
  session.emit('session.idle');
  await run;
  assert.deepEqual(inserted, []);
  assert.ok(notices.some((n) => n.includes(turnRunner.INACTIVITY_MESSAGE)), notices.join(' | '));
});
