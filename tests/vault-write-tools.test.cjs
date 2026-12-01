// vault_create_note and vault_edit_note (src/core/vault-tools/write-tools.ts):
// vault-write-tools design.md, Decisions 3 and 6, task 3.1. The rules'
// prepare puts a plan; the handler writes only against that plan.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { VaultTools } = loadSource('core/vault-tools/service.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');

const PREFIX = 'Not a user decision: the plugin refused this call because ';
const PLAN = '# Plan\nStatus: draft\n';

function setup({ notes = { 'VT/Plan.md': PLAN }, enabled = true, folders = [] } = {}) {
  const vault = fakeVault({ notes });
  const { logger, entries } = recordingLogger();
  const settings = { vaultToolsEnabled: enabled, vaultToolsFolders: folders };
  const tools = new VaultTools({ port: vault, log: logger.forSource('vault-tools'), settings: () => settings, now: () => 0, yieldNow: async () => {} });
  const rules = new ToolRuleRegistry();
  tools.registerRules(rules);
  const tool = (name) => tools.tools().find((t) => t.name === name);
  return { vault, entries, settings, tools, rules, tool, logText: () => entries.map((e) => `${e.level} ${e.text}`).join('\n') };
}

const editArgs = { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: final' };

test('the write tools are offered with the read tools, and their rules are write rules with prepare and release', () => {
  const { tools, rules } = setup();
  const names = tools.tools().map((t) => t.name);
  assert.deepEqual(names.slice(-2), ['vault_create_note', 'vault_edit_note']);
  for (const name of ['vault_create_note', 'vault_edit_note']) {
    const rule = rules.lookup(name);
    assert.equal(rule.access, 'write');
    assert.equal(typeof rule.prepare, 'function');
    assert.equal(typeof rule.release, 'function');
    assert.deepEqual(rule.describe({ path: 'VT/Plan.md', content: 'secret' }), { mainArg: 'VT/Plan.md' });
    assert.equal(tools.tools().find((t) => t.name === name).access, 'write');
  }
});

test('edit: prepare gives the preview and keeps the plan; the handler writes it, with the info line and applied', async () => {
  const { rules, tool, vault, tools, entries } = setup();
  const prepared = await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  assert.deepEqual(prepared, { type: 'planned', preview: { path: 'VT/Plan.md', before: PLAN, after: '# Plan\nStatus: final\n' } });
  assert.equal(tools.pendingWrites, 1);
  assert.equal(vault.textOf('VT/Plan.md'), PLAN, 'nothing written before the handler');
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  assert.deepEqual(result, {
    ok: true,
    text: 'Edited VT/Plan.md: replaced 1 passage (21 → 21 characters).',
    applied: { path: 'VT/Plan.md', before: PLAN, after: '# Plan\nStatus: final\n' },
  });
  assert.equal(vault.textOf('VT/Plan.md'), '# Plan\nStatus: final\n');
  assert.equal(tools.pendingWrites, 0);
  const info = entries.find((e) => e.level === 'info');
  assert.deepEqual([info.source, info.text], ['vault-tools', 'Write applied: vault_edit_note VT/Plan.md (21 → 21 characters)']);
});

test('create: the handler creates the note with its folders', async () => {
  const { rules, tool, vault, entries } = setup();
  const args = { path: 'VT/New/List.md', content: '- a\n- b\n' };
  const prepared = await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'c2' });
  assert.deepEqual(prepared.preview, { path: 'VT/New/List.md', before: null, after: '- a\n- b\n' });
  const result = await tool('vault_create_note').handler(args, { toolCallId: 'c2' });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Created VT/New/List.md (8 characters).');
  assert.deepEqual(result.applied, { path: 'VT/New/List.md', before: null, after: '- a\n- b\n' });
  assert.equal(vault.textOf('VT/New/List.md'), '- a\n- b\n');
  assert.ok(entries.some((e) => e.level === 'info' && e.text === 'Write applied: vault_create_note VT/New/List.md (new, 8 characters)'));
});

test('prepare: a refusal is returned as refused, with the plan\'s feedback, and keeps no plan', async () => {
  const { rules, tools } = setup();
  const prepared = await rules.lookup('vault_edit_note').prepare({ ...editArgs, old_text: 'nope' }, { toolCallId: 'c1' });
  assert.equal(prepared.type, 'refused');
  assert.ok(prepared.feedback.startsWith(PREFIX));
  assert.equal(prepared.reason, 'old text not found');
  assert.equal(tools.pendingWrites, 0);
});

test('no plan: the handler writes nothing and says there is no approved change', async () => {
  const { tool, vault, logText } = setup();
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'unknown' });
  assert.equal(result.ok, false);
  assert.ok(result.forModel.startsWith(PREFIX));
  assert.match(result.forModel, /no approved change for this call/);
  assert.equal(result.reason, 'refused: no approved change');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
  assert.match(logText(), /warn No approved change for unknown/);
});

test('a plan for the other tool is not used', async () => {
  const { rules, tool, vault } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  const result = await tool('vault_create_note').handler({ path: 'VT/Plan.md', content: 'x' }, { toolCallId: 'c1' });
  assert.equal(result.reason, 'refused: no approved change');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
});

test('the note changed between plan and write: nothing written, "note changed", warn line', async () => {
  const { rules, tool, vault, logText } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  vault.setText('VT/Plan.md', `${PLAN}typed by the user\n`);
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  assert.equal(result.ok, false);
  assert.ok(result.forModel.startsWith(PREFIX));
  assert.match(result.forModel, /`VT\/Plan\.md` changed after the change was proposed, so nothing was written\. Read the note again/);
  assert.equal(result.reason, 'refused: note changed');
  assert.equal(vault.textOf('VT/Plan.md'), `${PLAN}typed by the user\n`);
  assert.match(logText(), /warn Write refused \(note changed\): vault_edit_note VT\/Plan\.md/);
});

test('create: a note that appeared meanwhile is "note changed" too', async () => {
  const { rules, tool, vault } = setup();
  const args = { path: 'VT/New.md', content: 'mine' };
  await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'c1' });
  vault.setText('VT/New.md', 'theirs');
  const result = await tool('vault_create_note').handler(args, { toolCallId: 'c1' });
  assert.equal(result.reason, 'refused: note changed');
  assert.equal(vault.textOf('VT/New.md'), 'theirs');
});

test('turned off after the plan: nothing written; the plan is gone', async () => {
  const { rules, tool, vault, settings, tools } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  const edit = tool('vault_edit_note'); // an open session keeps its tools
  settings.vaultToolsEnabled = false;
  const result = await edit.handler(editArgs, { toolCallId: 'c1' });
  assert.ok(result.forModel.startsWith(PREFIX));
  assert.match(result.forModel, /turned off/);
  assert.equal(result.reason, 'refused: vault tools off');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
  assert.equal(tools.pendingWrites, 0, 'taken before the checks, so a refused call leaves no plan');
});

test('scope changed after the plan: nothing written, refused by the scope', async () => {
  const { rules, tool, vault, settings } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  settings.vaultToolsFolders = ['Projects'];
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  assert.ok(result.forModel.startsWith(PREFIX));
  assert.equal(result.reason, 'refused: allowed');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
});

test('a throwing write: failure for the model, the error line, nothing claimed', async () => {
  const { rules, tool, vault, entries } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  vault.failWrite = new Error('disk full');
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  assert.equal(result.ok, false);
  assert.match(result.forModel, /^Writing VT\/Plan\.md failed inside the plugin; nothing may have been written\. Tell the user; do not retry\.$/);
  assert.equal(result.reason, 'write failed');
  const error = entries.find((e) => e.level === 'error');
  assert.match(error.text, /^Writing VT\/Plan\.md failed/);
  assert.match(error.text, /disk full/);
});

test('no log line holds note text, old_text, new_text or content', async () => {
  const { rules, tool, logText, vault } = setup({ notes: { 'VT/Plan.md': 'secret alpha\n' } });
  const edit = { path: 'VT/Plan.md', old_text: 'secret alpha', new_text: 'hidden beta' };
  await rules.lookup('vault_edit_note').prepare(edit, { toolCallId: 'c1' });
  await tool('vault_edit_note').handler(edit, { toolCallId: 'c1' });
  await rules.lookup('vault_create_note').prepare({ path: 'VT/N.md', content: 'gamma words' }, { toolCallId: 'c2' });
  await tool('vault_create_note').handler({ path: 'VT/N.md', content: 'gamma words' }, { toolCallId: 'c2' });
  await rules.lookup('vault_edit_note').prepare({ ...edit, old_text: 'delta' }, { toolCallId: 'c3' });
  vault.failWrite = new Error('x');
  const text = logText();
  for (const secret of ['secret', 'alpha', 'hidden', 'beta', 'gamma', 'delta']) assert.ok(!text.includes(secret), secret);
});
