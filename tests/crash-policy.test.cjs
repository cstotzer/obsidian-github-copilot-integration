// The restart policy after a crash (runtime-connection "Copilot restarts after a
// crash, within limits"; design.md of runtime-crash-recovery, Decision 5).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { nextRestart, CRASH_WINDOW_MS, RESTART_DELAYS_MS, MAX_RESTARTS } = loadSource('core/runtime/crash-policy.ts');

const MIN = 60_000;

test('the limits: 3 restarts within 10 minutes, after 2 s, 10 s and 30 s', () => {
  assert.equal(CRASH_WINDOW_MS, 10 * MIN);
  assert.deepEqual(RESTART_DELAYS_MS, [2_000, 10_000, 30_000]);
  assert.equal(MAX_RESTARTS, 3);
});

test('delays of 2 s, 10 s and 30 s for the first three crashes in the window', () => {
  const now = 100 * MIN;
  assert.deepEqual(nextRestart([now], now), { delayMs: 2_000, attempt: 1 });
  assert.deepEqual(nextRestart([now - 3 * MIN, now], now), { delayMs: 10_000, attempt: 2 });
  assert.deepEqual(nextRestart([now - 5 * MIN, now - 3 * MIN, now], now), { delayMs: 30_000, attempt: 3 });
});

test('null on the fourth crash in the window: the limit', () => {
  const now = 100 * MIN;
  assert.equal(nextRestart([now - 9 * MIN, now - 5 * MIN, now - 3 * MIN, now], now), null);
});

test('crashes older than 10 minutes are dropped from the count', () => {
  const now = 100 * MIN;
  assert.deepEqual(nextRestart([now - 11 * MIN, now - 10 * MIN - 1, now - 3 * MIN, now], now), { delayMs: 10_000, attempt: 2 });
  assert.deepEqual(nextRestart([now - 10 * MIN, now], now), { delayMs: 10_000, attempt: 2 }, 'exactly 10 minutes ago still counts');
});

test('recentCrashes keeps only the crashes inside the window', () => {
  const { recentCrashes } = loadSource('core/runtime/crash-policy.ts');
  const now = 100 * MIN;
  assert.deepEqual(recentCrashes([now - 20 * MIN, now - 9 * MIN, now], now), [now - 9 * MIN, now]);
});
