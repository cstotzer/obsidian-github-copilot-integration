// The plugin's commands (chat-commands, slash-menu design.md Decisions 1 and 5).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { CommandRegistry } = loadSource('core/commands/registry.ts');
const { pluginCommandSource, helpMarkdown } = loadSource('core/commands/plugin-commands.ts');

const state = { busy: false, hasConversation: true };

function setup() {
  const calls = [];
  const actions = {
    newConversation: () => calls.push('new'),
    openHistory: () => calls.push('history'),
    renameTo: (title) => calls.push(['renameTo', title]),
    openRename: () => calls.push('openRename'),
  };
  const registry = new CommandRegistry(recordingLogger().logger.forSource('chat-commands'));
  registry.register(pluginCommandSource(actions, () => registry));
  return { registry, calls };
}

test('plugin commands: the four built-ins, all running while a turn runs', () => {
  const { registry } = setup();
  assert.deepEqual(registry.list().map((c) => c.name).sort(), ['help', 'history', 'new', 'rename']);
  for (const c of registry.list()) {
    assert.equal(c.source, 'plugin');
    assert.equal(c.whileBusy, 'run');
    assert.deepEqual(c.available({ busy: true, hasConversation: false }), { ok: true });
  }
  const rename = registry.find('rename');
  assert.equal(rename.inputHint, '[title]');
  assert.equal(rename.description, 'Rename this conversation');
  assert.equal(registry.find('new').description, 'Start a new conversation');
  assert.equal(registry.find('help').description, 'Show the commands');
  assert.equal(registry.find('history').description, 'Open the conversation history');
});

test('plugin commands: each calls its action and returns none', async () => {
  const { registry, calls } = setup();
  const ctx = { state };
  assert.deepEqual(await registry.find('new').run('', ctx), { kind: 'none' });
  assert.deepEqual(await registry.find('history').run('', ctx), { kind: 'none' });
  assert.deepEqual(await registry.find('rename').run('Q4 plan', ctx), { kind: 'none' });
  assert.deepEqual(await registry.find('rename').run('', ctx), { kind: 'none' });
  assert.deepEqual(calls, ['new', 'history', ['renameTo', 'Q4 plan'], 'openRename']);
});

test('plugin commands: /help returns a block listing the four under "Plugin"', async () => {
  const { registry } = setup();
  const result = await registry.find('help').run('', { state });
  assert.equal(result.kind, 'block');
  assert.match(result.markdown, /Plugin/);
  for (const name of ['/new', '/help', '/history', '/rename [title]']) assert.ok(result.markdown.includes(name), name);
  assert.ok(result.markdown.includes('Start a new conversation'));
});

test('help: groups by source and leaves out a command that cannot run now', () => {
  const { registry } = setup();
  registry.register({
    id: 'cli',
    commands: () => [
      { name: 'compact', aliases: [], description: 'Compact', input: 'none', source: 'cli', whileBusy: 'queue', available: () => ({ ok: true }), run: async () => ({ kind: 'none' }) },
      { name: 'later', aliases: [], description: 'Later', input: 'none', source: 'cli', whileBusy: 'queue', available: () => ({ ok: false, reason: 'after the reply' }), run: async () => ({ kind: 'none' }) },
    ],
  });
  const text = helpMarkdown(registry, state);
  assert.ok(text.indexOf('Plugin') < text.indexOf('Copilot CLI'));
  assert.ok(text.includes('/compact'));
  assert.ok(!text.includes('/later'));
});

test('help: while a turn runs, a command that waits for the reply is left out (slash-menu verify 6.4)', () => {
  const { registry } = setup();
  registry.register({
    id: 'cli',
    commands: () => [{ name: 'compact', aliases: [], description: 'Compact', input: 'none', source: 'cli', whileBusy: 'queue', available: () => ({ ok: true }), run: async () => ({ kind: 'none' }) }],
  });
  assert.ok(!helpMarkdown(registry, { ...state, busy: true }).includes('/compact'));
  assert.ok(helpMarkdown(registry, { ...state, busy: true }).includes('/new'));
});
