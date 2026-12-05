// ChatRunState (chat-view-split, design.md Q3): the five values of a chat view's run and its changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { ChatRunState } = loadSource('core/chat/run-state.ts');

function stateWithLog() {
  const run = new ChatRunState();
  const changes = [];
  run.onChange((change) => changes.push(change));
  return { run, changes };
}

test('run state: a new state runs nothing', () => {
  const run = new ChatRunState();
  assert.equal(run.currentThreadId, null);
  assert.equal(run.turnThreadId, null);
  assert.equal(run.turnActive, false);
  assert.equal(run.regenerateBusy, false);
  assert.equal(run.running, false);
  assert.equal(run.hasTurn, false);
  assert.equal(run.stopRequested, false);
  assert.deepEqual(run.heldThreadIds(), []);
});

test('run state: setCurrentThread sets the id and reports it', () => {
  const { run, changes } = stateWithLog();
  run.setCurrentThread('a');
  assert.equal(run.currentThreadId, 'a');
  run.setCurrentThread(null);
  assert.equal(run.currentThreadId, null);
  assert.deepEqual(changes, ['current-thread', 'current-thread']);
});

test('run state: startTurn sets the controller, the turn thread and the active flag, and reports turn-started with them set', () => {
  const run = new ChatRunState();
  const seen = [];
  run.onChange((change) => seen.push([change, run.hasTurn, run.turnThreadId, run.turnActive, run.running]));
  const signal = run.startTurn('t1');
  assert.equal(signal.aborted, false);
  assert.deepEqual(seen, [['turn-started', true, 't1', true, true]]);
});

test('run state: endTurn clears the turn and reports turn-ended', () => {
  const { run, changes } = stateWithLog();
  const signal = run.startTurn('t1');
  run.endTurn(signal);
  assert.equal(run.hasTurn, false);
  assert.equal(run.turnThreadId, null);
  assert.equal(run.turnActive, false);
  assert.deepEqual(changes, ['turn-started', 'turn-ended']);
});

test('run state: endTurn of an older turn leaves the newer turn\'s controller and thread, and the turn inactive as before', () => {
  const run = new ChatRunState();
  const older = run.startTurn('t1');
  const newer = run.startTurn('t2');
  run.endTurn(older);
  assert.equal(run.hasTurn, true, 'the newer controller stays');
  assert.equal(run.turnThreadId, 't2');
  assert.equal(run.turnActive, false);
  assert.equal(run.requestStop(), true);
  assert.equal(newer.aborted, true);
  assert.equal(older.aborted, false);
});

test('run state: requestStop aborts once and reports false the second time', () => {
  const { run, changes } = stateWithLog();
  const signal = run.startTurn('t1');
  assert.equal(run.requestStop(), true);
  assert.equal(signal.aborted, true);
  assert.equal(run.stopRequested, true);
  assert.equal(run.requestStop(), false);
  assert.deepEqual(changes, ['turn-started', 'stop-requested'], 'one change');
  run.endTurn(signal);
  assert.equal(run.stopRequested, false, 'a finished turn clears it');
});

test('run state: requestStop without a turn does nothing', () => {
  const { run, changes } = stateWithLog();
  assert.equal(run.requestStop(), false);
  assert.deepEqual(changes, []);
});

test('run state: a new turn clears an earlier stop request', () => {
  const run = new ChatRunState();
  run.startTurn('t1');
  run.requestStop();
  run.startTurn('t2');
  assert.equal(run.stopRequested, false);
});

test('run state: abortTurn passes the reason, aborts once and leaves stopRequested off', () => {
  const { run, changes } = stateWithLog();
  const signal = run.startTurn('t1');
  const reason = new Error('lost');
  run.abortTurn(reason);
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason, reason);
  assert.equal(run.stopRequested, false);
  run.abortTurn(new Error('again'));
  assert.equal(signal.reason, reason, 'the first reason stays');
  assert.equal(run.requestStop(), false, 'Stop finds it aborted');
  assert.deepEqual(changes, ['turn-started']);
});

test('run state: abortTurn without a reason aborts with the default reason; without a turn it does nothing', () => {
  const run = new ChatRunState();
  run.abortTurn();
  const signal = run.startTurn('t1');
  run.abortTurn();
  assert.equal(signal.aborted, true);
  assert.equal(signal.reason.name, 'AbortError');
});

test('run state: setRegenerateBusy sets running without a turn and reports regenerate-busy', () => {
  const { run, changes } = stateWithLog();
  run.setRegenerateBusy(true);
  assert.equal(run.regenerateBusy, true);
  assert.equal(run.running, true);
  assert.equal(run.turnActive, false);
  assert.equal(run.hasTurn, false);
  run.setRegenerateBusy(false);
  assert.equal(run.running, false);
  assert.deepEqual(changes, ['regenerate-busy', 'regenerate-busy']);
});

test('run state: heldThreadIds names the shown and the running conversation, without nulls', () => {
  const run = new ChatRunState();
  run.setCurrentThread('a');
  assert.deepEqual(run.heldThreadIds(), ['a']);
  const signal = run.startTurn('b');
  assert.deepEqual(run.heldThreadIds(), ['a', 'b']);
  run.setCurrentThread('b');
  assert.deepEqual(run.heldThreadIds(), ['b', 'b'], 'both ids as before: no duplicate is dropped');
  run.endTurn(signal);
  run.setCurrentThread(null);
  assert.deepEqual(run.heldThreadIds(), []);
});

test('run state: unsubscribe stops the calls', () => {
  const run = new ChatRunState();
  const changes = [];
  const stop = run.onChange((change) => changes.push(change));
  run.setCurrentThread('a');
  stop();
  run.setCurrentThread('b');
  assert.deepEqual(changes, ['current-thread']);
});

test('run state: ChatClosed is recognised by name, also from another loaded copy of the module', () => {
  const first = loadSource('core/chat/run-state.ts');
  const second = loadSource('core/chat/run-state.ts');
  const reason = new first.ChatClosed();
  assert.equal(second.isChatClosed(reason), true);
  assert.equal(first.isChatClosed(new Error('x')), false);
  assert.equal(first.isChatClosed('ChatClosed'), false);
  const run = new first.ChatRunState();
  const signal = run.startTurn('t');
  run.abortTurn(reason);
  assert.equal(second.isChatClosed(signal.reason), true);
});
