// SessionCleanup (conversation-delete, design.md Decision 3; ADR 0027): the
// Copilot sessions of deleted conversations are deleted whenever Copilot is
// ready; gone counts as deleted; three failures give up; not running waits.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { SessionCleanup, MAX_DELETE_ATTEMPTS } = loadSource('core/conversation-history/session-cleanup.ts');
const { RuntimeNotRunning } = loadSource('core/runtime/state.ts');

/** A pending list like the store's, and a runtime whose answers are set per id. */
function setup(ids, { answers = {}, attempts = {} } = {}) {
  const { logger, entries } = recordingLogger();
  let pending = ids.map((id) => ({ id, attempts: attempts[id] ?? 0 }));
  const list = {
    saves: 0,
    pendingSessions: () => pending.map((p) => ({ ...p })),
    sessionDeleted: (id) => { pending = pending.filter((p) => p.id !== id); },
    sessionDeleteFailed: (id, limit) => {
      const e = pending.find((p) => p.id === id);
      e.attempts++;
      const n = e.attempts;
      if (n >= limit) pending = pending.filter((p) => p.id !== id);
      return n;
    },
    saveIndex: async () => { list.saves++; },
    add: (id) => pending.push({ id, attempts: 0 }),
  };
  const calls = [];
  const runtime = {
    gate: null,
    async deleteSession(id) {
      calls.push(id);
      if (runtime.gate) await runtime.gate;
      const answer = answers[id] ?? 'deleted';
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  const cleanup = new SessionCleanup(list, () => runtime, logger.forSource('conversation-history'));
  return { cleanup, list, runtime, calls, entries, pending: () => list.pendingSessions() };
}

const lines = (entries, text) => entries.filter((e) => e.text.startsWith(text));

test('deletes each pending session in order; deleted and gone leave the list; the list is saved once; info with counts', async () => {
  const { cleanup, list, calls, entries, pending } = setup(['s-1', 's-2'], { answers: { 's-2': 'gone' } });
  await cleanup.run();
  assert.deepEqual(calls, ['s-1', 's-2']);
  assert.deepEqual(pending(), []);
  assert.equal(list.saves, 1);
  const line = lines(entries, 'Copilot sessions deleted');
  assert.equal(line.length, 1);
  assert.equal(line[0].level, 'info');
  assert.match(line[0].text, /"deleted":1/);
  assert.match(line[0].text, /"gone":1/);
  assert.match(line[0].text, /"waiting":0/);
});

test('another error counts an attempt and warns; the third failure drops the id and warns that it gave up', async () => {
  assert.equal(MAX_DELETE_ATTEMPTS, 3);
  const { cleanup, entries, pending } = setup(['s-1', 's-2'], { answers: { 's-1': new Error('disk busy'), 's-2': new Error('nope') }, attempts: { 's-2': 2 } });
  await cleanup.run();
  assert.deepEqual(pending(), [{ id: 's-1', attempts: 1 }]);
  const failed = lines(entries, 'Copilot session could not be deleted');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].level, 'warn');
  assert.match(failed[0].text, /"session":"s-1"/);
  assert.match(failed[0].text, /"attempt":1/);
  assert.match(failed[0].text, /disk busy/);
  const gaveUp = lines(entries, 'Gave up deleting a Copilot session');
  assert.equal(gaveUp.length, 1);
  assert.equal(gaveUp[0].level, 'warn');
  assert.match(gaveUp[0].text, /"session":"s-2"/);
  assert.equal(lines(entries, 'Copilot sessions deleted').length, 0, 'nothing deleted: no info line');
});

test('RuntimeNotRunning ends the run without counting an attempt; nothing is saved', async () => {
  const { cleanup, list, calls, pending } = setup(['s-1', 's-2'], { answers: { 's-1': new RuntimeNotRunning({ status: 'stopped' }) } });
  await cleanup.run();
  assert.deepEqual(calls, ['s-1'], 'the run stops at the first');
  assert.deepEqual(pending(), [{ id: 's-1', attempts: 0 }, { id: 's-2', attempts: 0 }]);
  assert.equal(list.saves, 0);
});

test('no runtime or nothing pending: nothing happens', async () => {
  const { logger } = recordingLogger();
  const list = { pendingSessions: () => [{ id: 's-1', attempts: 0 }], saveIndex: async () => assert.fail('no save') };
  await new SessionCleanup(list, () => null, logger.forSource('x')).run();
  const { cleanup, calls } = setup([]);
  await cleanup.run();
  assert.deepEqual(calls, []);
});

test('a run asked for while one runs runs again after it, and picks up ids added meanwhile', async () => {
  const { cleanup, list, runtime, calls, pending } = setup(['s-1']);
  let release;
  runtime.gate = new Promise((r) => { release = r; });
  const first = cleanup.run();
  await new Promise((r) => setImmediate(r));
  list.add('s-2');
  const second = cleanup.run();
  assert.equal(second, first, 'the same promise while running');
  runtime.gate = null;
  release();
  await second;
  assert.deepEqual(calls, ['s-1', 's-2']);
  assert.deepEqual(pending(), []);
});
