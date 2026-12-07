// Reading a command from the input and matching it for the menu (chat-commands, slash-menu Decisions 1, 2, 3, 8).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { parseCommandLine, commandQueryAt } = loadSource('core/commands/parse.ts');

const parsed = (raw) => { const p = parseCommandLine(raw); return p && { name: p.name, input: p.input }; };

test('parse: a command word with and without input', () => {
  assert.deepEqual(parsed('/help'), { name: 'help', input: '' });
  assert.deepEqual(parsed('/rename Q4 plan'), { name: 'rename', input: 'Q4 plan' });
  assert.deepEqual(parsed('/rename   '), { name: 'rename', input: '' });
  assert.deepEqual(parsed('/rename a\nb'), { name: 'rename', input: 'a\nb' });
  assert.deepEqual(parsed('/list-dirs x'), { name: 'list-dirs', input: 'x' });
});

test('parse: leading blank lines are skipped; a leading space is text', () => {
  assert.deepEqual(parsed('\n\n/help'), { name: 'help', input: '' });
  assert.deepEqual(parsed('  \n/help'), { name: 'help', input: '' });
  assert.equal(parseCommandLine(' /help'), null);
  assert.equal(parseCommandLine('\t/help'), null);
});

test('parse: a first word that cannot be a name is text', () => {
  for (const raw of ['/Users/me', '/Users/me/notes is empty', '/2026', '/2026 plan', '//', 'a/b', '/', '', '   ', 'hello /help', '/help?']) {
    assert.equal(parseCommandLine(raw), null, raw);
  }
});

test('parse: the word reports where it sits', () => {
  const p = parseCommandLine('\n/rename x');
  assert.deepEqual([p.from, p.to], [1, 8]);
});

test('commandQueryAt: the caret inside the first word of the first non-blank line', () => {
  assert.deepEqual(commandQueryAt('/', 1), { from: 0, to: 1, typed: '' });
  assert.deepEqual(commandQueryAt('/re', 3), { from: 0, to: 3, typed: 're' });
  assert.deepEqual(commandQueryAt('/rename', 3), { from: 0, to: 7, typed: 're' });
  assert.deepEqual(commandQueryAt('\n\n/', 3), { from: 2, to: 3, typed: '' });
});

test('commandQueryAt: nothing for text, a space after the name, a path or a caret outside the word', () => {
  assert.equal(commandQueryAt('see a/b', 7), null);
  assert.equal(commandQueryAt('Notes/2026', 10), null);
  assert.equal(commandQueryAt('/rename ', 8), null);
  assert.equal(commandQueryAt('/rename x', 9), null);
  assert.equal(commandQueryAt('/Users/me', 9), null);
  assert.equal(commandQueryAt('/2', 2), null);
  assert.equal(commandQueryAt('/re', 0), null);
  assert.equal(commandQueryAt(' /re', 4), null);
  assert.equal(commandQueryAt('', 0), null);
});
