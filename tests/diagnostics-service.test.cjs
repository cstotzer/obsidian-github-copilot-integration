// The diagnostics service (diagnostics-logging: "A level change applies at once",
// "The user can set the log-file path", "An unwritable log file is reported once …").
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { storeWith } = require('./helpers/settings-store.cjs');

const { DiagnosticsService, PATH_DEBOUNCE_MS } = loadSource('core/diagnostics/service.ts');
const { Logger } = loadSource('core/diagnostics/logger.ts');
const { ConsoleSink } = loadSource('core/diagnostics/console-sink.ts');

const DEFAULT = '/logs/Notes-abc123.log';

function fakeSink(path) {
  const sink = {
    path, records: [], closed: 0, handlers: null,
    write(record) { sink.records.push(record); },
    flush: async () => {},
    close: async () => { sink.closed++; },
  };
  return sink;
}

/** Resolves '' to DEFAULT, absolute paths to themselves, anything else to an error. */
function resolvePath(setting) {
  const value = setting.trim();
  if (value === '') return { path: DEFAULT, createFolder: true };
  if (value.startsWith('/')) return { path: value, createFolder: false };
  return { path: value, error: 'the log-file path must be absolute' };
}

function setup(data = {}, { failOnOpen = null } = {}) {
  const printed = [];
  const target = {};
  for (const level of ['error', 'warn', 'info', 'debug']) target[level] = (text) => printed.push({ level, text });
  const consoleSink = new ConsoleSink(target);
  const logger = new Logger(consoleSink);
  const store = storeWith(data);
  const timers = fakeTimers();
  const sinks = [];
  const service = new DiagnosticsService({
    logger, consoleSink, store, resolvePath, timers,
    openSink(path, createFolder, handlers) {
      const sink = fakeSink(path);
      sink.createFolder = createFolder;
      sink.handlers = handlers;
      sinks.push(sink);
      if (failOnOpen === path) handlers.onFailure({ path, reason: 'EACCES' }, []);
      return sink;
    },
  });
  const failures = [];
  service.onFileFailed((failure) => failures.push(failure));
  const log = logger.forSource('runtime-connection');
  const setPath = (value) => store.update('diagnostics', (d) => { d.logFilePath = value; });
  const setLevel = (value) => store.update('diagnostics', (d) => { d.logLevel = value; });
  return { service, logger, consoleSink, store, timers, sinks, failures, printed, log, setPath, setLevel };
}

const texts = (sink) => sink.records.map((r) => r.line.split('] ').slice(1).join('] '));

test('start() applies the stored level and attaches the resolved file with the startup buffer', () => {
  const { service, sinks, log, logger } = setup({ logLevel: 'debug' });
  log.info('before start');
  service.start();
  assert.equal(logger.level, 'debug');
  assert.equal(sinks.length, 1);
  assert.equal(sinks[0].path, DEFAULT);
  assert.equal(sinks[0].createFolder, true);
  assert.deepEqual(texts(sinks[0]), ['before start']);
  assert.equal(service.currentPath, DEFAULT);
});

test('a level change applies at once, without a new sink', async () => {
  const { service, sinks, log, setLevel } = setup();
  service.start();
  log.debug('hidden');
  await setLevel('debug');
  log.debug('shown');
  assert.equal(sinks.length, 1);
  assert.deepEqual(texts(sinks[0]), ['shown']);
});

test('a path change applies 1 s after the last change; the old file gets everything before the swap', async () => {
  const { service, sinks, timers, log, setPath } = setup();
  service.start();
  await setPath('/t');
  await setPath('/tmp/a');
  await setPath('/tmp/a.log');
  timers.advance(PATH_DEBOUNCE_MS - 1);
  log.info('still old');
  assert.equal(sinks.length, 1, 'no sink for the half-typed prefixes');
  timers.advance(1);
  log.info('new');
  assert.equal(sinks.length, 2);
  assert.equal(sinks[1].path, '/tmp/a.log');
  assert.equal(sinks[1].createFolder, false);
  assert.deepEqual(texts(sinks[0]), ['still old']);
  assert.deepEqual(texts(sinks[1]), ['new']);
  assert.equal(sinks[0].closed, 1);
});

test('the same path again does nothing', async () => {
  const { service, sinks, timers, setPath } = setup({ logFilePath: '/tmp/a.log' });
  service.start();
  await setPath(' /tmp/a.log ');
  timers.advance(PATH_DEBOUNCE_MS);
  assert.equal(sinks.length, 1);
});

test('a failure reports once, sends everything to the console and detaches the file', () => {
  const { service, sinks, failures, printed, log, consoleSink } = setup();
  service.start();
  const unwritten = [{ time: new Date(), level: 'info', source: 's', line: 'lost info' }, { time: new Date(), level: 'error', source: 's', line: 'lost error' }];
  sinks[0].handlers.onFailure({ path: DEFAULT, reason: 'ENOSPC' }, unwritten);
  sinks[0].handlers.onFailure({ path: DEFAULT, reason: 'ENOSPC again' }, []);
  assert.deepEqual(failures, [{ path: DEFAULT, reason: 'ENOSPC' }]);
  assert.equal(consoleSink.mode, 'all');
  assert.equal(service.usingConsoleFallback, true);
  assert.ok(printed.some((p) => p.text.endsWith('lost info')), 'unwritten info lines reach the console');
  assert.ok(!printed.some((p) => p.text.endsWith('lost error')), 'errors were already in the console');
  log.info('after');
  assert.equal(sinks[0].records.length, 0);
  assert.ok(printed.some((p) => p.text.endsWith('after')));
  assert.equal(sinks[0].closed, 1);
});

test('a relative path is rejected like an unwritable one, and the startup buffer goes to the console', () => {
  const { service, sinks, failures, printed, log } = setup({ logFilePath: 'logs/a.log' });
  log.info('early');
  service.start();
  assert.equal(sinks.length, 0);
  assert.deepEqual(failures, [{ path: 'logs/a.log', reason: 'the log-file path must be absolute' }]);
  assert.ok(printed.some((p) => p.text.endsWith('early')));
});

test('a sink that fails while it opens is not attached', () => {
  const { service, sinks, failures, log } = setup({}, { failOnOpen: DEFAULT });
  service.start();
  log.info('x');
  assert.equal(failures.length, 1);
  assert.equal(sinks[0].records.length, 0);
  assert.equal(sinks[0].closed, 1);
});

test('a failure from a sink of an earlier attempt is ignored', async () => {
  const { service, sinks, timers, failures, setPath, consoleSink } = setup();
  service.start();
  await setPath('/tmp/b.log');
  timers.advance(PATH_DEBOUNCE_MS);
  sinks[0].handlers.onFailure({ path: DEFAULT, reason: 'late' }, []);
  assert.deepEqual(failures, []);
  assert.equal(consoleSink.mode, 'warn');
});

test('after a failure a new path is tried, reports again if it fails, and recovers when it works', async () => {
  const { service, sinks, timers, failures, setPath, consoleSink, log } = setup();
  service.start();
  sinks[0].handlers.onFailure({ path: DEFAULT, reason: 'EACCES' }, []);
  await setPath('/other/a.log');
  timers.advance(PATH_DEBOUNCE_MS);
  assert.equal(consoleSink.mode, 'warn');
  sinks[1].handlers.onFailure({ path: '/other/a.log', reason: 'ENOENT' }, []);
  assert.equal(failures.length, 2);
  await setPath('/good/a.log');
  timers.advance(PATH_DEBOUNCE_MS);
  log.info('works');
  assert.equal(consoleSink.mode, 'warn');
  assert.equal(service.usingConsoleFallback, false);
  assert.deepEqual(texts(sinks[2]), ['works']);
});

test('a sink warning is logged at warn from diagnostics-logging', () => {
  const { service, sinks } = setup();
  service.start();
  sinks[0].handlers.onWarning('could not remove Notes.log.3');
  const record = sinks[0].records.at(-1);
  assert.equal(record.level, 'warn');
  assert.equal(record.source, 'diagnostics-logging');
  assert.match(record.line, /Log file warning: could not remove Notes\.log\.3$/);
});

test('close() cancels a pending path change and closes the file', async () => {
  const { service, sinks, timers, setPath } = setup();
  service.start();
  await setPath('/tmp/late.log');
  await service.close();
  timers.advance(PATH_DEBOUNCE_MS);
  assert.equal(sinks.length, 1);
  assert.equal(sinks[0].closed, 1);
  assert.equal(timers.pendingCount, 0);
});
