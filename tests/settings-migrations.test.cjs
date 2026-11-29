// Settings versions and migrations (ADR 0013).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SETTINGS_VERSION, MIGRATIONS, readVersion, migrate } = loadSource('core/settings/migrations.ts');

test('there is one migration step per version', () => {
  assert.equal(SETTINGS_VERSION, 1);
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
  const migrated = migrate(structuredClone(data), 0);
  assert.deepEqual(migrated, { ...data, settingsVersion: 1 });
});

test('data already at the current version is unchanged', () => {
  const data = { settingsVersion: 1, cliPath: '/x' };
  assert.deepEqual(migrate(data, 1), data);
});
