// SettingsStore (src/core/settings/store.ts) with an in-memory storage and two
// test sections.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SettingsStore } = loadSource('core/settings/store.ts');
const { readBoolean, readString } = loadSource('core/settings/section.ts');
const { SETTINGS_VERSION } = loadSource('core/settings/migrations.ts');

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Storage on an in-memory value; loads and saves take a tick, like real I/O. */
function memoryStorage(initial) {
  const storage = {
    data: initial === undefined ? null : structuredClone(initial),
    loads: 0,
    writes: [],
    failNextSave: null,
    failLoad: null,
    async load() {
      storage.loads++;
      await tick();
      if (storage.failLoad) throw storage.failLoad;
      return storage.data === null ? null : structuredClone(storage.data);
    },
    async save(data) {
      await tick();
      if (storage.failNextSave) {
        const error = storage.failNextSave;
        storage.failNextSave = null;
        throw error;
      }
      storage.data = structuredClone(data);
      storage.writes.push(structuredClone(data));
    },
  };
  return storage;
}

const sections = {
  a: {
    keys: ['flag', 'name'],
    read: (data) => ({ flag: readBoolean(data.flag, false), name: readString(data.name, '') }),
    write: (value) => ({ flag: value.flag, name: value.name }),
  },
  b: {
    keys: ['list'],
    read: (data) => ({ list: Array.isArray(data.list) ? [...data.list] : [] }),
    write: (value) => ({ list: value.list }),
  },
};

const open = (storage, options) => SettingsStore.open(storage, sections, options);

test('each section has one live value, built from the stored data', async () => {
  const store = await open(memoryStorage({ flag: true, name: 'x', list: [1] }));
  assert.deepEqual(store.get('a'), { flag: true, name: 'x' });
  assert.equal(store.get('a'), store.get('a'), 'the same object every time');
  assert.deepEqual(store.get('b'), { list: [1] });
  assert.equal(store.issue, null);
});

test('loading writes nothing', async () => {
  const storage = memoryStorage({ flag: true });
  await open(storage);
  assert.deepEqual(storage.writes, []);
});

test('a save reads again and writes only its section keys, the version and every other stored key', async () => {
  const storage = memoryStorage({ flag: false, list: [1], futureOption: 42 });
  const store = await open(storage);
  storage.data.list = [1, 2, 3]; // changed on disk by someone else since the load
  store.get('a').flag = true;
  await store.save('a');
  assert.deepEqual(storage.data, { flag: true, name: '', list: [1, 2, 3], futureOption: 42, settingsVersion: SETTINGS_VERSION });
});

test('writes run one after another, in the order they were started', async () => {
  const storage = memoryStorage({});
  const store = await open(storage);
  store.get('a').name = 'one';
  const first = store.save('a');
  store.get('b').list = ['x'];
  const second = store.save('b');
  await Promise.all([first, second]);
  assert.equal(storage.writes.length, 2);
  assert.deepEqual(storage.writes[0].list, undefined);
  assert.deepEqual(storage.data, { flag: false, name: 'one', list: ['x'], settingsVersion: SETTINGS_VERSION });
});

test('update changes a section and saves it', async () => {
  const storage = memoryStorage({});
  const store = await open(storage);
  await store.update('a', (value) => { value.name = 'changed'; });
  assert.equal(storage.data.name, 'changed');
});

test('a failed write rejects for its caller and the next write still runs', async () => {
  const storage = memoryStorage({});
  const store = await open(storage);
  storage.failNextSave = new Error('disk full');
  store.get('a').name = 'lost';
  const failing = store.save('a');
  store.get('b').list = [1];
  const next = store.save('b');
  await assert.rejects(failing, /disk full/);
  await next;
  assert.deepEqual(storage.data.list, [1]);
  assert.equal(store.get('a').name, 'lost', 'the in-memory value stays');
});

test('data of an older version is migrated: the next save writes the current version', async () => {
  const storage = memoryStorage({ flag: true, settingsVersion: 0 });
  const store = await open(storage);
  assert.equal(store.get('a').flag, true);
  await store.save('b');
  assert.equal(storage.data.settingsVersion, SETTINGS_VERSION);
  assert.equal(storage.data.flag, true);
});

test('data of a newer version: values read, issue reported, nothing written', async () => {
  const storage = memoryStorage({ flag: true, settingsVersion: SETTINGS_VERSION + 1, newShape: { x: 1 } });
  const store = await open(storage);
  assert.deepEqual(store.issue, { kind: 'newer-version', found: SETTINGS_VERSION + 1, supported: SETTINGS_VERSION });
  assert.equal(store.get('a').flag, true);
  store.get('a').name = 'in memory only';
  await store.save('a');
  await store.save('b');
  assert.deepEqual(storage.writes, []);
  assert.equal(store.get('a').name, 'in memory only');
});

test('a newer version found by a later write makes the session read-only and is reported', async () => {
  const storage = memoryStorage({ flag: false });
  const store = await open(storage);
  const issues = [];
  store.onIssue((issue) => issues.push(issue));
  storage.data = { flag: true, settingsVersion: SETTINGS_VERSION + 1 }; // written by a newer version meanwhile
  store.get('a').name = 'x';
  await store.save('a');
  assert.deepEqual(storage.writes, []);
  assert.deepEqual(issues, [{ kind: 'newer-version', found: SETTINGS_VERSION + 1, supported: SETTINGS_VERSION }]);
  assert.deepEqual(store.issue, issues[0]);
  await store.save('b');
  assert.deepEqual(storage.writes, [], 'later saves write nothing either');
  assert.equal(issues.length, 1);
});

test('a file that became unreadable since the load: the save resolves, nothing is written, the issue is reported', async () => {
  const storage = memoryStorage({ flag: false });
  const store = await open(storage);
  const issues = [];
  store.onIssue((issue) => issues.push(issue));
  storage.failLoad = new SyntaxError('Unexpected token b in JSON');
  store.get('a').name = 'x';
  await store.save('a'); // resolves
  assert.deepEqual(storage.writes, []);
  assert.deepEqual(issues, [{ kind: 'unreadable', reason: 'Unexpected token b in JSON' }]);
  storage.failLoad = null;
  await store.save('b');
  assert.deepEqual(storage.writes, [], 'the session stays read-only');
});

test('storage that cannot be read: defaults, issue reported, nothing written', async () => {
  const storage = memoryStorage({ flag: true });
  storage.failLoad = new SyntaxError('Unexpected token b in JSON');
  const store = await open(storage);
  assert.deepEqual(store.issue, { kind: 'unreadable', reason: 'Unexpected token b in JSON' });
  assert.deepEqual(store.get('a'), { flag: false, name: '' });
  storage.failLoad = null;
  await store.save('a');
  assert.deepEqual(storage.writes, []);
});

test('stored data that is not an object gives defaults and is replaced on save', async () => {
  const storage = memoryStorage('text');
  const store = await open(storage);
  assert.equal(store.issue, null);
  assert.deepEqual(store.get('a'), { flag: false, name: '' });
  await store.save('a');
  assert.deepEqual(storage.data, { flag: false, name: '', settingsVersion: SETTINGS_VERSION });
});

test('change events list the changed fields and are sent before the write', async () => {
  const storage = memoryStorage({});
  const store = await open(storage);
  const events = [];
  store.subscribe('a', (event) => events.push({ ...event, writesSoFar: storage.writes.length }));
  store.get('a').flag = true;
  const saving = store.save('a');
  assert.equal(events.length, 1, 'sent when the save is requested');
  assert.deepEqual(events[0], { section: 'a', value: store.get('a'), changed: ['flag'], writesSoFar: 0 });
  await saving;
});

test('no event for a save without a change, for other sections, or on load', async () => {
  const store = await open(memoryStorage({ flag: true }));
  const events = [];
  store.subscribe('a', (event) => events.push(event));
  await store.save('a');
  store.get('b').list.push(1);
  await store.save('b');
  assert.deepEqual(events, []);
});

test('unsubscribe stops events, and a throwing listener does not stop the save or other listeners', async () => {
  const errors = [];
  const storage = memoryStorage({});
  const store = await open(storage, { onListenerError: (error) => errors.push(error.message) });
  const got = [];
  const stop = store.subscribe('a', () => got.push('stopped one'));
  store.subscribe('a', () => { throw new Error('listener broke'); });
  store.subscribe('a', (event) => got.push(event.changed));
  stop();
  store.get('a').name = 'x';
  await store.save('a');
  assert.deepEqual(got, [['name']]);
  assert.deepEqual(errors, ['listener broke']);
  assert.equal(storage.data.name, 'x');
});

test('events are sent in a read-only session too', async () => {
  const store = await open(memoryStorage({ settingsVersion: 9 }));
  const events = [];
  store.subscribe('a', (event) => events.push(event.changed));
  store.get('a').flag = true;
  await store.save('a');
  assert.deepEqual(events, [['flag']]);
});
