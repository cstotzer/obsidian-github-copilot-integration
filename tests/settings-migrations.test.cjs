// Settings versions and migrations (ADR 0013).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SETTINGS_VERSION, MIGRATIONS, readVersion, migrate } = loadSource('core/settings/migrations.ts');

test('there is one migration step per version', () => {
  assert.equal(SETTINGS_VERSION, 5);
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
  assert.deepEqual(MIGRATIONS[1](structuredClone(data)), {
    settingsVersion: 2, cliPath: '/x', futureOption: 42, defaultChatModel: 'gpt-x',
    chatSettings: { threads: [{ id: 't' }], currentThreadId: 't', autoIncludeContext: false },
  });
});

test('1 → 2 without a chat default model only changes the version', () => {
  const data = { settingsVersion: 1, cliPath: '/x', chatSettings: { threads: [], currentThreadId: null } };
  assert.deepEqual(MIGRATIONS[1](structuredClone(data)), { ...data, settingsVersion: 2 });
  assert.deepEqual(MIGRATIONS[1]({ settingsVersion: 1, chatSettings: 'broken' }), { settingsVersion: 2, chatSettings: 'broken' });
});

test('1 → 2: a top-level defaultChatModel that is already there wins', () => {
  const data = { settingsVersion: 1, defaultChatModel: 'top', chatSettings: { defaultChatModel: 'inner' } };
  assert.deepEqual(MIGRATIONS[1](structuredClone(data)), { settingsVersion: 2, defaultChatModel: 'top', chatSettings: {} });
});

test('version 0 data goes through every step', () => {
  const data = { cliPath: '/x', chatSettings: { threads: [], defaultChatModel: 'gpt-x' } };
  assert.deepEqual(migrate(structuredClone(data), 0), { cliPath: '/x', settingsVersion: 5, defaultChatModel: 'gpt-x', chatSettings: {} });
});

test('data already at the current version is unchanged', () => {
  const data = { settingsVersion: 5, cliPath: '/x', defaultChatModel: 'gpt-x', vaultToolsEnabled: true, chatSettings: { autoIncludeContext: false, threads: 'kept at 5' } };
  assert.deepEqual(migrate(data, 5), data);
});

// ── 2 → 3 (chat-transcript) ──────────────────────────────────────────────────

const v2 = (messages) => ({ settingsVersion: 2, cliPath: '/x', chatSettings: { threads: [{ id: 't', model: 'auto', messages, created: 0, updated: 0, extra: 1 }], currentThreadId: 't', autoIncludeContext: true } });
const step3 = (messages) => MIGRATIONS[2](structuredClone(v2(messages))).chatSettings.threads[0].messages;
const reply = (content, extra = {}) => ({ id: 'r', role: 'assistant', content, timestamp: 5, ...extra });

test('2 → 3: a completed reply becomes one text item; everything else is kept', () => {
  const data = v2([reply('# Hi\n\nThere')]);
  const out = MIGRATIONS[2](structuredClone(data));
  assert.equal(out.settingsVersion, 3);
  assert.equal(out.cliPath, '/x');
  assert.equal(out.chatSettings.threads[0].extra, 1);
  assert.deepEqual(out.chatSettings.threads[0].messages[0], {
    ...reply('# Hi\n\nThere'),
    items: [{ kind: 'text', id: 'r-0', markdown: '# Hi\n\nThere', streaming: false, at: 5 }],
    turn: { status: 'completed' },
  });
});

test('2 → 3: a cancelled reply keeps its text; the note becomes a notice and leaves the content', () => {
  const [m] = step3([reply('Part one.\n\n_Cancelled_')]);
  assert.equal(m.content, 'Part one.');
  assert.deepEqual(m.items.map((i) => [i.kind, i.notice ?? i.markdown]), [['text', 'Part one.'], ['notice', 'cancelled']]);
  assert.equal(m.items[1].text, 'Cancelled');
  assert.deepEqual(m.turn, { status: 'cancelled' });
});

test('2 → 3: an error note alone gives only an error notice and empty content', () => {
  const [m] = step3([reply('_Error: model unavailable_')]);
  assert.equal(m.content, '');
  assert.deepEqual(m.items, [{ kind: 'notice', id: 'r-note', notice: 'error', text: 'Error: model unavailable', at: 5 }]);
  assert.deepEqual(m.turn, { status: 'failed' });
});

test('2 → 3: the inactivity error is inactive; the crash note is stopped-unexpectedly', () => {
  const [inactive, crashed] = step3([
    reply('_Error: Copilot did not respond for 5 minutes._'),
    reply('Some text\n\n_Copilot stopped unexpectedly_', { id: 'c' }),
  ]);
  assert.deepEqual(inactive.turn, { status: 'inactive' });
  assert.equal(inactive.items[0].notice, 'inactive');
  assert.deepEqual(crashed.turn, { status: 'stopped-unexpectedly' });
  assert.equal(crashed.content, 'Some text');
  assert.equal(crashed.items[1].text, 'Copilot stopped unexpectedly');
});

test('2 → 3: user messages, replies that already have items, and malformed data are unchanged', () => {
  const user = { id: 'u', role: 'user', content: '_Cancelled_', timestamp: 1 };
  const done = reply('x', { items: [] });
  assert.deepEqual(step3([user, done, 'junk']), [user, done, 'junk']);
  assert.deepEqual(MIGRATIONS[2]({ settingsVersion: 2, chatSettings: 'broken' }), { settingsVersion: 3, chatSettings: 'broken' });
  assert.deepEqual(MIGRATIONS[2]({ settingsVersion: 2 }), { settingsVersion: 3 });
});

test('2 → 3: italic text that is not a note at the end stays text', () => {
  const [m] = step3([reply('This is _important_')]);
  assert.equal(m.content, 'This is _important_');
  assert.deepEqual(m.turn, { status: 'completed' });
});

// ── 3 → 4 (vault-write-toggle) ───────────────────────────────────────────────

const threads = [{ id: 't', model: 'auto', messages: [{ id: 'm', role: 'user', content: 'hi', timestamp: 1 }], created: 0, updated: 0 }];
const v3 = (extra = {}) => ({
  settingsVersion: 3, cliPath: '/x', defaultChatModel: 'gpt-x', vaultToolsFolders: ['Projects'], futureOption: { x: 1 },
  chatSettings: { threads: structuredClone(threads), currentThreadId: 't', autoIncludeContext: true },
  ...extra,
});
const others = (data) => {
  const rest = { ...data };
  for (const key of ['settingsVersion', 'vaultToolsEnabled', 'vaultWriteToolsEnabled']) delete rest[key];
  return rest;
};

test('3 → 4: a boolean vaultToolsEnabled moves to vaultWriteToolsEnabled', () => {
  for (const value of [true, false]) {
    const data = v3({ vaultToolsEnabled: value });
    const out = MIGRATIONS[3](structuredClone(data));
    assert.equal(out.settingsVersion, 4);
    assert.equal(out.vaultWriteToolsEnabled, value);
    assert.equal('vaultToolsEnabled' in out, false, 'the old key is gone');
    assert.deepEqual(others(out), others(data), 'every other key is unchanged');
    assert.deepEqual(out.chatSettings.threads, threads);
  }
});

test('3 → 4: without vaultToolsEnabled no new key is added', () => {
  const data = v3();
  const out = MIGRATIONS[3](structuredClone(data));
  assert.deepEqual(out, { ...data, settingsVersion: 4 });
  assert.equal('vaultWriteToolsEnabled' in out, false);
});

test('3 → 4: a non-boolean vaultToolsEnabled is dropped and adds no new key', () => {
  for (const value of ['no', 1, null]) {
    const data = v3({ vaultToolsEnabled: value });
    const out = MIGRATIONS[3](structuredClone(data));
    assert.equal('vaultToolsEnabled' in out, false, JSON.stringify(value));
    assert.equal('vaultWriteToolsEnabled' in out, false, JSON.stringify(value));
    assert.equal(out.settingsVersion, 4);
    assert.deepEqual(others(out), others(data));
  }
});

test('3 → 4: an existing vaultWriteToolsEnabled wins; the old key still goes', () => {
  const out = MIGRATIONS[3](structuredClone(v3({ vaultToolsEnabled: true, vaultWriteToolsEnabled: false })));
  assert.equal(out.vaultWriteToolsEnabled, false);
  assert.equal('vaultToolsEnabled' in out, false);
});

test('3 → 4: migrate from version 3 to 4 runs the step', () => {
  const data = v3({ vaultToolsEnabled: false });
  const out = migrate(structuredClone(data), 3, 4);
  assert.equal(out.settingsVersion, 4);
  assert.equal(out.vaultWriteToolsEnabled, false);
  assert.equal('vaultToolsEnabled' in out, false);
  assert.deepEqual(others(out), others(data));
});

test('readVersion and the newer-version rule: version 6 data is newer than this plugin', () => {
  assert.equal(readVersion({ settingsVersion: 6 }), 6);
  assert.ok(readVersion({ settingsVersion: 6 }) > SETTINGS_VERSION);
});

// ── 4 → 5 (conversation-store) ───────────────────────────────────────────────

const v4 = { settingsVersion: 4, cliPath: '/x', futureOption: { y: 1 }, chatSettings: { threads: [{ id: 't' }], currentThreadId: 't', autoIncludeContext: false, extra: 2 } };

test('4 → 5 removes the conversations and the current id from the chat data and keeps every other key', () => {
  const input = structuredClone(v4);
  const out = MIGRATIONS[4](input);
  assert.deepEqual(out, { settingsVersion: 5, cliPath: '/x', futureOption: { y: 1 }, chatSettings: { autoIncludeContext: false, extra: 2 } });
  assert.deepEqual(input, v4, 'the step is pure: its input is unchanged');
});

test('4 → 5 with chat data that is not an object, or no chat data, only changes the version', () => {
  assert.deepEqual(MIGRATIONS[4]({ settingsVersion: 4, chatSettings: 'broken' }), { settingsVersion: 5, chatSettings: 'broken' });
  assert.deepEqual(MIGRATIONS[4]({ settingsVersion: 4, cliPath: '/x' }), { settingsVersion: 5, cliPath: '/x' });
});

test('migrate stops at `to`: version 3 data migrated to 4 keeps its conversations', () => {
  const data = { settingsVersion: 3, vaultToolsEnabled: true, chatSettings: { threads: [{ id: 't', messages: [] }], currentThreadId: 't' } };
  const out = migrate(structuredClone(data), 3, 4);
  assert.equal(out.settingsVersion, 4);
  assert.deepEqual(out.chatSettings, data.chatSettings);
  assert.equal(migrate(structuredClone(out), 4).settingsVersion, 5);
  assert.deepEqual(migrate(structuredClone(v4), 4, 4), v4, 'from = to changes nothing');
});
