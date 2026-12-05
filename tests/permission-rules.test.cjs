// ToolRuleRegistry (tool-permissions, design.md Decision 3, Plugin tool rules).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');

test('a registered rule is found by its name', () => {
  const rules = new ToolRuleRegistry();
  const rule = { name: 'read_note', access: 'read' };
  rules.register(rule);
  assert.equal(rules.lookup('read_note'), rule);
  assert.equal(rules.lookup('write_note'), undefined);
});

test('a second registration of a name throws', () => {
  const rules = new ToolRuleRegistry();
  rules.register({ name: 'write_note', access: 'write' });
  assert.throws(() => rules.register({ name: 'write_note', access: 'read' }), /write_note/);
  assert.equal(rules.lookup('write_note').access, 'write');
});

