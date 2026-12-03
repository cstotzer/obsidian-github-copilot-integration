// The chat queue model and the Up decision (chat-queue, design.md Decisions 1,
// 4 and 8): pure core, unit-tested with the recording Log.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { ChatQueue, turnEnding, takeBackText } = loadSource('core/chat/queue.ts');
const { caretOf, upAction, downAction } = loadSource('core/chat/input-keys.ts');

function queueWithLog() {
  const { logger, entries } = recordingLogger();
  let n = 0;
  const queue = new ChatQueue(logger.forSource('chat-session'), () => `q${++n}`);
  return { queue, entries };
}

const texts = (queue) => queue.items.map((m) => m.text);
const NOT_COMPLETED = ['cancelled', 'failed', 'inactive', 'runtime-lost', 'not-connected'];

// ── ChatQueue ─────────────────────────────────────────────────────────────────

test('queue: add trims, returns null for a blank text, and keeps the order', () => {
  const { queue } = queueWithLog();
  const first = queue.add('  First  ', null);
  assert.equal(first.text, 'First');
  assert.equal(first.selection, null);
  assert.equal(queue.add('   ', null), null);
  assert.equal(queue.add('', null), null);
  const sel = { text: 'words', sourceFile: 'Plan' };
  const second = queue.add('Second', sel);
  assert.deepEqual(second.selection, sel);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(texts(queue), ['First', 'Second']);
});

test('queue: takeAll returns all in order, empties the queue and ends held', () => {
  const { queue } = queueWithLog();
  queue.add('A', null);
  queue.add('B', null);
  queue.turnStarted();
  queue.turnEnded('cancelled');
  assert.equal(queue.held, true);
  assert.deepEqual(queue.takeAll('up').map((m) => m.text), ['A', 'B']);
  assert.deepEqual(queue.items, []);
  assert.equal(queue.held, false);
  assert.deepEqual(queue.takeAll('up'), []);
});

test('queue: take(id) removes one, and held ends only when it was the last', () => {
  const { queue } = queueWithLog();
  const a = queue.add('A', null);
  const b = queue.add('B', null);
  queue.turnStarted();
  queue.turnEnded('failed');
  assert.equal(queue.take(b.id, 'edit').text, 'B');
  assert.deepEqual(texts(queue), ['A']);
  assert.equal(queue.held, true);
  assert.equal(queue.take('nope', 'edit'), null);
  assert.equal(queue.take(a.id, 'edit').text, 'A');
  assert.equal(queue.held, false);
});

test('queue: turnEnded(completed) returns the first and leaves the rest', () => {
  const { queue } = queueWithLog();
  queue.add('A', null);
  queue.add('B', null);
  queue.turnStarted();
  assert.equal(queue.turnRunning, true);
  assert.equal(queue.turnEnded('completed').text, 'A');
  assert.equal(queue.turnRunning, false);
  assert.deepEqual(texts(queue), ['B']);
  assert.equal(queue.held, false);
  queue.turnStarted();
  assert.equal(queue.turnEnded('completed').text, 'B');
  queue.turnStarted();
  assert.equal(queue.turnEnded('completed'), null);
});

test('queue: every ending other than completed returns null and holds a non-empty queue, and holds nothing when empty', () => {
  for (const ending of NOT_COMPLETED) {
    const { queue } = queueWithLog();
    queue.turnStarted();
    assert.equal(queue.turnEnded(ending), null, ending);
    assert.equal(queue.held, false, `${ending}: empty queue is not held`);

    queue.add('A', null);
    queue.turnStarted();
    assert.equal(queue.turnEnded(ending), null, ending);
    assert.equal(queue.held, true, ending);
    assert.deepEqual(texts(queue), ['A'], ending);
  }
});

test('queue: a held queue returns null after a completed turn', () => {
  const { queue } = queueWithLog();
  queue.add('A', null);
  queue.turnStarted();
  queue.turnEnded('cancelled');
  queue.turnStarted();
  assert.equal(queue.turnEnded('completed'), null);
  assert.equal(queue.held, true);
  assert.deepEqual(texts(queue), ['A']);
});

test('queue: add while held keeps the queue held, after the held messages', () => {
  const { queue } = queueWithLog();
  queue.add('A', null);
  queue.turnStarted();
  queue.turnEnded('cancelled');
  queue.add('B', null);
  assert.equal(queue.held, true);
  assert.deepEqual(texts(queue), ['A', 'B']);
});

test('queue: play(id) returns the message only when held and no turn runs; the others stay held', () => {
  const { queue } = queueWithLog();
  const a = queue.add('A', null);
  const b = queue.add('B', null);
  assert.equal(queue.play(a.id), null, 'not held');
  queue.turnStarted();
  queue.turnEnded('cancelled');
  queue.turnStarted();
  assert.equal(queue.play(b.id), null, 'a turn runs');
  queue.turnEnded('cancelled');
  assert.equal(queue.play('nope'), null);
  assert.equal(queue.play(b.id).text, 'B');
  assert.deepEqual(texts(queue), ['A']);
  assert.equal(queue.held, true);
  queue.turnStarted();
  assert.equal(queue.turnEnded('completed'), null, 'a played turn does not restart sending');
  assert.equal(queue.held, true);
  assert.equal(queue.play(a.id).text, 'A');
  assert.equal(queue.held, false, 'empty: no longer held');
});

test('turnEnding maps runtimeLost, notConnected and each status', () => {
  assert.equal(turnEnding({ status: 'failed', text: '', runtimeLost: true }, false), 'runtime-lost');
  assert.equal(turnEnding({ status: 'failed', text: '', error: 'x' }, true), 'not-connected');
  for (const status of ['completed', 'cancelled', 'failed', 'inactive']) {
    assert.equal(turnEnding({ status, text: '' }, false), status);
  }
});

test('takeBackText joins with a blank line, before a current input that is not blank', () => {
  const taken = [{ id: '1', text: 'A', selection: null }, { id: '2', text: 'B', selection: null }];
  assert.equal(takeBackText(taken, ''), 'A\n\nB');
  assert.equal(takeBackText(taken, '  \n '), 'A\n\nB');
  assert.equal(takeBackText(taken, 'C'), 'A\n\nB\n\nC');
});

// ── caretOf / upAction ────────────────────────────────────────────────────────

test('caretOf: first and last line of a multi-line text, a single line, and a selection', () => {
  const text = 'one\ntwo\nthree';
  assert.deepEqual(caretOf(text, 0, 0), { onFirstLine: true, onLastLine: false, hasSelection: false });
  assert.deepEqual(caretOf(text, 3, 3), { onFirstLine: true, onLastLine: false, hasSelection: false });
  assert.deepEqual(caretOf(text, 5, 5), { onFirstLine: false, onLastLine: false, hasSelection: false });
  assert.deepEqual(caretOf(text, 9, 9), { onFirstLine: false, onLastLine: true, hasSelection: false });
  assert.deepEqual(caretOf(text, text.length, text.length), { onFirstLine: false, onLastLine: true, hasSelection: false });
  assert.deepEqual(caretOf('single', 2, 2), { onFirstLine: true, onLastLine: true, hasSelection: false });
  assert.deepEqual(caretOf('', 0, 0), { onFirstLine: true, onLastLine: true, hasSelection: false });
  assert.equal(caretOf(text, 0, 2).hasSelection, true);
});

test('upAction: take-back-queue only on the first line, with no selection and a non-empty queue', () => {
  const first = { onFirstLine: true, onLastLine: false, hasSelection: false };
  assert.equal(upAction(first, 1), 'take-back-queue');
  assert.equal(upAction({ ...first, onFirstLine: false }, 2), 'default');
  assert.equal(upAction({ ...first, hasSelection: true }, 2), 'default');
});

// prompt-recall, design.md Decision 3: the queue first, then recall.
test('upAction: take-back-queue with a non-empty queue, recall-older with an empty one, default off the first line or with a selection', () => {
  const first = { onFirstLine: true, onLastLine: false, hasSelection: false };
  assert.equal(upAction(first, 2), 'take-back-queue');
  assert.equal(upAction(first, 0), 'recall-older');
  assert.equal(upAction({ ...first, onFirstLine: false }, 0), 'default');
  assert.equal(upAction({ ...first, hasSelection: true }, 0), 'default');
});

test('downAction: recall-newer only on the last line with no selection', () => {
  const last = { onFirstLine: false, onLastLine: true, hasSelection: false };
  assert.equal(downAction(last), 'recall-newer');
  assert.equal(downAction({ ...last, onLastLine: false }), 'default');
  assert.equal(downAction({ ...last, hasSelection: true }), 'default');
});

test('a one-line input is on both lines: Up recalls older, Down recalls newer', () => {
  const caret = caretOf('one line', 4, 4);
  assert.equal(upAction(caret, 0), 'recall-older');
  assert.equal(downAction(caret), 'recall-newer');
  const empty = caretOf('', 0, 0);
  assert.equal(upAction(empty, 0), 'recall-older');
  assert.equal(downAction(empty), 'recall-newer');
});

// ── Logging (design.md Decision 8) ────────────────────────────────────────────

const parse = (entry) => {
  const i = entry.text.indexOf(' {');
  return { level: entry.level, source: entry.source, text: i < 0 ? entry.text : entry.text.slice(0, i), details: i < 0 ? undefined : JSON.parse(entry.text.slice(i + 1)) };
};

test('log: queuing, sending and playing are logged at debug with counts', () => {
  const { queue, entries } = queueWithLog();
  queue.add('A', null);
  queue.add('B', null);
  queue.turnStarted();
  queue.turnEnded('completed');
  const lines = entries.map(parse);
  assert.deepEqual(lines, [
    { level: 'debug', source: 'chat-session', text: 'Message queued', details: { length: 1 } },
    { level: 'debug', source: 'chat-session', text: 'Message queued', details: { length: 2 } },
    { level: 'debug', source: 'chat-session', text: 'Sending queued message', details: { remaining: 1 } },
  ]);
  entries.length = 0;
  queue.turnStarted();
  queue.turnEnded('cancelled');
  queue.add('C', null);
  const c = queue.items[1];
  entries.length = 0;
  queue.play(c.id);
  assert.deepEqual(entries.map(parse), [{ level: 'debug', source: 'chat-session', text: 'Held message played', details: { held: 1 } }]);
});

test('log: "Queue held" is logged once at info with count and reason, and not again after a played turn that fails', () => {
  const { queue, entries } = queueWithLog();
  const a = queue.add('A', null);
  queue.add('B', null);
  queue.add('C', null);
  queue.turnStarted();
  queue.turnEnded('cancelled');
  queue.play(a.id);
  queue.turnStarted();
  queue.turnEnded('failed');
  const held = entries.map(parse).filter((e) => e.text === 'Queue held');
  assert.deepEqual(held, [{ level: 'info', source: 'chat-session', text: 'Queue held', details: { count: 3, reason: 'cancelled' } }]);
});

test('log: "Queued messages taken back" names the trigger and count; an empty take-back logs nothing', () => {
  for (const trigger of ['up', 'edit', 'new-conversation']) {
    const { queue, entries } = queueWithLog();
    queue.takeAll(trigger);
    assert.equal(queue.take('nope', trigger), null);
    assert.deepEqual(entries, [], `${trigger}: nothing logged for an empty take-back`);
    const a = queue.add('A', null);
    queue.add('B', null);
    entries.length = 0;
    if (trigger === 'edit') {
      queue.take(a.id, trigger);
      assert.deepEqual(entries.map(parse), [{ level: 'debug', source: 'chat-session', text: 'Queued messages taken back', details: { count: 1, trigger } }]);
    } else {
      queue.takeAll(trigger);
      assert.deepEqual(entries.map(parse), [{ level: 'debug', source: 'chat-session', text: 'Queued messages taken back', details: { count: 2, trigger } }]);
    }
  }
});

test('log: no queue line holds a message text or its selection', () => {
  const { queue, entries } = queueWithLog();
  const a = queue.add('secret-text-1', { text: 'secret-selection', sourceFile: 'secret-file' });
  queue.add('secret-text-2', null);
  queue.add('secret-text-3', null);
  queue.turnStarted();
  queue.turnEnded('completed');
  queue.turnStarted();
  queue.turnEnded('runtime-lost');
  queue.play(queue.items[0].id);
  queue.turnStarted();
  queue.turnEnded('not-connected');
  queue.take(queue.items[0].id, 'edit');
  queue.add('secret-text-4', null);
  queue.takeAll('up');
  assert.ok(a);
  assert.ok(entries.length >= 6, `${entries.length} lines`);
  for (const e of entries) assert.ok(!/secret/.test(e.text), e.text);
});

// ── ChatQueue.hold (message-regenerate, design.md Decision 7) ──

test('queue: hold holds a non-empty queue with no turn running and logs "Queue held" with the reason, no text', () => {
  const { queue, entries } = queueWithLog();
  queue.add('secret words', null);
  queue.add('more', null);
  queue.hold('regenerate-failed');
  assert.equal(queue.held, true);
  const lines = entries.filter((e) => e.text.startsWith('Queue held'));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].level, 'info');
  assert.equal(lines[0].text, 'Queue held {"count":2,"reason":"regenerate-failed"}');
  assert.doesNotMatch(lines[0].text, /secret/);
});

test('queue: hold does nothing on an empty queue, an already held queue, or while a turn runs', () => {
  const empty = queueWithLog();
  empty.queue.hold('regenerate-failed');
  assert.equal(empty.queue.held, false);
  assert.equal(empty.entries.filter((e) => e.text.startsWith('Queue held')).length, 0);

  const held = queueWithLog();
  held.queue.add('a', null);
  held.queue.hold('regenerate-failed');
  held.queue.hold('regenerate-failed');
  assert.equal(held.entries.filter((e) => e.text.startsWith('Queue held')).length, 1, 'no second line');

  const running = queueWithLog();
  running.queue.add('a', null);
  running.queue.turnStarted();
  running.queue.hold('regenerate-failed');
  assert.equal(running.queue.held, false);
  assert.equal(running.entries.filter((e) => e.text.startsWith('Queue held')).length, 0);
});
