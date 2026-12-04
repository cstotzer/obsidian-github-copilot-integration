// The undo journal (src/core/vault-tools/journal.ts): vault-undo design.md,
// Decisions 2 and 6, task 2.2, against the fake VaultPort.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { UndoJournal, UNDO_JOURNAL_CAP, undoNoticeParts } = loadSource('core/vault-tools/journal.ts');

/** The notice's parts with each note as its path: the notice before it is linked. */
const undoNoticeText = (outcome) => undoNoticeParts(outcome).map((part) => (typeof part === 'string' ? part : part.note)).join('');

const DRAFT = '# Plan\nStatus: draft\n';
const FINAL = '# Plan\nStatus: final\n';

function setup({ notes = { 'VT/Plan.md': FINAL, 'VT/New.md': 'new text' }, cap } = {}) {
  const vault = fakeVault({ notes });
  const { logger, entries } = recordingLogger();
  let now = 0;
  const undone = [];
  const journal = new UndoJournal({ port: vault, log: logger.forSource('vault-tools'), now: () => ++now, onUndone: (entry) => undone.push(entry), ...(cap ? { cap } : {}) });
  const events = [];
  journal.subscribe((id) => events.push(id));
  const edit = (id = 'c1', path = 'VT/Plan.md') => journal.record({ id, tool: 'vault_edit_note', path, before: DRAFT, after: FINAL });
  const create = (id = 'c2', path = 'VT/New.md') => journal.record({ id, tool: 'vault_create_note', path, before: null, after: 'new text' });
  return { vault, journal, entries, events, undone, edit, create, lines: (level) => entries.filter((e) => !level || e.level === level).map((e) => e.text) };
}

test('record: an applied entry with path, before, after, time and id; a debug line', () => {
  const { journal, edit, lines } = setup();
  const entry = edit();
  assert.deepEqual(entry, { id: 'c1', tool: 'vault_edit_note', path: 'VT/Plan.md', before: DRAFT, after: FINAL, at: 1, state: 'applied' });
  assert.equal(journal.entryFor('c1'), entry);
  assert.equal(journal.entryFor('other'), undefined);
  assert.deepEqual(lines('debug'), ['Journal: recorded vault_edit_note VT/Plan.md; 1 entries']);
});

test('undo an edit: restored, the entry undone, an info line', async () => {
  const { journal, vault, edit, lines } = setup();
  edit();
  const outcome = await journal.undo('c1', 'button');
  assert.equal(outcome.type, 'undone');
  assert.equal(outcome.how, 'restored');
  assert.equal(vault.textOf('VT/Plan.md'), DRAFT);
  assert.equal(journal.entryFor('c1').state, 'undone');
  assert.deepEqual(lines('info'), ['Undo applied by button: VT/Plan.md (restored)']);
  assert.equal(undoNoticeText(outcome), "Undid the agent's edit of VT/Plan.md.");
});

test('undo a create: trashed', async () => {
  const { journal, vault, create, lines } = setup();
  create();
  const outcome = await journal.undo('c2', 'button');
  assert.deepEqual([outcome.type, outcome.how], ['undone', 'trashed']);
  assert.equal(vault.stat('VT/New.md'), null);
  assert.deepEqual(vault.writes, [['trash', 'VT/New.md']]);
  assert.deepEqual(lines('info'), ['Undo applied by button: VT/New.md (moved to trash)']);
  assert.equal(undoNoticeText(outcome), 'Moved VT/New.md to the trash.');
});

test('refused when the note changed: nothing changes, the entry stays applied', async () => {
  const { journal, vault, edit, create, lines } = setup();
  edit();
  create();
  vault.setText('VT/Plan.md', `${FINAL}typed\n`);
  vault.setText('VT/New.md', 'new text, typed');
  for (const id of ['c1', 'c2']) {
    const outcome = await journal.undo(id, 'button');
    assert.deepEqual([outcome.type, outcome.reason], ['refused', 'note-changed']);
    assert.equal(journal.entryFor(id).state, 'applied');
  }
  assert.equal(vault.textOf('VT/Plan.md'), `${FINAL}typed\n`);
  assert.equal(vault.textOf('VT/New.md'), 'new text, typed');
  assert.deepEqual(lines('info'), ['Undo refused by button (note changed): VT/Plan.md', 'Undo refused by button (note changed): VT/New.md']);
  assert.equal(undoNoticeText(await journal.undo('c1', 'button')), "VT/Plan.md changed since the agent's edit; not undone.");
});

test('refused when the note is missing (renamed): nothing trashed, the entry stays applied', async () => {
  const { journal, vault, create, lines } = setup();
  create();
  vault.remove('VT/New.md');
  const outcome = await journal.undo('c2', 'button');
  assert.deepEqual([outcome.type, outcome.reason], ['refused', 'note-missing']);
  assert.equal(journal.entryFor('c2').state, 'applied');
  assert.deepEqual(vault.writes, []);
  assert.deepEqual(lines('info'), ['Undo refused by button (note missing): VT/New.md']);
  assert.equal(undoNoticeText(outcome), 'VT/New.md no longer exists; not undone.');
});

test('already undone: refused, the vault is not touched again', async () => {
  const { journal, vault, edit, lines } = setup();
  edit();
  await journal.undo('c1', 'button');
  vault.setText('VT/Plan.md', FINAL); // even if the text is back, a second undo does nothing
  const outcome = await journal.undo('c1', 'button');
  assert.deepEqual([outcome.type, outcome.reason], ['refused', 'already-undone']);
  assert.equal(vault.textOf('VT/Plan.md'), FINAL);
  assert.equal(lines('info').at(-1), 'Undo refused by button (already undone): VT/Plan.md');
  assert.equal(undoNoticeText(outcome), 'This edit is already undone.');
});

test('unknown id: refused with no entry', async () => {
  const { journal, lines } = setup();
  const outcome = await journal.undo('nope', 'button');
  assert.deepEqual(outcome, { type: 'refused', id: 'nope', entry: null, reason: 'unknown-entry' });
  assert.deepEqual(lines('info'), ['Undo refused by button (unknown entry): nope']);
});

test('a throwing vault: failed, an error line with the error, the entry stays applied', async () => {
  const { journal, vault, edit, lines } = setup();
  edit();
  vault.failWrite = new Error('disk full');
  const outcome = await journal.undo('c1', 'button');
  assert.equal(outcome.type, 'failed');
  assert.equal(outcome.error, vault.failWrite);
  assert.equal(journal.entryFor('c1').state, 'applied');
  const [error] = lines('error');
  assert.match(error, /^Undo of VT\/Plan\.md by button failed/);
  assert.match(error, /disk full/);
  assert.equal(undoNoticeText(outcome), 'Could not undo the edit of VT/Plan.md. See the log.');
});

test('undoLast: the newest applied entry; it does not skip a refused one', async () => {
  const { journal, vault, edit } = setup({ notes: { 'VT/Plan.md': FINAL, 'VT/Other.md': FINAL } });
  edit('a', 'VT/Plan.md');
  edit('b', 'VT/Other.md');
  vault.setText('VT/Other.md', 'typed');
  const refused = await journal.undoLast('command');
  assert.deepEqual([refused.type, refused.entry.id], ['refused', 'b']);
  assert.equal(vault.textOf('VT/Plan.md'), FINAL, 'the older write is not undone silently');
  vault.setText('VT/Other.md', FINAL);
  assert.equal((await journal.undoLast('command')).entry.id, 'b');
  assert.equal((await journal.undoLast('command')).entry.id, 'a');
  assert.equal(await journal.undoLast('command'), null);
  assert.equal(undoNoticeText(null), 'No agent edit to undo in this Obsidian session.');
});

test(`the cap: the ${UNDO_JOURNAL_CAP + 1}st write drops the oldest entry`, () => {
  const { journal, edit, events, lines } = setup();
  for (let i = 0; i < UNDO_JOURNAL_CAP; i++) edit(`c${i}`);
  assert.equal(journal.size, UNDO_JOURNAL_CAP);
  events.length = 0;
  edit('newest');
  assert.equal(journal.size, UNDO_JOURNAL_CAP);
  assert.equal(journal.entryFor('c0'), undefined);
  assert.ok(journal.entryFor('c1'));
  assert.deepEqual(events, ['c0', 'newest'], 'the dropped entry\'s card hears of it too');
  assert.equal(lines('debug').at(-1), `Journal: recorded vault_edit_note VT/Plan.md; ${UNDO_JOURNAL_CAP} entries, dropped oldest`);
});

test('changed events after record and after each undo, with the entry id; unsubscribe stops them', async () => {
  const { journal, vault, edit, events } = setup();
  edit();
  assert.deepEqual(events, ['c1']);
  vault.setText('VT/Plan.md', 'typed');
  await journal.undo('c1', 'button');
  vault.setText('VT/Plan.md', FINAL);
  await journal.undo('c1', 'button');
  assert.deepEqual(events, ['c1', 'c1', 'c1']);
  const later = [];
  const off = journal.subscribe((id) => later.push(id));
  off();
  edit('c3');
  assert.deepEqual(later, []);
});

test('two clicks while an undo runs get the same outcome; the vault is written once', async () => {
  const { journal, vault, edit } = setup();
  edit();
  const [a, b] = await Promise.all([journal.undo('c1', 'button'), journal.undo('c1', 'button')]);
  assert.equal(a, b);
  assert.deepEqual(vault.writes, [['replace', 'VT/Plan.md']]);
});

test('no note text in any log line', async () => {
  const notes = { 'VT/Plan.md': 'secret alpha', 'VT/New.md': 'gamma words' };
  const { journal, vault, lines } = setup({ notes });
  journal.record({ id: 'e', tool: 'vault_edit_note', path: 'VT/Plan.md', before: 'hidden beta', after: 'secret alpha' });
  journal.record({ id: 'n', tool: 'vault_create_note', path: 'VT/New.md', before: null, after: 'gamma words' });
  await journal.undo('n', 'button');
  vault.setText('VT/Plan.md', 'delta typed');
  await journal.undo('e', 'button');
  vault.failWrite = new Error('x');
  await journal.undo('e', 'button');
  const text = lines().join('\n');
  for (const secret of ['secret', 'alpha', 'hidden', 'beta', 'gamma', 'delta']) assert.ok(!text.includes(secret), secret);
});

test('undo does not depend on the scope or the note-changes setting (the journal never reads them)', async () => {
  // The journal gets no settings at all; a vault-tools setup with tools off and another folder allowed still undoes.
  const { VaultTools } = loadSource('core/vault-tools/service.ts');
  const vault = fakeVault({ notes: { 'VT/Plan.md': DRAFT } });
  const { logger } = recordingLogger();
  const settings = { vaultWriteToolsEnabled: true, vaultToolsFolders: [] };
  const tools = new VaultTools({ port: vault, log: logger.forSource('vault-tools'), settings: () => settings, now: () => 0, yieldNow: async () => {} });
  const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
  const rules = new ToolRuleRegistry();
  tools.registerRules(rules);
  const args = { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: final' };
  await rules.lookup('vault_edit_note').prepare(args, { toolCallId: 'c1' });
  await tools.tools().find((t) => t.name === 'vault_edit_note').handler(args, { toolCallId: 'c1' });
  settings.vaultToolsFolders = ['Journal'];
  settings.vaultWriteToolsEnabled = false;
  const outcome = await tools.journal.undo('c1', 'button');
  assert.equal(outcome.type, 'undone');
  assert.equal(vault.textOf('VT/Plan.md'), DRAFT);
});

// ── The trigger and onUndone (amendment, task 3.3) ──

test('trigger: the applied, refused and error lines name button or command', async () => {
  const { journal, vault, edit, lines } = setup({ notes: { 'VT/Plan.md': FINAL, 'VT/Other.md': FINAL } });
  edit('a', 'VT/Plan.md');
  edit('b', 'VT/Other.md');
  await journal.undoLast('command');
  vault.setText('VT/Plan.md', 'typed');
  await journal.undo('a', 'button');
  await journal.undoLast('command');
  vault.setText('VT/Plan.md', FINAL);
  vault.failWrite = new Error('disk full');
  await journal.undo('a', 'command');
  assert.deepEqual(lines('info'), [
    'Undo applied by command: VT/Other.md (restored)',
    'Undo refused by button (note changed): VT/Plan.md',
    'Undo refused by command (note changed): VT/Plan.md',
  ]);
  assert.match(lines('error')[0], /^Undo of VT\/Plan\.md by command failed/);
});

test('onUndone: once per applied undo with the undone entry; never for a refused or failed one', async () => {
  const { journal, vault, edit, create, undone } = setup();
  edit();
  create();
  vault.setText('VT/Plan.md', 'typed');
  await journal.undo('c1', 'button');
  vault.failWrite = new Error('x');
  await journal.undo('c2', 'button');
  assert.deepEqual(undone, []);
  vault.failWrite = null;
  await journal.undo('c2', 'command');
  await journal.undo('c2', 'command');
  assert.equal(undone.length, 1);
  assert.deepEqual([undone[0].id, undone[0].state, undone[0].tool], ['c2', 'undone', 'vault_create_note']);
});

test('undoNoticeParts: every outcome, with the note as its own part (note-link-display, Decision 6)', async () => {
  const { journal, vault, edit, create } = setup();
  edit();
  create();
  assert.deepEqual(undoNoticeParts(await journal.undo('c1', 'button')), ["Undid the agent's edit of ", { note: 'VT/Plan.md' }, '.']);
  assert.deepEqual(undoNoticeParts(await journal.undo('c2', 'button')), ['Moved ', { note: 'VT/New.md' }, ' to the trash.']);
  assert.deepEqual(undoNoticeParts(await journal.undo('c1', 'button')), ['This edit is already undone.']);
  assert.deepEqual(undoNoticeParts(await journal.undo('nope', 'button')), ['This edit can no longer be undone in this Obsidian session.']);
  assert.deepEqual(undoNoticeParts(null), ['No agent edit to undo in this Obsidian session.']);
  edit('c3');
  vault.setText('VT/Plan.md', 'typed');
  assert.deepEqual(undoNoticeParts(await journal.undo('c3', 'button')), [{ note: 'VT/Plan.md' }, " changed since the agent's edit; not undone."]);
  create('c4', 'VT/Gone.md');
  assert.deepEqual(undoNoticeParts(await journal.undo('c4', 'button')), [{ note: 'VT/Gone.md' }, ' no longer exists; not undone.']);
  assert.deepEqual(undoNoticeParts({ type: 'failed', entry: { path: 'VT/Plan.md' } }), ['Could not undo the edit of ', { note: 'VT/Plan.md' }, '. See the log.']);
  assert.deepEqual(undoNoticeParts({ type: 'refused', reason: 'note-changed' }), ['The note', " changed since the agent's edit; not undone."]);
});
