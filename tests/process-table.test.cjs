// The OS process table for the leftover sweep (src/adapters/node/process-table.ts;
// design.md of runtime-crash-recovery, Decision 6; ADR 0018).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');

const { NodeProcessTable, PROCESS_LOOKUP_TIMEOUT_MS, KILL_GRACE_MS } = loadSource('adapters/node/process-table.ts');

/** execFile stub: answers by file name; records each call. */
function stubExec(answers) {
  const calls = [];
  const execFile = async (file, args, options) => {
    calls.push({ file, args, options });
    const answer = answers[file];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer(args);
    return { stdout: answer ?? '', stderr: '' };
  };
  return { calls, execFile };
}

function table(platform, answers, extra = {}) {
  const { logger, entries } = recordingLogger();
  const exec = stubExec(answers);
  const t = new NodeProcessTable({ platform, execFile: exec.execFile, log: logger.forSource('runtime-connection'), ...extra });
  return { t, calls: exec.calls, entries };
}

test('limits: 5 s per lookup, 2 s between SIGTERM and SIGKILL', () => {
  assert.equal(PROCESS_LOOKUP_TIMEOUT_MS, 5000);
  assert.equal(KILL_GRACE_MS, 2000);
});

test('macOS: the measured ps line → the full path as image and lstart as local time; LC_ALL=C, no shell', async () => {
  const { t, calls } = table('darwin', { ps: 'Sun Nov 29 22:28:59 2026     /opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot\n' });
  const info = await t.lookup(75798);
  assert.equal(info.image, '/opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot');
  assert.equal(info.startedAt, new Date('Sun Nov 29 22:28:59 2026').toISOString());
  assert.equal(calls[0].file, 'ps');
  assert.deepEqual(calls[0].args, ['-ww', '-o', 'lstart=,comm=', '-p', '75798']);
  assert.equal(calls[0].options.env.LC_ALL, 'C');
  assert.equal(calls[0].options.timeout, 5000);
  assert.equal(calls[0].options.shell, undefined);
});

test('Linux: a ps line with a short comm and a one-digit day', async () => {
  const { t } = table('linux', { ps: 'Mon Dec  1 09:05:03 2026 copilot\n' });
  const info = await t.lookup(4242);
  assert.equal(info.image, 'copilot');
  assert.equal(info.startedAt, new Date('Mon Dec  1 09:05:03 2026').toISOString());
});

test('macOS/Linux: no ps line (ps exits 1) → gone', async () => {
  const exit1 = Object.assign(new Error('Command failed: ps'), { code: 1, stdout: '' });
  const { t } = table('darwin', { ps: exit1 });
  assert.equal(await t.lookup(1), 'gone');
});

test('macOS/Linux: an unparsable start time → startedAt null', async () => {
  const { t } = table('linux', { ps: 'garbage-without-date copilot\n' });
  assert.deepEqual(await t.lookup(5), { image: 'copilot', startedAt: null });
});

test('Windows: tasklist CSV gives the image, PowerShell the start time in ISO', async () => {
  const { t, calls } = table('win32', {
    'tasklist.exe': '"copilot.exe","27964","Console","1","312,456 K"\r\n',
    'powershell.exe': '2026-11-29T21:28:59.1234567Z\r\n',
  });
  const info = await t.lookup(27964);
  assert.deepEqual(info, { image: 'copilot.exe', startedAt: '2026-11-29T21:28:59.123Z' });
  assert.deepEqual(calls[0].args, ['/FI', 'PID eq 27964', '/FO', 'CSV', '/NH']);
  assert.deepEqual(calls[1].args, ['-NoProfile', '-NonInteractive', '-Command', "(Get-Process -Id 27964).StartTime.ToUniversalTime().ToString('o')"]);
  assert.equal(calls[1].options.windowsHide, true);
});

test('Windows: tasklist "no tasks" output → gone, without PowerShell', async () => {
  const { t, calls } = table('win32', { 'tasklist.exe': 'INFO: No tasks are running which match the specified criteria.\r\n' });
  assert.equal(await t.lookup(1234), 'gone');
  assert.equal(calls.length, 1);
});

test('Windows: a PowerShell failure → startedAt null, logged at debug', async () => {
  const { t, entries } = table('win32', {
    'tasklist.exe': '"cmd.exe","15704","Console","1","4,100 K"\r\n',
    'powershell.exe': new Error('Command failed: powershell.exe (blocked by policy)'),
  });
  assert.deepEqual(await t.lookup(15704), { image: 'cmd.exe', startedAt: null });
  assert.ok(entries.some((e) => e.level === 'debug' && e.text.startsWith('Could not read the start time of pid 15704')));
});

test('endTree on win32: taskkill /PID N /T /F', async () => {
  const { t, calls } = table('win32', { 'taskkill.exe': 'SUCCESS' });
  await t.endTree(27964);
  assert.deepEqual(calls[0], { file: 'taskkill.exe', args: ['/PID', '27964', '/T', '/F'], options: { timeout: 5000, windowsHide: true } });
});

test('endTree on POSIX: SIGTERM, then SIGKILL after 2 s if the process still runs', async () => {
  const timers = fakeTimers();
  const signals = [];
  let alive = true;
  const kill = (pid, signal) => {
    if (signal === 0) { if (!alive) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); return true; }
    signals.push([pid, signal]);
    return true;
  };
  const { t } = table('darwin', {}, { kill, timers });
  // The polling sets each next 100 ms timer after an await: advance step by step.
  const advanceBy = async (ms) => {
    for (let passed = 0; passed < ms; passed += 100) {
      await new Promise((resolve) => setImmediate(resolve));
      timers.advance(100);
    }
    await new Promise((resolve) => setImmediate(resolve));
  };
  const ending = t.endTree(75885);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(signals, [[75885, 'SIGTERM']]);
  await advanceBy(1900);
  assert.deepEqual(signals, [[75885, 'SIGTERM']], 'no SIGKILL before 2 s');
  await advanceBy(100);
  await ending;
  assert.deepEqual(signals, [[75885, 'SIGTERM'], [75885, 'SIGKILL']]);

  signals.length = 0;
  const second = t.endTree(75886);
  await new Promise((resolve) => setImmediate(resolve));
  alive = false;
  await advanceBy(2000);
  await second;
  assert.deepEqual(signals, [[75886, 'SIGTERM']], 'gone after SIGTERM: no SIGKILL');
});

test('endTree on POSIX: returns as soon as the process is gone after SIGTERM, without waiting the full 2 s', async () => {
  const timers = fakeTimers();
  const signals = [];
  let alive = true;
  const kill = (pid, signal) => {
    if (signal === 0) { if (!alive) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); return true; }
    signals.push(signal);
    return true;
  };
  const { t } = table('darwin', {}, { kill, timers });
  let done = false;
  const ending = t.endTree(1).then(() => { done = true; });
  await new Promise((resolve) => setImmediate(resolve));
  alive = false;
  timers.advance(100);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(done, true, 'done 100 ms after SIGTERM');
  await ending;
  assert.deepEqual(signals, ['SIGTERM']);
});
