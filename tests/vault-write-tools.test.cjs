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

function setup({ notes = { 'VT/Plan.md': PLAN }, enabled = true, folders = [], newFolder = '' } = {}) {
  const vault = fakeVault({ notes, newNoteFolder: newFolder });
  const { logger, entries } = recordingLogger();
  const settings = { vaultWriteToolsEnabled: enabled, vaultToolsFolders: folders };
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
    assert.deepEqual(rule.describe({ path: 'VT/Plan.md', content: 'secret' }), { mainArg: 'VT/Plan.md', mainArgNote: 'VT/Plan.md' });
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
    text: 'Edited [[VT/Plan]]: replaced 1 passage (21 → 21 characters).',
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
  assert.equal(result.text, 'Created [[VT/New/List]] (8 characters).');
  assert.deepEqual(result.applied, { path: 'VT/New/List.md', before: null, after: '- a\n- b\n' });
  assert.equal(vault.textOf('VT/New/List.md'), '- a\n- b\n');
  assert.ok(entries.some((e) => e.level === 'info' && e.text === 'Write applied: vault_create_note VT/New/List.md (new, 8 characters, placed by path)'));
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
  assert.match(result.forModel, /\[\[VT\/Plan\]\] changed after the change was proposed, so nothing was written\. Read the note again/);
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

test('note changes turned off after the plan: refused at Allow once, nothing written, one warn line; the plan is gone', async () => {
  const { rules, tool, vault, settings, tools, entries } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  const edit = tool('vault_edit_note'); // an open session keeps its tools
  settings.vaultWriteToolsEnabled = false;
  const result = await edit.handler(editArgs, { toolCallId: 'c1' });
  assert.equal(result.ok, false);
  assert.equal(result.refused, true);
  assert.equal(result.reason, 'refused: note changes off');
  assert.equal(result.forModel, 'Not a user decision: the plugin refused this call because changing notes is turned off in the plugin settings.');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
  assert.equal(tools.pendingWrites, 0, 'taken before the checks, so a refused call leaves no plan');
  assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => [e.source, e.text]), [['vault-tools', 'Write called while note changes are off: vault_edit_note']]);
});

test('create with note changes off: refused before the card, nothing written', async () => {
  const { rules, vault, settings, tools } = setup();
  settings.vaultWriteToolsEnabled = false;
  const prepared = await rules.lookup('vault_create_note').prepare({ path: 'VT/New.md', content: 'x' }, { toolCallId: 'c2' });
  assert.deepEqual(prepared, { type: 'refused', feedback: 'Not a user decision: the plugin refused this call because changing notes is turned off in the plugin settings.', reason: 'refused: note changes off' });
  assert.equal(vault.textOf('VT/New.md'), undefined);
  assert.equal(tools.pendingWrites, 0);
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
  assert.match(result.forModel, /^Writing \[\[VT\/Plan\]\] failed inside the plugin; nothing may have been written\. Tell the user; do not retry\.$/);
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

// ── vault-undo baseline (task 1.1): only an applied write carries `applied` ──

test('baseline: a refused or failed write carries no applied', async () => {
  const changed = setup();
  await changed.rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  changed.vault.setText('VT/Plan.md', 'typed\n');
  assert.equal('applied' in await changed.tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' }), false, 'note changed');

  const failed = setup();
  await failed.rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  failed.vault.failWrite = new Error('disk full');
  assert.equal('applied' in await failed.tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' }), false, 'write failed');

  const none = setup();
  assert.equal('applied' in await none.tool('vault_edit_note').handler(editArgs, { toolCallId: 'x' }), false, 'no plan');
});

// ── vault-undo (task 2.3): applied writes go into the journal ──

test('journal: an applied edit and create each add one entry with path, before (or null) and after', async () => {
  const { rules, tool, tools } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  const args = { path: 'VT/New.md', content: 'hello\n' };
  await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'c2' });
  await tool('vault_create_note').handler(args, { toolCallId: 'c2' });
  assert.equal(tools.journal.size, 2);
  const edit = tools.journal.entryFor('c1');
  assert.deepEqual([edit.tool, edit.path, edit.before, edit.after], ['vault_edit_note', 'VT/Plan.md', PLAN, '# Plan\nStatus: final\n']);
  const created = tools.journal.entryFor('c2');
  assert.deepEqual([created.tool, created.path, created.before, created.after], ['vault_create_note', 'VT/New.md', null, 'hello\n']);
});

test('journal: a "note changed", a failed write, a refusal and a call without a plan add none', async () => {
  const { rules, tool, tools, vault, settings } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c1' });
  vault.setText('VT/Plan.md', 'typed\n');
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c1' });
  vault.setText('VT/Plan.md', PLAN);
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c2' });
  vault.failWrite = new Error('disk full');
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c2' });
  vault.failWrite = null;
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'c3' });
  settings.vaultToolsFolders = ['Projects'];
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'c3' });
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'none' });
  assert.equal(tools.journal.size, 0);
});

test('the write tools describe note text as Obsidian Flavored Markdown, not in a code fence (obsidian-markdown-guidance)', () => {
  const { tool } = setup();
  for (const name of ['vault_create_note', 'vault_edit_note']) {
    assert.match(tool(name).description, /Obsidian Flavored Markdown/, name);
  }
  const fenceRule = /Obsidian Flavored Markdown[^]*not wrapped in a code fence/;
  assert.match(tool('vault_create_note').parameters.properties.content.description, fenceRule);
  assert.match(tool('vault_edit_note').parameters.properties.new_text.description, fenceRule);
});


// ── Edit by a link (note-link-tools 4.3) ──

test('edit by link: the card, the write and the journal hold the resolved path; a Decline restores it', async () => {
  const { rules, tool, vault, tools } = setup();
  const args = { path: '[[Plan]]', old_text: 'Status: draft', new_text: 'Status: final' };
  const prepared = await rules.lookup('vault_edit_note').prepare(args, { toolCallId: 'l1' });
  assert.deepEqual(prepared, { type: 'planned', preview: { path: 'VT/Plan.md', before: PLAN, after: '# Plan\nStatus: final\n' } });
  const result = await tool('vault_edit_note').handler(args, { toolCallId: 'l1' });
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Edited [[VT/Plan]]: replaced 1 passage (21 → 21 characters).');
  assert.deepEqual(result.applied, { path: 'VT/Plan.md', before: PLAN, after: '# Plan\nStatus: final\n' });
  assert.equal(tools.journal.entryFor('l1').path, 'VT/Plan.md');
  assert.equal(vault.textOf('VT/Plan.md'), '# Plan\nStatus: final\n');
  tools.reviews.bind('l1', 'conv', 't1');
  const outcome = await tools.reviews.decline('conv', 'VT/Plan.md', 'button');
  assert.equal(outcome.type, 'declined');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
});

test('edit by link: a link that fits two notes adds the ambiguity clause to the result', async () => {
  const { rules, tool } = setup({ notes: { 'VT/Plan.md': PLAN, 'Old/Plan.md': 'old' } });
  const args = { path: '[[Plan]]', old_text: 'Status: draft', new_text: 'Status: final' };
  const prepared = await rules.lookup('vault_edit_note').prepare(args, { toolCallId: 'l2' });
  assert.equal(prepared.type, 'planned');
  assert.equal(prepared.preview.path, 'VT/Plan.md', 'the fake picks the shortest path');
  const result = await tool('vault_edit_note').handler(args, { toolCallId: 'l2' });
  assert.equal(result.text, 'Edited [[VT/Plan]]: replaced 1 passage (21 → 21 characters). [[Plan]] fits 2 notes; this is the one Obsidian opens; others: [[Old/Plan]]');
});

test('edit by link: the other note is left out of the clause when it is outside the allowed folders', async () => {
  const { rules, tool } = setup({ notes: { 'VT/Plan.md': PLAN, 'Old/Plan.md': 'old' }, folders: ['VT'] });
  const args = { path: '[[Plan]]', old_text: 'Status: draft', new_text: 'Status: final' };
  await rules.lookup('vault_edit_note').prepare(args, { toolCallId: 'l4' });
  const result = await tool('vault_edit_note').handler(args, { toolCallId: 'l4' });
  assert.equal(result.text, 'Edited [[VT/Plan]]: replaced 1 passage (21 → 21 characters).');
});

test('edit: describe gives the resolved path of a link, the raw argument when nothing resolves, and never the path of a note outside the scope', () => {
  const notes = { 'VT/Plan.md': PLAN, 'Journal/Diary.md': 'x' };
  const { rules } = setup({ notes, folders: ['VT'] });
  const describe = (path) => rules.describe('vault_edit_note', { path });
  assert.deepEqual(describe('[[Plan]]'), { mainArg: 'VT/Plan.md', mainArgNote: 'VT/Plan.md' });
  assert.deepEqual(describe('VT/Plan.md'), { mainArg: 'VT/Plan.md', mainArgNote: 'VT/Plan.md' });
  assert.deepEqual(describe('[[Missing]]'), { mainArg: '[[Missing]]' });
  assert.deepEqual(describe('[[Diary]]'), { mainArg: '[[Diary]]' });
  assert.deepEqual(rules.describe('vault_edit_note', {}), {});
  assert.deepEqual(rules.describe('vault_create_note', { path: '[[Plan]]', content: 'x' }), { mainArg: '[[Plan]]' }, 'create: a link that names a note gives no note');
  assert.deepEqual(rules.describe('vault_create_note', { path: 'VT/New.md', content: 'x' }), { mainArg: 'VT/New.md', mainArgNote: 'VT/New.md' }, 'create: its path, a new note');
  assert.deepEqual(rules.describe('vault_create_note', { path: 'Journal/New.md', content: 'x' }), { mainArg: 'Journal/New.md' }, 'create outside the scope: no note');
  assert.deepEqual(rules.describe('vault_edit_note', { path: 'Journal/Diary.md' }), { mainArg: 'Journal/Diary.md' }, 'a path outside the scope: no note');
});

test('the edit tool description and path parameter give the note as a full-folder link, with no .md example', () => {
  const { tool } = setup();
  const edit = tool('vault_edit_note');
  assert.match(edit.description, /`\[\[Projects\/Plan\]\]`/);
  assert.match(edit.parameters.properties.path.description, /`\[\[Projects\/Plan\]\]`/);
  assert.ok(!/\.md/.test(edit.description), edit.description);
  assert.ok(!/\.md/.test(edit.parameters.properties.path.description));
});


// ── create given a link (note-link-create 1.1; design.md Decisions 5, 8, 10) ──

test('the create description and path parameter give a full-folder link, say where a link without a folder goes, and show no .md example', () => {
  const { tool } = setup();
  const create = tool('vault_create_note');
  assert.equal(create.description, 'Create a new note in the user\'s Obsidian vault, written in Obsidian Flavored Markdown. '
    + 'Give the new note as its link, e.g. `[[Projects/Ideas]]`: a link with folders creates the note there, with missing folders; '
    + 'a link without a folder, e.g. `[[Ideas]]`, puts it where the user\'s Obsidian creates new notes. A vault path works too. '
    + 'The user sees the full text and must approve it. Fails if the link already names a note; use vault_edit_note to change one.');
  const path = create.parameters.properties.path;
  assert.equal('pattern' in path, false, 'no pattern');
  assert.equal(path.description, 'The new note: its link, e.g. `[[Projects/Ideas]]`, or its vault path.');
  assert.ok(!/\.md/.test(create.description), create.description);
  assert.ok(!/\.md/.test(path.description));
});

test('create: describe places a link, gives the card its path, and never a path outside the scope', () => {
  const { rules } = setup({ notes: { 'VT/Plan.md': PLAN, 'Projects/Ideas.md': 'x' }, newFolder: 'Inbox', folders: ['Inbox', 'VT', 'Projects'] });
  const describe = (path) => rules.describe('vault_create_note', { path, content: 'x' });
  assert.deepEqual(describe('[[Scratch]]'), { mainArg: '[[Scratch]]', mainArgNote: 'Inbox/Scratch.md' });
  assert.deepEqual(describe('[[Some/Scratch]]'), { mainArg: '[[Some/Scratch]]' }, 'outside the allowed folders: no note');
  assert.deepEqual(describe('[[VT/Scratch]]'), { mainArg: '[[VT/Scratch]]', mainArgNote: 'VT/Scratch.md' });
  assert.deepEqual(describe('[[Ideas]]'), { mainArg: '[[Ideas]]' }, 'a link that names a note');
  assert.deepEqual(describe('[[Scratch#Goals]]'), { mainArg: '[[Scratch#Goals]]' }, 'a heading');
  assert.deepEqual(rules.describe('vault_create_note', {}), {});
});

test('create by link: the handler creates the note in the new-note folder; the result and the info line name where', async () => {
  const { rules, tool, vault, entries } = setup({ newFolder: 'Inbox' });
  const args = { path: '[[Ideas]]', content: 'a\nb' };
  const prepared = await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'k1' });
  assert.deepEqual(prepared, { type: 'planned', preview: { path: 'Inbox/Ideas.md', before: null, after: 'a\nb' } });
  const result = await tool('vault_create_note').handler(args, { toolCallId: 'k1' });
  assert.equal(result.text, 'Created [[Inbox/Ideas]] (3 characters).');
  assert.equal(vault.textOf('Inbox/Ideas.md'), 'a\nb');
  const info = entries.find((e) => e.level === 'info');
  assert.equal(info.text, 'Write applied: vault_create_note Inbox/Ideas.md (new, 3 characters, placed by new-note location)');
});

test('create: the info line says "placed by link folder" and "placed by path"', async () => {
  const { rules, tool, entries } = setup();
  for (const [id, path, by] of [['k2', '[[Some/Folder/Note]]', 'link folder'], ['k3', 'VT/Other.md', 'path']]) {
    const args = { path, content: 'x' };
    await rules.lookup('vault_create_note').prepare(args, { toolCallId: id });
    await tool('vault_create_note').handler(args, { toolCallId: id });
    assert.match(entries.filter((e) => e.level === 'info').pop().text, new RegExp(`\\(new, 1 characters, placed by ${by}\\)$`));
  }
});

test('create by link: the handler writes the planned path even if the new-note folder changed after the card', async () => {
  const { rules, tool, vault } = setup({ newFolder: 'Inbox' });
  const args = { path: '[[Ideas]]', content: 'x' };
  await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'k4' });
  vault.newFolder = 'Elsewhere';
  const result = await tool('vault_create_note').handler(args, { toolCallId: 'k4' });
  assert.equal(result.text, 'Created [[Inbox/Ideas]] (1 characters).');
  assert.equal(vault.textOf('Inbox/Ideas.md'), 'x');
  assert.equal(vault.textOf('Elsewhere/Ideas.md'), undefined);
});

test('create by link: no log line holds the content, a heading or the display text', async () => {
  const { rules, tool, logText } = setup({ newFolder: 'Inbox' });
  const args = { path: '[[Ideas|Display name]]', content: 'secret content' };
  await rules.lookup('vault_create_note').prepare(args, { toolCallId: 'k5' });
  await tool('vault_create_note').handler(args, { toolCallId: 'k5' });
  await rules.lookup('vault_create_note').prepare({ path: '[[Ideas#Secret heading]]', content: 'secret content' }, { toolCallId: 'k6' });
  for (const secret of ['secret content', 'Display name', 'Secret heading']) assert.ok(!logText().includes(secret), secret);
});

// ── write-without-card baseline (task 1.1): written against today's code, before the plan path goes ──
// Tests marked "task 3.1 rewrites" drive the handler through the rule's prepare (the Allow-once step);
// task 3.1 drops that step and keeps the assertions.

test('baseline (task 3.1 rewrites): an edit is written and journaled with the text before and after', async () => {
  const { rules, tool, vault, tools } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'b1' });
  const result = await tool('vault_edit_note').handler(editArgs, { toolCallId: 'b1' });
  assert.equal(result.ok, true);
  assert.equal(vault.textOf('VT/Plan.md'), '# Plan\nStatus: final\n');
  const entry = tools.journal.entryFor('b1');
  assert.deepEqual([entry.tool, entry.path, entry.before, entry.after], ['vault_edit_note', 'VT/Plan.md', PLAN, '# Plan\nStatus: final\n']);
});

test('baseline (task 3.1 rewrites): an edit outside "Allowed folders" is refused ("refused: allowed") and writes nothing', async () => {
  const { rules, vault, tools } = setup({ folders: ['Projects'] });
  const prepared = await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'b2' });
  assert.equal(prepared.type, 'refused');
  assert.equal(prepared.reason, 'refused: allowed');
  assert.equal(vault.textOf('VT/Plan.md'), PLAN);
  assert.deepEqual(vault.writes, []);
  assert.equal(tools.journal.size, 0);
});

test('baseline (task 3.1 rewrites): a write while note changes are off is refused ("refused: note changes off")', async () => {
  const { rules, vault, settings } = setup();
  settings.vaultWriteToolsEnabled = false;
  for (const [name, args] of [['vault_edit_note', editArgs], ['vault_create_note', { path: 'VT/New.md', content: 'x' }]]) {
    const prepared = await rules.lookup(name).prepare(args, { toolCallId: `off-${name}` });
    assert.equal(prepared.reason, 'refused: note changes off', name);
  }
  assert.deepEqual(vault.writes, []);
});

test('baseline (task 3.1 rewrites): an applied write opens the note\'s review once its call is bound to a conversation', async () => {
  const { rules, tool, tools } = setup();
  await rules.lookup('vault_edit_note').prepare(editArgs, { toolCallId: 'b3' });
  tools.reviews.bind('b3', 'conv', 't1');
  await tool('vault_edit_note').handler(editArgs, { toolCallId: 'b3' });
  const rows = tools.reviews.list('conv');
  assert.deepEqual(rows.map((r) => r.path), ['VT/Plan.md']);
  assert.equal(tools.reviews.openCount, 1);
});

test('baseline: the applied info line names tool, path and sizes, no note text', async () => {
  const { rules, tool, entries } = setup({ notes: { 'VT/Plan.md': 'secret alpha\n' } });
  const edit = { path: 'VT/Plan.md', old_text: 'secret alpha', new_text: 'hidden beta' };
  await rules.lookup('vault_edit_note').prepare(edit, { toolCallId: 'b4' });
  await tool('vault_edit_note').handler(edit, { toolCallId: 'b4' });
  const info = entries.filter((e) => e.level === 'info');
  assert.deepEqual(info.map((e) => [e.source, e.text]), [['vault-tools', 'Write applied: vault_edit_note VT/Plan.md (13 → 12 characters)']]);
});
