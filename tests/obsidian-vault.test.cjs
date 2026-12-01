// ObsidianVault (src/adapters/obsidian/vault.ts; design.md of vault-read-tools,
// Decision 2) on a stub of Obsidian's vault, metadata cache and helpers.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { normalizePath } = require('./helpers/fake-vault.cjs');

class TAbstractFile { constructor(path) { this.path = path; this.name = path.split('/').pop(); } }
class TFile extends TAbstractFile { constructor(path) { super(path); this.extension = path.includes('.') ? path.split('.').pop() : ''; } }
class TFolder extends TAbstractFile { constructor(path) { super(path); this.children = []; } }

const searched = [];
const obsidian = {
  TFile,
  TFolder,
  normalizePath,
  getAllTags: (cache) => [...(cache.frontmatterTags ?? []), ...(cache.tags ?? []).map((t) => t.tag)],
  prepareSimpleSearch: (query) => {
    searched.push(query);
    return (text) => (text.includes(query) ? { score: -1, matches: [[text.indexOf(query), text.indexOf(query) + query.length]] } : null);
  },
};
const { ObsidianVault } = loadSource('adapters/obsidian/vault.ts', { obsidian });

function app() {
  const root = new TFolder('/');
  const files = new Map();
  const add = (parent, entry) => { parent.children.push(entry); files.set(entry.path, entry); return entry; };
  const vt = add(root, new TFolder('VT'));
  add(vt, new TFile('VT/Plan.md'));
  add(vt, new TFile('VT/image.png'));
  add(vt, new TFolder('VT/Deep'));
  add(vt, new TFile('VT/Upper.MD'));
  add(root, new TFile('Top.md'));
  const texts = { 'VT/Plan.md': 'the plan', 'Top.md': 'top' };
  return {
    vault: {
      configDir: '.obsidian',
      getRoot: () => root,
      getAbstractFileByPath: (path) => files.get(path) ?? null,
      cachedRead: async (file) => texts[file.path],
      getMarkdownFiles: () => [...files.values()].filter((f) => f instanceof TFile && f.extension.toLowerCase() === 'md'),
    },
    metadataCache: {
      getFileCache: (file) => (file.path === 'VT/Plan.md' ? { frontmatterTags: ['#project/alpha'], tags: [{ tag: '#todo' }] } : null),
    },
  };
}

test('stat: note, folder, other file, root and nothing', () => {
  const vault = new ObsidianVault(app());
  assert.deepEqual(vault.stat('VT/Plan.md'), { type: 'note' });
  assert.deepEqual(vault.stat('VT/Upper.MD'), { type: 'note' });
  assert.deepEqual(vault.stat('VT'), { type: 'folder' });
  assert.deepEqual(vault.stat(''), { type: 'folder' });
  assert.deepEqual(vault.stat('VT/image.png'), { type: 'file' });
  assert.equal(vault.stat('Missing.md'), null);
  assert.equal(vault.configDir, '.obsidian');
});

test('listFolder: subfolders and Markdown notes only, as full paths; null for a note or nothing', () => {
  const vault = new ObsidianVault(app());
  assert.deepEqual(vault.listFolder('VT'), { folders: ['VT/Deep'], notes: ['VT/Plan.md', 'VT/Upper.MD'] });
  assert.deepEqual(vault.listFolder(''), { folders: ['VT'], notes: ['Top.md'] });
  assert.equal(vault.listFolder('VT/Plan.md'), null);
  assert.equal(vault.listFolder('Nope'), null);
});

test('readNote reads through the cache; notes() lists Markdown files; a non-note rejects', async () => {
  const vault = new ObsidianVault(app());
  assert.equal(await vault.readNote('VT/Plan.md'), 'the plan');
  await assert.rejects(vault.readNote('VT/image.png'), /Not a note/);
  assert.deepEqual(vault.notes().sort(), ['Top.md', 'VT/Plan.md', 'VT/Upper.MD']);
});

test('tagsOf goes through getAllTags; a note without a cache has none', () => {
  const vault = new ObsidianVault(app());
  assert.deepEqual(vault.tagsOf('VT/Plan.md'), ['#project/alpha', '#todo']);
  assert.deepEqual(vault.tagsOf('Top.md'), []);
  assert.deepEqual(vault.tagsOf('Missing.md'), []);
});

test('normalize is normalizePath; prepareSearch wraps prepareSimpleSearch', () => {
  const vault = new ObsidianVault(app());
  assert.equal(vault.normalize('a\\b//c.md'), 'a/b/c.md');
  const match = vault.prepareSearch('plan');
  assert.deepEqual(searched, ['plan']);
  assert.deepEqual(match('the plan'), { score: -1, matches: [[4, 8]] });
  assert.equal(match('nothing'), null);
});
