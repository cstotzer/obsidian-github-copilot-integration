// Settings versions and migrations (ADR 0013).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SETTINGS_VERSION, MIGRATIONS, readVersion, migrate } = loadSource('core/settings/migrations.ts');

test('there is one migration step per version', () => {
  assert.equal(SETTINGS_VERSION, 3);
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
  assert.deepEqual(migrate(structuredClone(data), 0), { cliPath: '/x', settingsVersion: 3, defaultChatModel: 'gpt-x', chatSettings: { threads: [] } });
});

test('data already at the current version is unchanged', () => {
  const data = { settingsVersion: 3, cliPath: '/x', defaultChatModel: 'gpt-x', chatSettings: { threads: [{ id: 't', messages: [{ id: 'm', role: 'assistant', content: 'x\n\n_Cancelled_' }] }] } };
  assert.deepEqual(migrate(data, 3), data);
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

test('readVersion and the newer-version rule: version 4 data is newer than this plugin', () => {
  assert.equal(readVersion({ settingsVersion: 4 }), 4);
  assert.ok(readVersion({ settingsVersion: 4 }) > SETTINGS_VERSION);
});
