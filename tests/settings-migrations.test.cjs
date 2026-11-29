// Settings versions and migrations (ADR 0013).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SETTINGS_VERSION, MIGRATIONS, readVersion, migrate } = loadSource('core/settings/migrations.ts');

test('there is one migration step per version', () => {
  assert.equal(SETTINGS_VERSION, 2);
  assert.equal(MIGRATIONS.length, SETTINGS_VERSION);
});

test('a missing or invalid version reads as 0', () => {
  for (const data of [{}, { settingsVersion: '2' }, { settingsVersion: -1 }, { settingsVersion: 1.5 }, { settingsVersion: null }, null, 'text', []]) {
    assert.equal(readVersion(data), 0, JSON.stringify(data));
  }
  assert.equal(readVersion({ settingsVersion: 0 }), 0);
  assert.equal(readVersion({ settingsVersion: 1 }), 1);
  assert.equal(readVersion({ settingsVersion: 7 }), 7);
});

test('0 → 1 keeps every key and adds the version', () => {
  const data = { cliPath: '/x', actions: [{ name: 'a' }], chatSettings: { threads: [] }, futureOption: 42 };
  assert.deepEqual(MIGRATIONS[0](structuredClone(data)), { ...data, settingsVersion: 1 });
});

test('1 → 2 moves the chat default model to the plugin options and keeps everything else', () => {
  const data = { settingsVersion: 1, cliPath: '/x', futureOption: 42, chatSettings: { threads: [{ id: 't' }], currentThreadId: 't', defaultChatModel: 'gpt-x', autoIncludeContext: false } };
  assert.deepEqual(migrate(structuredClone(data), 1), {
    settingsVersion: 2, cliPath: '/x', futureOption: 42, defaultChatModel: 'gpt-x',
    chatSettings: { threads: [{ id: 't' }], currentThreadId: 't', autoIncludeContext: false },
  });
});

test('1 → 2 without a chat default model only changes the version', () => {
  const data = { settingsVersion: 1, cliPath: '/x', chatSettings: { threads: [], currentThreadId: null } };
  assert.deepEqual(migrate(structuredClone(data), 1), { ...data, settingsVersion: 2 });
  assert.deepEqual(migrate({ settingsVersion: 1, chatSettings: 'broken' }, 1), { settingsVersion: 2, chatSettings: 'broken' });
});

test('1 → 2: a top-level defaultChatModel that is already there wins', () => {
  const data = { settingsVersion: 1, defaultChatModel: 'top', chatSettings: { defaultChatModel: 'inner' } };
  assert.deepEqual(migrate(structuredClone(data), 1), { settingsVersion: 2, defaultChatModel: 'top', chatSettings: {} });
});

test('version 0 data goes through both steps', () => {
  const data = { cliPath: '/x', chatSettings: { threads: [], defaultChatModel: 'gpt-x' } };
  assert.deepEqual(migrate(structuredClone(data), 0), { cliPath: '/x', settingsVersion: 2, defaultChatModel: 'gpt-x', chatSettings: { threads: [] } });
});

test('data already at the current version is unchanged', () => {
  const data = { settingsVersion: 2, cliPath: '/x', defaultChatModel: 'gpt-x' };
  assert.deepEqual(migrate(data, 2), data);
});
