// PromptInput (chat-view-split, design.md Q1), without the chat view: the
// input's keys, taking the queue back and the prompts Up and Down recall.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeChatInput } = require('./helpers/fake-chat-input.cjs');

const { PromptInput } = loadSource('ui/chat/prompt-input.ts');
const { ChatQueue } = loadSource('core/chat/queue.ts');

const SEL = (name) => ({ text: name, sourceFile: name, path: `${name}.md`, fromLine: 1, toLine: 1 });

function setup({ saved = [] } = {}) {
  const { logger, entries } = recordingLogger();
  const queue = new ChatQueue(logger.forSource('chat-session'));
  const input = fakeChatInput();
  const calls = [];
  const state = { selection: null, renders: 0 };
  const prompt = new PromptInput({ log: (source) => logger.forSource(source) }, {
    input: () => input,
    queueLength: () => queue.items.length,
    takeAllQueued: (trigger) => queue.takeAll(trigger),
    takeQueued: (id) => queue.take(id, 'edit'),
    renderQueue: () => { state.renders++; },
    send: () => calls.push('send'),
    abort: () => calls.push('abort'),
    hasSelection: () => state.selection !== null,
    restoreSelection: (selection) => { state.selection = selection; },
  });
  if (saved.length) prompt.loadHistory([{ id: 't', model: 'auto', created: 0, updated: 0, messages: saved.map((content, i) => ({ id: `m${i}`, role: 'user', content, timestamp: i })) }]);
  return { prompt, queue, input, calls, state, entries };
}

test('prompt input: Enter sends and is handled; Escape stops and is left to the editor', () => {
  const { prompt, calls } = setup();
  assert.equal(prompt.onKey('Enter'), true);
  assert.equal(prompt.onKey('Escape'), false);
  assert.deepEqual(calls, ['send', 'abort']);
});

test('prompt input: loadHistory builds the recall list and logs it at debug', () => {
  const { prompt, entries } = setup({ saved: ['one', 'two'] });
  assert.deepEqual(prompt.history.entries, ['two', 'one']);
  const line = entries.find((e) => e.text.startsWith('Prompt history built'));
  assert.deepEqual([line.level, line.source], ['debug', 'chat-session']);
  assert.match(line.text, /"entries":2/);
});

test('prompt input: Up on the first line takes the queue back before it recalls', () => {
  const { prompt, queue, input, state } = setup({ saved: ['older'] });
  queue.add('queued one', null);
  queue.add('queued two', null);
  input.setText('');
  assert.equal(prompt.onKey('ArrowUp'), true);
  assert.match(input.text, /queued one/);
  assert.match(input.text, /queued two/);
  assert.equal(queue.items.length, 0);
  assert.ok(state.renders >= 1, 'the queue is redrawn');
  input.setText('');
  assert.equal(prompt.onKey('ArrowUp'), true);
  assert.equal(input.text, 'older', 'with an empty queue Up recalls');
});

test('prompt input: Down returns to the draft after a recall', () => {
  const { prompt, input } = setup({ saved: ['older'] });
  input.setText('draft');
  input.selectionStart = input.selectionEnd = 0;
  assert.equal(prompt.onKey('ArrowUp'), true);
  assert.equal(input.text, 'older');
  assert.equal(prompt.onKey('ArrowDown'), true);
  assert.equal(input.text, 'draft');
});

test('prompt input: take-back restores the first selection only without a chip', () => {
  const first = setup();
  first.queue.add('a', SEL('A'));
  first.queue.add('b', SEL('B'));
  first.prompt.takeBack(first.queue.takeAll('up'));
  assert.deepEqual(first.state.selection, SEL('A'));

  const second = setup();
  second.state.selection = SEL('own');
  second.queue.add('a', SEL('A'));
  second.prompt.takeBack(second.queue.takeAll('up'));
  assert.deepEqual(second.state.selection, SEL('own'), 'the input keeps its own');
});

test('prompt input: take-back with nothing taken only redraws: the walk goes on and the input is not focused', () => {
  const { prompt, input, state } = setup({ saved: ['older'] });
  prompt.onKey('ArrowUp');
  assert.equal(prompt.walk.active, true);
  prompt.takeBack([]);
  assert.equal(prompt.walk.active, true, 'nothing taken: the walk goes on');
  assert.equal(state.renders, 1);
  assert.equal(input.focused, 0);
});

test('prompt input: Edit moves one queued message into the input; an unknown id only redraws', () => {
  const { prompt, queue, input, state } = setup();
  queue.add('first', null);
  queue.add('second', null);
  prompt.editQueued(queue.items[1].id);
  assert.equal(input.text, 'second');
  assert.deepEqual(queue.items.map((m) => m.text), ['first']);
  const renders = state.renders;
  prompt.editQueued('nope');
  assert.equal(input.text, 'second');
  assert.equal(state.renders, renders + 1);
});

test('prompt input: put replaces the text, ends the walk and focuses; onEdit ends a walk', () => {
  const { prompt, input } = setup({ saved: ['older'] });
  prompt.onKey('ArrowUp');
  prompt.onEdit();
  assert.equal(prompt.walk.active, false);
  prompt.onKey('ArrowUp');
  prompt.put('from edit');
  assert.equal(prompt.walk.active, false);
  assert.equal(input.text, 'from edit');
  assert.ok(input.focused >= 1);
});

test('prompt input: record adds a prompt to the recall list', () => {
  const { prompt } = setup({ saved: ['old'] });
  prompt.record('new');
  assert.deepEqual(prompt.history.entries, ['new', 'old']);
});
