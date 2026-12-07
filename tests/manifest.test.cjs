const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const readJson = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'));
const { description } = readJson('manifest.json');

// Obsidian's rules for a directory entry's description.
test('the manifest description is at most 250 characters', () => {
  assert.ok(description.length <= 250, `${description.length} characters`);
});

test('the manifest description ends with a period', () => {
  assert.ok(description.endsWith('.'));
});

test('the manifest description has no emoji', () => {
  assert.doesNotMatch(description, /\p{Extended_Pictographic}/u);
});

test('the manifest description does not start with "This plugin" or "A plugin"', () => {
  assert.doesNotMatch(description, /^(This|A) plugin/i);
});

// Note writes apply without a card and are reviewed afterwards (ADR 0037).
test('the manifest description does not promise approval for every step', () => {
  assert.doesNotMatch(description, /approval for every step/i);
});

test('the package.json description equals the manifest description', () => {
  assert.equal(readJson('package.json').description, description);
});
