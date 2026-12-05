// The note picker's core (note-link-input, design.md Decisions 1 to 4, 6, 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { linkQueryAt } = loadSource('core/notes/note-picker.ts');

/** `|` marks the caret in `marked`; returns the query for the line without it. */
const at = (marked) => {
  const caret = marked.indexOf('^^');
  const line = marked.replace('^^', '');
  return linkQueryAt(line, caret);
};

// ── 2.1 linkQueryAt ──

test('linkQueryAt: [[pla is a note query; the range ends at the caret', () => {
  assert.deepEqual(at('[[pla^^'), { from: 0, to: 5, note: 'pla', heading: null });
});

test('linkQueryAt: an auto-paired ]] after the caret is swallowed', () => {
  assert.deepEqual(at('[[pla^^]]'), { from: 0, to: 7, note: 'pla', heading: null });
  assert.deepEqual(at('see [[pla^^]] now'), { from: 4, to: 11, note: 'pla', heading: null });
});

test('linkQueryAt: [[ alone is the empty query', () => {
  assert.deepEqual(at('[[^^'), { from: 0, to: 2, note: '', heading: null });
});

test('linkQueryAt: a single [ never opens it', () => {
  assert.equal(at('[pla^^'), null);
  assert.equal(at('text^^'), null);
});

test('linkQueryAt: the last open link wins; a closed one before it does not', () => {
  assert.deepEqual(at('[[a]] [[b^^'), { from: 6, to: 9, note: 'b', heading: null });
  assert.equal(at('[[a]] b^^'), null);
});

test('linkQueryAt: a caret after | is in the display text', () => {
  assert.equal(at('[[Folder/Note|La^^bel]]'), null);
  assert.equal(at('[[Folder/Note|^^'), null);
});

test('linkQueryAt: # starts the heading query', () => {
  assert.deepEqual(at('[[Folder/Note#Ri^^'), { from: 0, to: 16, note: 'Folder/Note', heading: 'Ri' });
  assert.deepEqual(at('[[Note#^^'), { from: 0, to: 7, note: 'Note', heading: '' });
});

test('linkQueryAt: an edited-back link: the range covers |Label]]', () => {
  assert.deepEqual(at('[[Folder/Note#^^|Label]]'), { from: 0, to: 22, note: 'Folder/Note', heading: '' });
});

test('linkQueryAt: a block link is not offered', () => {
  assert.equal(at('[[Note#^b^^'), null);
});

test('linkQueryAt: a ]] after a later [[ is not swallowed', () => {
  assert.deepEqual(at('[[pla^^ and [[Other]]'), { from: 0, to: 5, note: 'pla', heading: null });
});
