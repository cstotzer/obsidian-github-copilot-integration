// "Is this recorded process ours?" (runtime-connection "A CLI left behind by an
// earlier instance is ended", "A process that is not shown to be the plugin's CLI
// is never ended"; design.md of runtime-crash-recovery, Decision 6; ADR 0018).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { leftoverAction, START_TIME_TOLERANCE_MS } = loadSource('core/runtime/leftovers.ts');

const record = { pid: 27964, startedAt: '2026-11-29T21:28:59.000Z', image: 'copilot', cliPath: '/opt/homebrew/bin/copilot', vaultId: 'bef1e6' };

test('the tolerance is 2 s', () => {
  assert.equal(START_TIME_TOLERANCE_MS, 2000);
});

test('match: same image (basename of a full path) and a start time within 2 s → end', () => {
  const info = { image: '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot', startedAt: '2026-11-29T21:29:00.000Z' };
  assert.equal(leftoverAction(record, info, 'darwin'), 'end');
});

test('gone → gone', () => {
  assert.equal(leftoverAction(record, 'gone', 'darwin'), 'gone');
});

test('image mismatch → keep, with the reason', () => {
  assert.deepEqual(leftoverAction(record, { image: '/bin/sleep', startedAt: record.startedAt }, 'darwin'), { keep: 'image sleep ≠ copilot' });
});

test('start time off by more than 2 s → keep, with both times', () => {
  const info = { image: 'copilot', startedAt: '2026-11-29T21:29:02.500Z' };
  assert.deepEqual(leftoverAction(record, info, 'darwin'), { keep: 'started at 2026-11-29T21:29:02.500Z, recorded 2026-11-29T21:28:59.000Z' });
});

test('an unreadable start time → keep', () => {
  assert.deepEqual(leftoverAction(record, { image: 'copilot', startedAt: null }, 'darwin'), { keep: 'start time unreadable' });
  assert.deepEqual(leftoverAction(record, { image: 'copilot', startedAt: 'not a date' }, 'darwin'), { keep: 'start time unreadable' });
});

test('an unreadable recorded start time → keep', () => {
  assert.deepEqual(leftoverAction({ ...record, startedAt: 'x' }, { image: 'copilot', startedAt: record.startedAt }, 'darwin'), { keep: 'start time unreadable' });
});

test('Windows: the image compares case-insensitively, with a backslash path', () => {
  const win = { ...record, image: 'copilot.exe' };
  assert.equal(leftoverAction(win, { image: 'COPILOT.EXE', startedAt: record.startedAt }, 'win32'), 'end');
  assert.equal(leftoverAction(win, { image: 'C:\\Users\\x\\copilot.exe', startedAt: record.startedAt }, 'win32'), 'end');
});

test('macOS and Linux: the image compares case-sensitively', () => {
  assert.deepEqual(leftoverAction(record, { image: 'Copilot', startedAt: record.startedAt }, 'linux'), { keep: 'image Copilot ≠ copilot' });
});

test('Linux: ps cuts comm to 15 characters; a 15-character prefix of the recorded image matches', () => {
  const long = { ...record, image: 'copilot-linux-x64-native' };
  assert.equal(leftoverAction(long, { image: 'copilot-linux-x', startedAt: record.startedAt }, 'linux'), 'end');
  assert.deepEqual(leftoverAction(long, { image: 'copilot-linux-y', startedAt: record.startedAt }, 'linux'), { keep: 'image copilot-linux-y ≠ copilot-linux-x64-native' });
});
