// runtime-connection "Plugin load does not wait for the CLI": onload() registers
// the settings tab, the chat view, the ribbon icon and every command before the
// CLI has started, and starts the CLI in the background.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { useRecordingLogger } = require('./helpers/recording-log.cjs');
const { diagnosticsStubs } = require('./helpers/diagnostics-stubs.cjs');
const { activeNoteMocks } = require('./helpers/active-note-stub.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');
const { fakeRuntimeWorld, deferred } = require('./helpers/fake-runtime.cjs');
const { pluginDisk } = require('./helpers/plugin-disk.cjs');
const { memoryConversationStorage } = require('./helpers/memory-conversation-storage.cjs');

const notices = [];
class Notice {
  constructor(message) { notices.push(message); }
}

const diag = diagnosticsStubs();
const mocks = {
  ...diag.mocks,
  ...activeNoteMocks,
  obsidian: {
    Plugin: class {}, Modal: class {}, Setting: class {}, FuzzySuggestModal: class {}, SuggestModal: class {}, ItemView: class {}, Notice, FileSystemAdapter: class {},
    PluginSettingTab: class { constructor(app, plugin) { this.app = app; this.plugin = plugin; } },
  },
  '@microsoft/copilot-sdk': { CopilotClient: class {}, RuntimeConnection: {} },
  './chatTypes': { VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  './spinnerPlugin': { spinnerPlugin: {} },
  './requestPositionTracker': { requestPositionTracker: {} },
  './inlineEditPopup': {},
  './inlineDiffView': { inlineDiffField: {} },
  './core/turn/run-turn': {},
  './core/chat-session/session-manager': {},
  './chatView': { CopilotChatView: class {}, VIEW_TYPE_COPILOT_CHAT: 'copilot-chat' },
  fs: { existsSync: () => false, mkdirSync: () => {} },
};
mocks['./sessionPolicy'] = loadSource('sessionPolicy.ts', mocks);
const Plugin = loadSource('main.ts', mocks).default;
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };

/** A plugin whose Obsidian registration calls are recorded, and whose CLI start waits for `gate`. */
function createPlugin() {
  globalThis.activeDocument = {};
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  // Field initializers do not run without the constructor.
  Object.defineProperty(plugin, 'toolRules', { value: new ToolRuleRegistry() });
  const registered = { commands: [], commandObjects: [], tabs: 0, views: [], ribbon: 0, order: [] };
  plugin.manifest = { id: 'copilot-agents' };
  plugin.app = {
    vault: { getName: () => 'Vault', adapter: {} },
    workspace: { getLeavesOfType: () => [], on: () => ({}) },
  };
  plugin.loadSettings = async function () { this.settingsStore = storeWith({}); };
  plugin.addSettingTab = () => { registered.tabs++; registered.order.push('settings tab'); };
  plugin.registerEditorExtension = () => {};
  plugin.registerView = (type) => { registered.views.push(type); registered.order.push('view'); };
  plugin.addRibbonIcon = () => { registered.ribbon++; };
  plugin.registerDomEvent = () => {};
  plugin.registerEvent = () => {};
  plugin.addCommand = (command) => { registered.commands.push(command.id); registered.commandObjects.push(command); };

  const world = fakeRuntimeWorld();
  const gate = deferred();
  const launcher = {
    async prepare() {
      registered.order.push(`prepare after ${registered.commands.length} commands`);
      await gate.promise;
      return world.defaultPlan;
    },
  };
  plugin.createRuntime = () => Plugin.prototype.createRuntime.call(plugin, { launcher, factory: world.factory });
  return { plugin, registered, gate, world };
}

test('commands, the chat view and the settings tab exist while the CLI is still starting', async () => {
  const { plugin, registered, gate } = createPlugin();
  await plugin.onload();
  assert.equal(registered.tabs, 1);
  assert.deepEqual(registered.views, ['copilot-chat']);
  assert.equal(registered.ribbon, 1);
  for (const id of ['open-copilot-chat', 'toggle-copilot-chat', 'toggle-verbose-transcript', 'copilot-action-palette', 'copilot-inline-edit']) {
    assert.ok(registered.commands.includes(id), id);
  }
  assert.ok(registered.commands.some((id) => id.startsWith('copilot-') && id !== 'copilot-action-palette' && id !== 'copilot-inline-edit'), 'the action commands');
  await settle();
  assert.equal(plugin.runtime.state.status, 'starting', 'onload returned before the CLI started');

  gate.resolve();
  await settle();
  assert.equal(plugin.runtime.state.status, 'ready');
  await plugin.runtime.shutdown();
});

test('the fixed commands, besides one per action, none with a default hotkey (baseline, plus undo-last-agent-edit and the conversation-list commands)', async () => {
  const { plugin, registered, gate } = createPlugin();
  await plugin.onload();
  const actionIds = new Set(plugin.settingsStore.get('actions').actions.map((a) => 'copilot-' + a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
  assert.deepEqual(registered.commands.filter((id) => !actionIds.has(id)),
    ['open-copilot-chat', 'toggle-copilot-chat', 'toggle-verbose-transcript', 'open-conversation-history', 'rename-current-conversation', 'delete-current-conversation', 'copilot-action-palette', 'copilot-inline-edit', 'undo-last-agent-edit']);
  assert.ok(registered.commandObjects.every((c) => c.hotkeys === undefined));
  gate.resolve();
  await settle();
  await plugin.runtime.shutdown();
});

// conversation-list task 4.6 (design.md Decision 9).
test('"Open conversation history" and "Rename current conversation" act on the chat view, opening the chat first when none is open', async () => {
  const { plugin, registered, gate } = createPlugin();
  await plugin.onload();
  const calls = [];
  const view = { openHistory: () => calls.push('history'), openRename: () => calls.push('rename') };
  let views = [];
  plugin.app.workspace.getActiveViewOfType = () => null;
  plugin.getChatViews = () => views;
  plugin.activateChatView = async () => { calls.push('open chat'); views = [view]; };
  const run = async (id) => { registered.commandObjects.find((c) => c.id === id).callback(); await settle(); };
  await run('open-conversation-history');
  await run('rename-current-conversation');
  assert.deepEqual(calls, ['open chat', 'history', 'rename']);
  assert.equal(registered.commandObjects.find((c) => c.id === 'open-conversation-history').name, 'Open conversation history');
  assert.equal(registered.commandObjects.find((c) => c.id === 'rename-current-conversation').name, 'Rename current conversation');
  gate.resolve();
  await settle();
  await plugin.runtime.shutdown();
});

test('the CLI is looked for only after everything is registered', async () => {
  const { plugin, registered, gate } = createPlugin();
  await plugin.onload();
  await settle();
  const prepare = registered.order.find((entry) => entry.startsWith('prepare'));
  assert.equal(prepare, `prepare after ${registered.commands.length} commands`);
  gate.resolve();
  await settle();
  await plugin.runtime.shutdown();
});

// ── runtime-crash-recovery: the PID file and the leftover sweep are wired (task 4.3) ──

test('the launcher and the SDK factory get the PID file next to the default log file; the launcher also the process table', () => {
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  plugin.manifest = { id: 'copilot-agents' };
  plugin.app = { vault: { getName: () => 'Vault', adapter: {} }, workspace: { getLeavesOfType: () => [] } };
  plugin.settingsStore = storeWith({});
  plugin.startDiagnostics();
  const runtime = plugin.createRuntime();
  const launcher = runtime.options.launcher;
  const factory = runtime.options.factory;
  assert.equal(launcher.options.pidFile.path, '/logs/copilot-agents/Vault-abc123.cli-pids.json');
  assert.equal(launcher.options.processTable, diag.processTables.at(-1));
  assert.equal(factory.options.pidFile, launcher.options.pidFile, 'one PID file for records and the sweep');
  assert.equal(factory.options.vaultId, 'Vault-abc123');
  runtime.shutdown();
});

test('without a default log file (no diagnostics yet) no PID file is used', () => {
  const plugin = Object.create(Plugin.prototype);
  useRecordingLogger(plugin);
  plugin.settingsStore = storeWith({});
  const runtime = plugin.createRuntime();
  assert.equal(runtime.options.launcher.options.pidFile, undefined);
  assert.equal(runtime.options.factory.options.pidFile, undefined);
  runtime.shutdown();
});

// ── vault-tools: the service, its rules and its log are wired (vault-read-tools, task 4.3) ──

test('onload creates the vault tools on the settings store, registers their read and write rules and gives the SDK factory the vault-tools log', async () => {
  const { plugin, gate } = createPlugin();
  await plugin.onload();
  assert.ok(plugin.vaultTools, 'plugin.vaultTools exists');
  const reads = ['vault_read_note', 'vault_list_folder', 'vault_search_notes'];
  assert.deepEqual(plugin.vaultTools.tools().map((t) => t.name), reads, 'note changes are off by default');
  for (const name of reads) assert.equal(plugin.toolRules.lookup(name).access, 'read');
  for (const name of ['vault_create_note', 'vault_edit_note']) assert.equal(plugin.toolRules.lookup(name).access, 'write');
  await plugin.settingsStore.update('vaultTools', (v) => { v.vaultWriteToolsEnabled = true; });
  assert.deepEqual(plugin.vaultTools.tools().map((t) => t.name), [...reads, 'vault_create_note', 'vault_edit_note'], 'the setting is read live');
  await plugin.settingsStore.update('vaultTools', (v) => { v.vaultWriteToolsEnabled = false; });
  assert.deepEqual(plugin.vaultTools.tools().map((t) => t.name), reads);
  gate.resolve();
  await plugin.runtime.shutdown();

  const fresh = Object.create(Plugin.prototype);
  const entries = useRecordingLogger(fresh);
  Object.defineProperty(fresh, 'toolRules', { value: new ToolRuleRegistry() });
  fresh.manifest = { id: 'copilot-agents' };
  fresh.app = { vault: { getName: () => 'Vault', adapter: {} }, workspace: { getLeavesOfType: () => [] } };
  fresh.settingsStore = storeWith({});
  const runtime = fresh.createRuntime();
  runtime.options.factory.options.pluginToolLog.error('probe');
  assert.ok(entries.some((e) => e.source === 'vault-tools' && e.text === 'probe'));
  runtime.shutdown();
});

// ── vault-undo: the command "Undo last agent edit" (task 3.2) ──

test('undo-last-agent-edit: registered without a hotkey; nothing to undo, then two edits undone newest first', async () => {
  const { fakeVault } = require('./helpers/fake-vault.cjs');
  const { plugin, registered, gate } = createPlugin();
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'plan after', 'VT/Other.md': 'other after' } });
  Object.defineProperty(plugin, 'vaultPort', { value: vault });
  await plugin.onload();
  // onload attaches the diagnostics file sink; record the lines from here on.
  const logEntries = [];
  plugin.logger.setFileSink({
    write: (r) => logEntries.push({ level: r.level, source: r.source, text: r.line.split('] ').slice(1).join('] ') }),
    flush: async () => {},
    close: async () => {},
  });
  const command = registered.commandObjects.find((c) => c.id === 'undo-last-agent-edit');
  assert.equal(command.name, 'Undo last agent edit');
  assert.equal(command.hotkeys, undefined);
  assert.equal(typeof command.callback, 'function');

  notices.length = 0;
  command.callback();
  await settle();
  assert.deepEqual(notices, ['No agent edit to undo in this Obsidian session.']);

  const journal = plugin.vaultTools.journal;
  journal.record({ id: 'a', tool: 'vault_edit_note', path: 'VT/Plan.md', before: 'plan before', after: 'plan after' });
  journal.record({ id: 'b', tool: 'vault_edit_note', path: 'VT/Other.md', before: 'other before', after: 'other after' });
  command.callback();
  await settle();
  assert.equal(vault.textOf('VT/Other.md'), 'other before');
  assert.equal(vault.textOf('VT/Plan.md'), 'plan after');
  command.callback();
  await settle();
  assert.equal(vault.textOf('VT/Plan.md'), 'plan before');
  assert.deepEqual(notices.slice(1), ["Undid the agent's edit of VT/Other.md.", "Undid the agent's edit of VT/Plan.md."]);
  assert.deepEqual(logEntries.filter((e) => e.source === 'vault-tools' && e.level === 'info').map((e) => e.text),
    ['Undo applied by command: VT/Other.md (restored)', 'Undo applied by command: VT/Plan.md (restored)']);

  gate.resolve();
  await settle();
  await plugin.runtime.shutdown();
});

// ── conversation-retention: the run at load (design.md Decisions 6 and 8) ─────

const DAY = 86_400_000;
const { serializeConversation, serializeIndex } = loadSource('core/conversation-history/format.ts');
const aged = (id, days, extra = {}) => {
  const t = Date.now() - days * DAY;
  return { id, model: 'auto', created: t, updated: t, messages: [{ id: `${id}-m`, role: 'user', content: `text ${id}`, timestamp: t }], ...extra };
};

/** A disk whose conversation folder holds `threads`, `current` being the saved current one. */
function diskWith(threads, { current = threads[0].id, settings = null, newerFiles = {} } = {}) {
  const conversations = memoryConversationStorage({
    files: { ...Object.fromEntries(threads.map((t) => [t.id, serializeConversation(t)])), ...newerFiles },
    index: serializeIndex({ threads, currentThreadId: current }),
  });
  return pluginDisk(settings, { conversations });
}

/**
 * The log lines of an onload(): the recording sink's until diagnostics start,
 * then those of the file sinks main.ts opened since `firstSink` (the stub sinks
 * replace the recording sink).
 */
const loggedSince = (entries, firstSink) => [
  ...entries,
  ...diag.sinks.slice(firstSink).flatMap((sink) => sink.records)
    .map((r) => ({ level: r.level, source: r.source, text: r.line.split('] ').slice(1).join('] ') })),
];

/** onload() with the real stores on `disk`; returns the plugin and its recorded log lines. */
async function loadOn(disk, level = 'debug') {
  const { plugin, gate } = createPlugin();
  const recorded = useRecordingLogger(plugin, level);
  const firstSink = diag.sinks.length;
  plugin.loadSettings = function () { return Plugin.prototype.loadSettings.call(this, disk.ports); };
  await plugin.onload();
  await settle();
  await plugin.conversations.whenIdle();
  const entries = loggedSince(recorded, firstSink);
  // While Copilot is still starting: the sessions of deleted conversations wait in the list.
  const pending = plugin.conversations.pendingSessions().map((p) => p.id);
  gate.resolve();
  await settle();
  const done = async () => { await plugin.runtime.shutdown(); };
  return { plugin, entries, done, pending };
}
const idsOf = (plugin) => plugin.conversations.data.threads.map((t) => t.id);
const lines = (entries, text) => entries.filter((e) => e.text.startsWith(text));

test('retention at load: a conversation 120 days old is deleted and its sessions are pending; one 30 days old stays', async () => {
  const disk = diskWith([aged('cur', 1), aged('old', 120, { sessionIds: ['s-old'] }), aged('young', 30)]);
  const { plugin, entries, done, pending } = await loadOn(disk);
  assert.deepEqual(idsOf(plugin), ['cur', 'young']);
  assert.ok(!disk.conversations.files.has('old'), 'the file is gone');
  assert.deepEqual(pending, ['s-old']);
  assert.deepEqual(JSON.parse(disk.conversations.index).conversations.map((c) => c.id), ['cur', 'young']);
  const info = lines(entries, 'Old conversations deleted');
  assert.equal(info.length, 1);
  assert.match(info[0].text, /"trigger":"load"/);
  assert.ok(!JSON.stringify(entries).includes('text old'), 'no message text in the log');
  await done();
});

test('retention at load: a vault without the key gets 90 days', async () => {
  const disk = diskWith([aged('cur', 1), aged('old', 100)]);
  const { plugin, done } = await loadOn(disk);
  assert.equal(plugin.settingsStore.get('conversationHistory').conversationRetentionDays, 90);
  assert.deepEqual(idsOf(plugin), ['cur']);
  await done();
});

test('retention at load: Never keeps every conversation', async () => {
  const disk = diskWith([aged('cur', 1), aged('old', 730)], { settings: { settingsVersion: 5, conversationRetentionDays: 0 } });
  const { plugin, entries, done } = await loadOn(disk);
  assert.deepEqual(idsOf(plugin), ['cur', 'old']);
  assert.deepEqual(lines(entries, 'Old conversations deleted'), []);
  await done();
});

test('retention at load: the saved current conversation stays at any age', async () => {
  const disk = diskWith([aged('cur', 200), aged('old', 200)], { current: 'cur' });
  const { plugin, done } = await loadOn(disk);
  assert.deepEqual(idsOf(plugin), ['cur']);
  await done();
});

test('retention at load: a conversation from a newer version and a damaged file are unchanged on disk', async () => {
  const newerText = JSON.stringify({ ...JSON.parse(serializeConversation(aged('newer', 60))), formatVersion: 99 });
  const damaged = '{ not json';
  const disk = diskWith([aged('cur', 1)], { newerFiles: { newer: newerText, damaged } });
  disk.settingsStorage.load = async () => ({ settingsVersion: 5, conversationRetentionDays: 30 });
  const { plugin, done } = await loadOn(disk);
  assert.equal(disk.conversations.files.get('newer'), newerText);
  assert.equal(disk.conversations.files.get('damaged'), damaged);
  assert.ok(idsOf(plugin).includes('newer'));
  await done();
});

test('retention at load: with "Log level" debug, the debug lines of the run reach the log (the level applies before the run)', async () => {
  const disk = diskWith([aged('cur', 1), aged('old', 120, { sessionIds: ['s-old'] })], { settings: { settingsVersion: 5, logLevel: 'debug' } });
  // The logger's own default (info) until diagnostics apply "Log level".
  const { entries, done } = await loadOn(disk, 'info');
  const deleted = lines(entries, 'Conversation deleted');
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].level, 'debug');
  assert.match(deleted[0].text, /"id":"old"/);
  assert.match(deleted[0].text, /"reason":"retention"/);
  await done();
});

test('retention at load: skipped, with a debug reason, when settings are unreadable or newer, or the move held or failed', async () => {
  const cases = [
    ['settings-unreadable', (d) => { d.loadError = new Error('EACCES'); }],
    ['settings-newer', (d) => { d.data = { settingsVersion: 99, logLevel: 'debug' }; }],
    ['move-failed', (d) => {
      d.data = { settingsVersion: 4, logLevel: 'debug', chatSettings: { threads: [aged('legacy', 1)], currentThreadId: 'legacy', autoIncludeContext: true } };
      d.settingsStorage.backup = async () => { throw new Error('EACCES'); };
    }],
    ['move-held', (d) => {
      d.data = { settingsVersion: 4, logLevel: 'debug', chatSettings: { threads: [aged('legacy', 1)], currentThreadId: 'legacy', autoIncludeContext: true } };
      const load = d.settingsStorage.load;
      let n = 0;
      d.settingsStorage.load = async () => {
        const data = await load();
        if (++n === 2) data.chatSettings.threads.push(aged('unseen', 1));
        return data;
      };
    }],
  ];
  for (const [reason, arrange] of cases) {
    const disk = diskWith([aged('cur', 1), aged('old', 200)]);
    arrange(disk);
    const { plugin, entries, done } = await loadOn(disk);
    assert.ok(idsOf(plugin).includes('old'), `${reason}: nothing deleted`);
    assert.ok(disk.conversations.files.has('old'), `${reason}: file kept`);
    // Unreadable settings give the default "Log level" (info), so that debug line is filtered out of the log;
    // the others read "Log level" debug from the saved settings.
    if (reason === 'settings-unreadable') {
      assert.deepEqual(lines(entries, 'Old conversations not checked'), [], reason);
      await done();
      continue;
    }
    const skipped = lines(entries, 'Old conversations not checked');
    assert.equal(skipped.length, 1, reason);
    assert.equal(skipped[0].level, 'debug');
    assert.match(skipped[0].text, new RegExp(`"reason":"${reason}"`));
    assert.match(skipped[0].text, /"trigger":"load"/);
    assert.deepEqual(lines(entries, 'Old conversations deleted'), [], reason);
    await done();
  }
});
