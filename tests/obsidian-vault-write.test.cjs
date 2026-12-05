// The write methods of ObsidianVault (src/adapters/obsidian/vault.ts;
// vault-write-tools design.md, Decision 2) on a stub of Obsidian's vault:
// read, process, create, createFolder and getAllLoadedFiles; and
// trashIfUnchanged (vault-undo design.md, Decision 3) on fileManager.trashFile.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { normalizePath } = require('./helpers/fake-vault.cjs');

class TAbstractFile { constructor(path) { this.path = path; this.name = path.split('/').pop(); } }
class TFile extends TAbstractFile { constructor(path) { super(path); this.extension = path.includes('.') ? path.split('.').pop() : ''; } }
class TFolder extends TAbstractFile { constructor(path) { super(path); this.children = []; } }

const obsidian = { TFile, TFolder, normalizePath, getAllTags: () => [], prepareSimpleSearch: () => () => null };
const { ObsidianVault } = loadSource('adapters/obsidian/vault.ts', { obsidian });

function stubApp({ notes = { 'VT/Plan.md': 'Status: draft\n' }, folders = ['VT'] } = {}) {
  const root = new TFolder('/');
  root.isRoot = () => true;
  const files = new Map();
  const texts = new Map();
  const calls = [];
  const parentOf = (path) => (path.includes('/') ? files.get(path.slice(0, path.lastIndexOf('/'))) : root);
  const addFolder = (path) => { const f = new TFolder(path); f.isRoot = () => false; parentOf(path).children.push(f); files.set(path, f); return f; };
  const addFile = (path, text) => { const f = new TFile(path); parentOf(path).children.push(f); files.set(path, f); texts.set(path, text); return f; };
  for (const folder of folders) addFolder(folder);
  for (const [path, text] of Object.entries(notes)) addFile(path, text);
  const stub = {
    /** Set to make the next process() see another text (an edit that slipped in). */
    processSees: null,
    processError: null,
    createError: null,
    newParent: '',
    newParentError: null,
  };
  const vault = {
    configDir: '.obsidian',
    getRoot: () => root,
    getAbstractFileByPath: (path) => files.get(path) ?? null,
    getAllLoadedFiles: () => [root, ...files.values()],
    cachedRead: async (file) => `cached:${texts.get(file.path)}`,
    read: async (file) => { calls.push(['read', file.path]); return texts.get(file.path); },
    process: async (file, fn) => {
      calls.push(['process', file.path]);
      if (stub.processError) throw stub.processError;
      const seen = stub.processSees ?? texts.get(file.path);
      const next = fn(seen);
      texts.set(file.path, next);
      return next;
    },
    createFolder: async (path) => {
      calls.push(['createFolder', path]);
      if (files.has(path)) throw new Error('Folder already exists.');
      return addFolder(path);
    },
    create: async (path, text) => {
      calls.push(['create', path]);
      if (stub.createError) throw stub.createError;
      if (files.has(path)) throw new Error('File already exists.');
      return addFile(path, text);
    },
    getMarkdownFiles: () => [],
  };
  const fileManager = {
    // fileManager.getNewFileParent: `stub.newParent` is the folder ('' the root) a link without a folder is created in.
    getNewFileParent: (sourcePath) => {
      calls.push(['getNewFileParent', sourcePath]);
      if (stub.newParentError) throw stub.newParentError;
      return stub.newParent === '' ? root : files.get(stub.newParent);
    },
    trashFile: async (file) => {
      calls.push(['trashFile', file.path]);
      if (stub.trashError) throw stub.trashError;
      files.delete(file.path);
      texts.delete(file.path);
    },
  };
  return { app: { vault, metadataCache: { getFileCache: () => null }, fileManager }, texts, calls, stub, files };
}

test('readFresh reads with vault.read, not the cache; a missing note or a folder rejects', async () => {
  const { app, calls } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.readFresh('VT/Plan.md'), 'Status: draft\n');
  assert.deepEqual(calls, [['read', 'VT/Plan.md']]);
  await assert.rejects(vault.readFresh('VT/Missing.md'), /Not a note/);
  await assert.rejects(vault.readFresh('VT'), /Not a note/);
});

test('replaceIfUnchanged: written when the text is as expected, through vault.process', async () => {
  const { app, texts, calls } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.replaceIfUnchanged('VT/Plan.md', 'Status: draft\n', 'Status: final\n'), 'written');
  assert.equal(texts.get('VT/Plan.md'), 'Status: final\n');
  assert.deepEqual(calls, [['process', 'VT/Plan.md']]);
});

test('replaceIfUnchanged: changed when process hands another text; nothing is written', async () => {
  const { app, texts, stub } = stubApp();
  stub.processSees = 'Status: draft\nuser typing\n';
  const vault = new ObsidianVault(app);
  assert.equal(await vault.replaceIfUnchanged('VT/Plan.md', 'Status: draft\n', 'Status: final\n'), 'changed');
  assert.equal(texts.get('VT/Plan.md'), 'Status: draft\n');
});

test('replaceIfUnchanged: missing when there is no note, or a folder, at the path', async () => {
  const { app, calls } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.replaceIfUnchanged('VT/Gone.md', 'a', 'b'), 'missing');
  assert.equal(await vault.replaceIfUnchanged('VT', 'a', 'b'), 'missing');
  assert.deepEqual(calls, []);
});

test('replaceIfUnchanged: another error from process is rethrown', async () => {
  const { app, stub } = stubApp();
  stub.processError = new Error('disk full');
  const vault = new ObsidianVault(app);
  await assert.rejects(vault.replaceIfUnchanged('VT/Plan.md', 'Status: draft\n', 'x'), /disk full/);
});

test('transform: written, through vault.process, with fn on the text process hands over', async () => {
  const { app, texts, calls, stub } = stubApp();
  stub.processSees = 'Status: final\nuser typing\n';
  const vault = new ObsidianVault(app);
  assert.equal(await vault.transform('VT/Plan.md', (text) => text.replace('final', 'draft')), 'written');
  assert.equal(texts.get('VT/Plan.md'), 'Status: draft\nuser typing\n');
  assert.deepEqual(calls, [['process', 'VT/Plan.md']]);
});

test('transform: unchanged when fn gives null or the same text', async () => {
  const { app, texts } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.transform('VT/Plan.md', () => null), 'unchanged');
  assert.equal(await vault.transform('VT/Plan.md', (text) => text), 'unchanged');
  assert.equal(texts.get('VT/Plan.md'), 'Status: draft\n');
});

test('transform: missing when there is no note, or a folder, at the path; another error is rethrown', async () => {
  const { app, calls, stub } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.transform('VT/Gone.md', () => 'x'), 'missing');
  assert.equal(await vault.transform('VT', () => 'x'), 'missing');
  assert.deepEqual(calls, []);
  stub.processError = new Error('disk full');
  await assert.rejects(vault.transform('VT/Plan.md', () => 'x'), /disk full/);
});

test('createIfAbsent: creates two missing parent folders, in order, then the note', async () => {
  const { app, texts, calls } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.createIfAbsent('VT/A/B/New.md', '- one\n'), 'created');
  assert.deepEqual(calls, [['createFolder', 'VT/A'], ['createFolder', 'VT/A/B'], ['create', 'VT/A/B/New.md']]);
  assert.equal(texts.get('VT/A/B/New.md'), '- one\n');
});

test('createIfAbsent: exists for an existing note, another case, and a race in create', async () => {
  const { app, calls, stub } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.createIfAbsent('VT/Plan.md', 'x'), 'exists');
  assert.equal(await vault.createIfAbsent('vt/plan.md', 'x'), 'exists');
  assert.deepEqual(calls, []);
  stub.createError = new Error('File already exists.');
  assert.equal(await vault.createIfAbsent('VT/Raced.md', 'x'), 'exists');
});

test('createIfAbsent: another error from create is rethrown', async () => {
  const { app, stub } = stubApp();
  stub.createError = new Error('permission denied');
  const vault = new ObsidianVault(app);
  await assert.rejects(vault.createIfAbsent('VT/New.md', 'x'), /permission denied/);
});

test('findIgnoringCase: an existing note or folder whose path equals the given one ignoring case', () => {
  const { app } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(vault.findIgnoringCase('vt/PLAN.md'), 'VT/Plan.md');
  assert.equal(vault.findIgnoringCase('vt'), 'VT');
  assert.equal(vault.findIgnoringCase('VT/Plan.md'), 'VT/Plan.md');
  assert.equal(vault.findIgnoringCase('VT/Other.md'), null);
  assert.equal(vault.findIgnoringCase(''), null);
});

// ── vault-undo: trashIfUnchanged (task 2.1) ──

test('trashIfUnchanged: trashed when the text read from disk is as expected; fileManager.trashFile once', async () => {
  const { app, calls, files } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.trashIfUnchanged('VT/Plan.md', 'Status: draft\n'), 'trashed');
  assert.deepEqual(calls, [['read', 'VT/Plan.md'], ['trashFile', 'VT/Plan.md']]);
  assert.equal(files.has('VT/Plan.md'), false);
});

test('trashIfUnchanged: changed when the text differs; trashFile is not called', async () => {
  const { app, calls, texts } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.trashIfUnchanged('VT/Plan.md', 'Status: final\n'), 'changed');
  assert.ok(!calls.some(([name]) => name === 'trashFile'));
  assert.equal(texts.get('VT/Plan.md'), 'Status: draft\n');
});

test('trashIfUnchanged: missing for no note, or a folder, at the path; trashFile is not called', async () => {
  const { app, calls } = stubApp();
  const vault = new ObsidianVault(app);
  assert.equal(await vault.trashIfUnchanged('VT/Missing.md', 'x'), 'missing');
  assert.equal(await vault.trashIfUnchanged('VT', 'x'), 'missing');
  assert.deepEqual(calls, []);
});

test('trashIfUnchanged: an error from trashFile is rethrown', async () => {
  const { app, stub } = stubApp();
  stub.trashError = new Error('EPERM');
  const vault = new ObsidianVault(app);
  await assert.rejects(vault.trashIfUnchanged('VT/Plan.md', 'Status: draft\n'), /EPERM/);
});

// ── newNoteFolder (note-link-create 2.1, Decision 2) ──

test('newNoteFolder: asks fileManager.getNewFileParent from no note; the root is \'\', a folder its path; read on each call', () => {
  const { app, calls, stub } = stubApp({ folders: ['VT', 'Inbox'] });
  const vault = new ObsidianVault(app);
  assert.equal(vault.newNoteFolder(), '');
  stub.newParent = 'Inbox';
  assert.equal(vault.newNoteFolder(), 'Inbox');
  assert.deepEqual(calls, [['getNewFileParent', ''], ['getNewFileParent', '']]);
});

test('newNoteFolder: an error from getNewFileParent is rethrown (the plan reports it)', () => {
  const { app, stub } = stubApp();
  stub.newParentError = new Error('no parent');
  assert.throws(() => new ObsidianVault(app).newNoteFolder(), /no parent/);
});
