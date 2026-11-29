// The lock of runtime-connection ("Start, stop and Reconnect run one at a time").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { SerialQueue } = loadSource('core/runtime/serial-queue.ts');

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

function queue() {
  const { logger, entries } = recordingLogger();
  let clock = 0;
  const q = new SerialQueue(logger.forSource('runtime-connection'), () => clock);
  return { q, entries, advance: (ms) => { clock += ms; } };
}

test('tasks run one after the other, in order', async () => {
  const { q } = queue();
  const order = [];
  const first = deferred();
  const a = q.run('start', async () => { order.push('a begins'); await first.promise; order.push('a ends'); return 'a'; });
  const b = q.run('reconnect', async () => { order.push('b'); return 'b'; });
  await flush();
  assert.deepEqual(order, ['a begins']);
  first.resolve();
  assert.equal(await a, 'a');
  assert.equal(await b, 'b');
  assert.deepEqual(order, ['a begins', 'a ends', 'b']);
});

test('a failing task rejects its own caller and does not block the next', async () => {
  const { q } = queue();
  const failing = q.run('start', async () => { throw new Error('boom'); });
  const next = q.run('stop', async () => 'stopped');
  await assert.rejects(failing, /boom/);
  assert.equal(await next, 'stopped');
});

test('busy while a task runs or waits, idle afterwards', async () => {
  const { q } = queue();
  assert.equal(q.busy, false);
  const gate = deferred();
  const a = q.run('start', () => gate.promise);
  assert.equal(q.busy, true);
  gate.resolve();
  await a;
  await flush();
  assert.equal(q.busy, false);
});

test('log: a task that has to wait logs at debug what it waits for and how long it waited', async () => {
  const { q, entries, advance } = queue();
  const gate = deferred();
  const a = q.run('start', () => gate.promise);
  await flush();
  const b = q.run('reconnect', async () => {});
  advance(250);
  gate.resolve();
  await a;
  await b;
  const lines = entries.filter((e) => e.source === 'runtime-connection').map((e) => `${e.level} ${e.text}`);
  assert.deepEqual(lines, ['debug Waiting for start before reconnect', 'debug reconnect started after 250 ms']);
});

test('log: a task that does not wait logs nothing', async () => {
  const { q, entries } = queue();
  await q.run('start', async () => {});
  assert.deepEqual(entries, []);
});
