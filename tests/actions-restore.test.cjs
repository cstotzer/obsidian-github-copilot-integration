// restoreBuiltInActions (src/core/actions/actions.ts): "Restore default actions".
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { BUILT_IN_ACTIONS, restoreBuiltInActions } = loadSource('core/actions/actions.ts');

const names = (actions) => actions.map((a) => a.name);
const builtInNames = names(BUILT_IN_ACTIONS);
const builtIn = (name) => ({ ...BUILT_IN_ACTIONS.find((a) => a.name === name) });

test('edited built-ins are reset, deleted ones come back, built-ins first in default order', () => {
  const edited = { ...builtIn('Summarize'), prompt: 'My prompt', icon: 'X', replaceSelection: true, model: 'gpt-x' };
  const custom = { name: 'Translate to German', icon: 'DE', system: 's', prompt: 'Translate' };
  // "Plan" deleted, order shuffled, a custom action in between
  const current = [edited, custom, builtIn('General help'), ...BUILT_IN_ACTIONS.filter((a) => !['Summarize', 'General help', 'Plan'].includes(a.name)).map((a) => ({ ...a }))];
  const restored = restoreBuiltInActions(current);
  assert.deepEqual(names(restored), [...builtInNames, 'Translate to German']);
  assert.deepEqual(restored.find((a) => a.name === 'Summarize'), builtIn('Summarize'));
  assert.deepEqual(restored.slice(0, BUILT_IN_ACTIONS.length), BUILT_IN_ACTIONS.map((a) => ({ ...a })));
});

test('custom actions are kept unchanged and in their order, unknown fields included', () => {
  const a = { name: 'A', icon: 'a', system: 's', prompt: 'p', color: 'red' };
  const b = { name: 'B', icon: 'b', system: 's', prompt: 'q', model: 'gpt-y' };
  const restored = restoreBuiltInActions([b, builtIn('Plan'), a]);
  assert.deepEqual(restored.slice(BUILT_IN_ACTIONS.length), [b, a]);
  assert.equal(restored[restored.length - 1], a, 'the same object, unchanged');
});

test('a renamed built-in stays as a custom action, and the original comes back', () => {
  const renamed = { ...builtIn('Find action items'), name: 'Tasks' };
  const restored = restoreBuiltInActions([renamed]);
  assert.deepEqual(names(restored), [...builtInNames, 'Tasks']);
  assert.deepEqual(restored.find((a) => a.name === 'Find action items'), builtIn('Find action items'));
});

test('a custom action with a built-in action\'s name is reset to the built-in', () => {
  const own = { name: 'Summarize', icon: '!', system: 'mine', prompt: 'my own summary' };
  const restored = restoreBuiltInActions([own]);
  assert.deepEqual(names(restored), builtInNames);
  assert.deepEqual(restored.find((a) => a.name === 'Summarize'), builtIn('Summarize'));
});

test('the restored built-ins are copies, and an empty list gives the built-ins', () => {
  const before = structuredClone(BUILT_IN_ACTIONS);
  const restored = restoreBuiltInActions([]);
  assert.deepEqual(names(restored), builtInNames);
  restored[0].prompt = 'changed';
  assert.deepEqual(structuredClone(BUILT_IN_ACTIONS), before);
});
