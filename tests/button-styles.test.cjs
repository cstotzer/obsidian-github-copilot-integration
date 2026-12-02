// styleDestructive (src/ui/settings/button-styles.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { styleDestructive } = loadSource('ui/settings/button-styles.ts', { obsidian: {} });

test('Obsidian 1.13 and later: setDestructive(), not the deprecated setWarning()', () => {
  const calls = [];
  const button = { setDestructive() { calls.push('destructive'); return button; }, setWarning() { calls.push('warning'); return button; } };
  assert.equal(styleDestructive(button), button);
  assert.deepEqual(calls, ['destructive']);
});

test('older Obsidian without setDestructive(): setWarning()', () => {
  const calls = [];
  const button = { setWarning() { calls.push('warning'); return button; } };
  assert.equal(styleDestructive(button), button);
  assert.deepEqual(calls, ['warning']);
});
