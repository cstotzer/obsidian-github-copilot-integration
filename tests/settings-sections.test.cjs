// The settings sections of runtime-connection, editor-actions and the stored
// chat data (src/core/*/settings.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { runtimeSection } = loadSource('core/runtime/settings.ts');
const { actionsSection } = loadSource('core/actions/settings.ts');
const { BUILT_IN_ACTIONS } = loadSource('core/actions/actions.ts');
const { chatSection } = loadSource('core/chat/settings.ts');
const { chatSessionSection } = loadSource('core/chat-session/settings.ts');
const { migrate } = loadSource('core/settings/migrations.ts');

// ── runtime ───────────────────────────────────────────────────────────────────

test('runtime: defaults, and each field falls back on its own', () => {
  const defaults = { cliPathOverride: false, cliPath: '', useLoginShellEnvironment: true, extraPathEntries: '' };
  assert.deepEqual(runtimeSection.read({}), defaults);
  assert.deepEqual(runtimeSection.read({ cliPathOverride: 'yes', cliPath: '/x' }), { ...defaults, cliPath: '/x' });
  assert.deepEqual(runtimeSection.read({ cliPathOverride: true, cliPath: 5 }), { ...defaults, cliPathOverride: true });
  assert.deepEqual(runtimeSection.read({ useLoginShellEnvironment: 'no', extraPathEntries: 7 }), defaults);
  assert.deepEqual(runtimeSection.read({ useLoginShellEnvironment: false, extraPathEntries: '/opt/a\n~/bin' }),
    { ...defaults, useLoginShellEnvironment: false, extraPathEntries: '/opt/a\n~/bin' });
  assert.deepEqual(runtimeSection.write({ ...defaults, cliPathOverride: true, cliPath: '/x' }), { ...defaults, cliPathOverride: true, cliPath: '/x' });
});

test('runtime: version-2 data without the environment keys reads with the defaults; they needed no version of their own', () => {
  const value = runtimeSection.read({ settingsVersion: 2, cliPathOverride: true, cliPath: '/x' });
  assert.equal(value.useLoginShellEnvironment, true);
  assert.equal(value.extraPathEntries, '');
  // Version 3 came with chat-transcript's chat data, version 4 with vault-write-toggle, not with these keys.
  assert.equal(loadSource('core/settings/migrations.ts').SETTINGS_VERSION, 5);
});

// ── actions ───────────────────────────────────────────────────────────────────

const names = (actions) => actions.map((a) => a.name);
const builtInNames = names(BUILT_IN_ACTIONS);

test('actions: without saved actions the built-ins are used, and defaultModel is auto', () => {
  const value = actionsSection.read({});
  assert.deepEqual(names(value.actions), builtInNames);
  assert.equal(value.defaultModel, 'auto');
  assert.deepEqual(names(actionsSection.read({ actions: 'broken' }).actions), builtInNames);
});

test('actions: malformed entries are dropped, valid ones kept in order, missing built-ins appended', () => {
  const mine = { name: 'Mine', icon: 'M', system: 's', prompt: 'p' };
  const value = actionsSection.read({ actions: [mine, { name: 'No prompt', icon: '', system: '' }, { ...BUILT_IN_ACTIONS[0], model: 3 }] });
  assert.deepEqual(names(value.actions), ['Mine', ...builtInNames]);
});

test('actions: defaultModel must be a non-empty string', () => {
  assert.equal(actionsSection.read({ defaultModel: '' }).defaultModel, 'auto');
  assert.equal(actionsSection.read({ defaultModel: 7 }).defaultModel, 'auto');
  assert.equal(actionsSection.read({ defaultModel: 'gpt-x' }).defaultModel, 'gpt-x');
});

test('actions: editing a loaded built-in action does not change the built-ins', () => {
  const before = structuredClone(BUILT_IN_ACTIONS);
  const value = actionsSection.read({});
  value.actions[0].prompt = 'changed';
  actionsSection.read({ actions: [] }).actions[1].name = 'renamed';
  assert.deepEqual(structuredClone(BUILT_IN_ACTIONS), before);
});

test('actions: unknown fields of a saved action are kept', () => {
  const saved = { name: 'Mine', icon: 'M', system: 's', prompt: 'p', color: 'red' };
  assert.equal(actionsSection.read({ actions: [saved] }).actions[0].color, 'red');
});

// ── chat ──────────────────────────────────────────────────────────────────────

const message = (id, extra = {}) => ({ id, role: 'user', content: `text ${id}`, timestamp: 1, ...extra });
const thread = (id, messages = [], extra = {}) => ({ id, model: 'auto', messages, created: 1, updated: 2, ...extra });
const chat = (extra = {}) => ({ chatSettings: { threads: [], currentThreadId: null, autoIncludeContext: true, ...extra } });

test('chat: no chat data, or chat data that is not an object, gives the defaults', () => {
  const defaults = { threads: [], currentThreadId: null, autoIncludeContext: true };
  assert.deepEqual(chatSection.read({}), defaults);
  assert.deepEqual(chatSection.read({ chatSettings: 'broken' }), defaults);
  assert.deepEqual(chatSection.read({ chatSettings: [] }), defaults);
});

test('chat: a malformed conversation is dropped and the others kept in order', () => {
  const value = chatSection.read(chat({
    threads: [thread('a'), { id: 'b', model: 'auto', created: 1, updated: 1 }, thread('c'), thread('d', [], { contextFile: 3 }), 'x'],
  }));
  assert.deepEqual(value.threads.map((t) => t.id), ['a', 'c']);
});

test('chat: a malformed message is dropped and the others kept in order', () => {
  const messages = [message('1'), message('2', { role: 'robot' }), message('3'), message('4', { timestamp: 'now' }), message('5', { streaming: 'no' }), message('6', { streaming: false })];
  const value = chatSection.read(chat({ threads: [thread('a', messages)] }));
  assert.deepEqual(value.threads[0].messages.map((m) => m.id), ['1', '3', '6']);
});

test('chat: each chat option falls back on its own', () => {
  const value = chatSection.read(chat({ threads: [thread('a'), thread('b')], currentThreadId: 5, autoIncludeContext: 'yes' }));
  assert.equal(value.currentThreadId, null);
  assert.equal(value.autoIncludeContext, true);
  assert.equal(value.threads.length, 2);
  const kept = chatSection.read(chat({ currentThreadId: 'b', autoIncludeContext: false }));
  assert.equal(kept.currentThreadId, 'b');
  assert.equal(kept.autoIncludeContext, false);
});

test('chat: unknown keys in the chat data, a conversation and a message are kept', () => {
  const value = chatSection.read(chat({ pinned: ['a'], threads: [thread('a', [message('1', { tokens: 12 })], { title: 'Hello' })] }));
  assert.deepEqual(value.pinned, ['a']);
  assert.equal(value.threads[0].title, 'Hello');
  assert.equal(value.threads[0].messages[0].tokens, 12);
  assert.deepEqual(chatSection.write(value), { chatSettings: value });
});

test('chat: reading copies the stored objects', () => {
  const data = chat({ threads: [thread('a', [message('1')])] });
  const value = chatSection.read(data);
  value.threads[0].messages.push(message('2'));
  assert.equal(data.chatSettings.threads[0].messages.length, 1);
});

// ── chat-session ──────────────────────────────────────────────────────────────

test('chat-session: the default chat model is a non-empty model id, default auto', () => {
  assert.deepEqual(chatSessionSection.read({}), { defaultChatModel: 'auto' });
  assert.deepEqual(chatSessionSection.read({ defaultChatModel: 'gpt-x' }), { defaultChatModel: 'gpt-x' });
  assert.deepEqual(chatSessionSection.read({ defaultChatModel: '' }), { defaultChatModel: 'auto' });
  assert.deepEqual(chatSessionSection.read({ defaultChatModel: 7 }), { defaultChatModel: 'auto' });
  assert.deepEqual(chatSessionSection.write({ defaultChatModel: 'gpt-x' }), { defaultChatModel: 'gpt-x' });
});

test('chat-session: an invalid value moved by the 1 → 2 migration falls back to auto', () => {
  const migrated = migrate({ settingsVersion: 1, chatSettings: { threads: [], defaultChatModel: 42 } }, 1);
  assert.equal(chatSessionSection.read(migrated).defaultChatModel, 'auto');
  assert.equal('defaultChatModel' in chatSection.read(migrated), false, 'the chat data no longer has it');
});

// ── diagnostics ───────────────────────────────────────────────────────────────

const { diagnosticsSection, diagnosticsTabSection } = loadSource('core/diagnostics/settings.ts');
const { SETTINGS_VERSION } = loadSource('core/settings/migrations.ts');

test('diagnostics: defaults are level info and an empty path', () => {
  assert.deepEqual(diagnosticsSection.read({}), { logLevel: 'info', logFilePath: '' });
});

test('diagnostics: each field falls back on its own', () => {
  assert.deepEqual(diagnosticsSection.read({ logLevel: 'verbose', logFilePath: '/var/log/x.log' }), { logLevel: 'info', logFilePath: '/var/log/x.log' });
  assert.deepEqual(diagnosticsSection.read({ logLevel: 'debug', logFilePath: 42 }), { logLevel: 'debug', logFilePath: '' });
  for (const level of ['error', 'warn', 'info', 'debug']) assert.equal(diagnosticsSection.read({ logLevel: level }).logLevel, level);
});

test('diagnostics: writes only its own two keys; adding them needs no new settings version', () => {
  assert.deepEqual(diagnosticsSection.keys, ['logLevel', 'logFilePath']);
  assert.deepEqual(diagnosticsSection.write({ logLevel: 'warn', logFilePath: '' }), { logLevel: 'warn', logFilePath: '' });
  // Version 3 came with chat-transcript's chat data, version 4 with vault-write-toggle, not with these keys.
  assert.equal(SETTINGS_VERSION, 5);
});

test('diagnostics: the tab section comes after the others, at 900', () => {
  const { runtimeTabSection } = loadSource('core/runtime/settings.ts');
  const { chatSessionTabSection } = loadSource('core/chat-session/settings.ts');
  const { actionsTabSection } = loadSource('core/actions/settings.ts');
  assert.deepEqual(diagnosticsTabSection, { id: 'diagnostics-logging', heading: 'Diagnostics', order: 900 });
  assert.deepEqual([runtimeTabSection, chatSessionTabSection, actionsTabSection, diagnosticsTabSection].map((s) => s.order), [100, 200, 300, 900]);
});

// ── vault-tools (vault-read-tools, task 4.1) ─────────────────────────────────

const { vaultToolsSection, vaultToolsTabSection, folderEntries } = loadSource('core/vault-tools/settings.ts');

test('vault-tools: defaults are note changes off and no allowed folders', () => {
  assert.deepEqual(vaultToolsSection.read({}), { vaultWriteToolsEnabled: false, vaultToolsFolders: [] });
});

test('vault-tools: each field falls back on its own; invalid list entries are dropped, the rest kept as typed (trimmed)', () => {
  assert.deepEqual(vaultToolsSection.read({ vaultWriteToolsEnabled: 'yes', vaultToolsFolders: ['Projects', 3, ' Work ', '', '../outside'] }), {
    vaultWriteToolsEnabled: false, vaultToolsFolders: ['Projects', 'Work', '../outside'],
  });
  for (const value of [1, null, 'true']) assert.equal(vaultToolsSection.read({ vaultWriteToolsEnabled: value }).vaultWriteToolsEnabled, false, JSON.stringify(value));
  assert.deepEqual(vaultToolsSection.read({ vaultWriteToolsEnabled: true, vaultToolsFolders: 'Projects' }), { vaultWriteToolsEnabled: true, vaultToolsFolders: [] });
  assert.deepEqual(folderEntries([' a ', '', '  ', 'b/c']), ['a', 'b/c']);
});

test('vault-tools: writes only its own two keys, so unknown keys stay with the store', () => {
  assert.deepEqual(vaultToolsSection.keys, ['vaultWriteToolsEnabled', 'vaultToolsFolders']);
  const value = vaultToolsSection.read({ vaultWriteToolsEnabled: true, vaultToolsEnabled: false, vaultToolsFolders: ['A'], futureKey: 1 });
  assert.deepEqual(vaultToolsSection.write(value), { vaultWriteToolsEnabled: true, vaultToolsFolders: ['A'] });
  assert.equal(SETTINGS_VERSION, 5);
});

test('vault-tools: the tab section sits between Chat (200) and Editor actions (300)', () => {
  assert.deepEqual(vaultToolsTabSection, { id: 'vault-tools', heading: 'Vault tools', order: 250 });
});
