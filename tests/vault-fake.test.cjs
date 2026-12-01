// The fake VaultPort (tests/helpers/fake-vault.cjs) used by the vault-tools tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeVault } = require('./helpers/fake-vault.cjs');

test('fake vault: listFolder gives direct subfolders and Markdown notes only, as full paths', () => {
  const vault = fakeVault({
    notes: { 'Top.md': '', 'VT/Plan.md': 'x', 'VT/Deep/A.md': '' },
    files: ['VT/image.png'],
    folders: ['Empty'],
  });
  assert.deepEqual(vault.listFolder(''), { folders: ['VT', 'Empty'], notes: ['Top.md'] });
  assert.deepEqual(vault.listFolder('VT'), { folders: ['VT/Deep'], notes: ['VT/Plan.md'] });
  assert.equal(vault.listFolder('VT/Plan.md'), null);
  assert.equal(vault.listFolder('Missing'), null);
  assert.deepEqual(vault.stat('VT/image.png'), { type: 'file' });
});

test('fake vault: normalize mirrors normalizePath', () => {
  const { normalize } = fakeVault();
  assert.equal(normalize('Projects\\Plan.md'), 'Projects/Plan.md');
  assert.equal(normalize('a//b///c.md'), 'a/b/c.md');
  assert.equal(normalize('/a/'), 'a');
  assert.equal(normalize(''), '/');
  assert.equal(normalize('a\u00A0b.md'), 'a b.md');
  assert.equal(normalize('Cafe\u0301.md'), 'Café.md');
  assert.equal(normalize('./a.md'), './a.md', 'dot segments are kept');
});

test('fake vault: failRead makes readNote throw; reads are counted', async () => {
  const vault = fakeVault({ notes: { 'a.md': 'text' } });
  assert.equal(await vault.readNote('a.md'), 'text');
  vault.failRead = new Error('disk');
  await assert.rejects(vault.readNote('a.md'), /disk/);
  assert.equal(vault.reads.get('a.md'), 2);
});
