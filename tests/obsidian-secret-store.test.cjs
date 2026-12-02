// "Environment variables" in Obsidian's secret storage
// (src/adapters/obsidian/secret-store.ts; design.md of
// cli-environment-and-discovery, Decision 6), with a stubbed App.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { ObsidianSecretStore } = loadSource('adapters/obsidian/secret-store.ts');

function storage() {
  const secrets = new Map();
  return { secrets, setSecret: (id, v) => secrets.set(id, v), getSecret: (id) => secrets.get(id) ?? null, listSecrets: () => [...secrets.keys()] };
}

test('available with app.secretStorage: get, set and onChange for the id', () => {
  const s = storage();
  const store = new ObsidianSecretStore({ secretStorage: s });
  assert.equal(store.available, true);
  assert.equal(store.get('copilot-agents-cli-environment'), null);
  const seen = [];
  const stop = store.onChange('copilot-agents-cli-environment', (v) => seen.push(v));
  store.onChange('other', () => seen.push('wrong'));
  store.set('copilot-agents-cli-environment', 'A=1');
  assert.equal(s.secrets.get('copilot-agents-cli-environment'), 'A=1');
  assert.equal(store.get('copilot-agents-cli-environment'), 'A=1');
  stop();
  store.set('copilot-agents-cli-environment', 'A=2');
  assert.deepEqual(seen, ['A=1']);
});

test('not available without app.secretStorage (Obsidian before 1.11.4): get is null, set does nothing', () => {
  const store = new ObsidianSecretStore({});
  assert.equal(store.available, false);
  assert.equal(store.get('x'), null);
  assert.doesNotThrow(() => store.set('x', 'v'));
});
