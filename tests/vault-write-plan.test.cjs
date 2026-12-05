// Planning a vault write (src/core/vault-tools/plan.ts) and the pending plans
// (pending.ts): vault-write-tools design.md, Decisions 3 and 5, task 2.2.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { vaultToolContext } = require('./helpers/vault-tool-context.cjs');

const P = loadSource('core/vault-tools/plan.ts');
const { PendingWrites, MAX_PENDING_WRITES } = loadSource('core/vault-tools/pending.ts');
const { REFUSAL_PREFIX } = loadSource('core/permissions/feedback.ts');
const { refusal } = loadSource('core/vault-tools/results.ts');

const PREFIX = 'Not a user decision: the plugin refused this call because ';

function setup(notes = { 'VT/Plan.md': '# Plan\nStatus: draft\nTODO one\nTODO two\n' }, opts = {}) {
  return vaultToolContext({ vault: fakeVault({ notes, ...opts.vault }), ...opts });
}

function refused(result, pattern) {
  assert.equal(result.ok, false, 'refused');
  assert.ok(result.feedback.startsWith(PREFIX), result.feedback);
  assert.ok(result.feedback.endsWith('.'), 'reads as one sentence');
  if (pattern) assert.match(result.feedback, pattern);
}

test('the refusal wording lives in one place: REFUSAL_PREFIX builds refusal()', () => {
  assert.equal(REFUSAL_PREFIX, PREFIX);
  assert.equal(refusal('x'), `${PREFIX}x.`);
});

// ── vault_edit_note ──

test('edit: a passage found once is replaced; the rest of the note is kept', async () => {
  const { ctx } = setup();
  const result = await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: final' });
  assert.deepEqual(result, {
    ok: true,
    plan: { tool: 'vault_edit_note', path: 'VT/Plan.md', before: '# Plan\nStatus: draft\nTODO one\nTODO two\n', after: '# Plan\nStatus: final\nTODO one\nTODO two\n' },
  });
});

test('edit: the note is read fresh, not from the cache', async () => {
  const { ctx, vault } = setup();
  await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'x' });
  assert.equal(vault.freshReads, 1);
  assert.equal(vault.readCount, 0);
});

test('edit: a passage found 0 times is refused with "read the note again"', async () => {
  const { ctx } = setup();
  const result = await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: done', new_text: 'x' });
  refused(result, /old_text was not found in \[\[VT\/Plan\]\]\. Read the note again and copy the passage exactly/);
  assert.equal(result.reason, 'old text not found');
});

test('edit: a passage found 2 times is refused with the count', async () => {
  const { ctx } = setup();
  const result = await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'TODO', new_text: 'DONE' });
  refused(result, /old_text occurs 2 times in \[\[VT\/Plan\]\]\. Include more of the surrounding text so it occurs once\.$/);
  assert.equal(result.reason, 'old text found 2 times');
});

test('edit: overlapping occurrences count (`aa` in `aaa` is 2)', async () => {
  const { ctx } = setup({ 'A.md': 'aaa' });
  const result = await P.planEdit(ctx, { path: 'A.md', old_text: 'aa', new_text: 'b' });
  refused(result, /occurs 2 times/);
});

test('edit: CRLF note, LF passage: found on retry; the note keeps its CRLF endings', async () => {
  const { ctx } = setup({ 'W.md': 'one\r\ntwo\r\nthree\r\n' });
  const result = await P.planEdit(ctx, { path: 'W.md', old_text: 'one\ntwo', new_text: 'uno\ndos' });
  assert.equal(result.ok, true);
  assert.equal(result.plan.after, 'uno\r\ndos\r\nthree\r\n');
});

test('edit: CRLF retry that still finds nothing is refused as not found', async () => {
  const { ctx } = setup({ 'W.md': 'one\r\ntwo\r\n' });
  refused(await P.planEdit(ctx, { path: 'W.md', old_text: 'one\nthree', new_text: 'x' }), /was not found/);
});

test('edit: old_text equal to new_text is refused as nothing to change', async () => {
  const { ctx } = setup();
  const result = await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: draft' });
  refused(result, /nothing to change/);
  assert.equal(result.reason, 'nothing to change');
});

test('edit: each cap and argument type is refused as invalid arguments', async () => {
  const { ctx } = setup({ 'Big.md': 'x'.repeat(999_990) + 'MARK' });
  const cases = [
    [{ path: 'Big.md', old_text: '', new_text: 'x' }, /old_text/],
    [{ path: 'Big.md', old_text: 'a'.repeat(50_001), new_text: 'x' }, /50,000/],
    [{ path: 'Big.md', old_text: 'MARK', new_text: 'n'.repeat(200_001) }, /200,000/],
    [{ path: 'Big.md', old_text: 3, new_text: 'x' }, /old_text/],
    [{ path: 'Big.md', old_text: 'MARK' }, /new_text/],
  ];
  for (const [args, pattern] of cases) {
    const result = await P.planEdit(ctx, args);
    refused(result, pattern);
    assert.match(result.feedback, /the arguments are invalid/);
    assert.equal(result.reason, 'invalid arguments');
  }
  assert.equal((await P.planEdit(ctx, { path: 'Big.md', old_text: 'a'.repeat(50_000), new_text: 'x' })).reason, 'old text not found', '50,000 is allowed');
  const big = await P.planEdit(ctx, { path: 'Big.md', old_text: 'MARK', new_text: 'n'.repeat(20) });
  refused(big, /larger than 1,000,000 characters/);
  assert.equal(big.reason, 'too large');
});

test('edit: a missing note and a folder are refused', async () => {
  const { ctx } = setup();
  const missing = await P.planEdit(ctx, { path: 'VT/Gone.md', old_text: 'a', new_text: 'b' });
  refused(missing, /no note exists at \[\[VT\/Gone\]\]\. Use vault_create_note for a new note, or vault_search_notes to find it\.$/);
  assert.equal(missing.reason, 'note missing');
  const { ctx: ctx2 } = setup({ 'Dir.md/x.md': 'x' });
  const folder = await P.planEdit(ctx2, { path: 'Dir.md', old_text: 'a', new_text: 'b' });
  refused(folder, /`Dir\.md` is a folder/);
  assert.equal(folder.reason, 'is a folder');
});

test('edit: outside the allowed folders is refused by the scope, with its warn line', async () => {
  const { ctx, logText } = setup(undefined, { folders: ['Projects'] });
  const result = await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'x' });
  refused(result, /outside the folders the user allows/);
  assert.equal(result.reason, 'refused: allowed');
  assert.match(logText(), /Path refused \(allowed\): vault_edit_note VT\/Plan\.md/);
});

test('edit: the config folder is refused by the scope', async () => {
  const { ctx } = setup();
  refused(await P.planEdit(ctx, { path: '.obsidian/app.md', old_text: 'a', new_text: 'b' }), /config folder/);
});

test('edit and create: note changes off is refused before anything is read, with one warn line each', async () => {
  for (const [tool, plan] of [
    ['vault_edit_note', (ctx) => P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'x' })],
    ['vault_create_note', (ctx) => P.planCreate(ctx, { path: 'VT/New.md', content: 'x' })],
  ]) {
    const { ctx, vault, entries } = setup(undefined, { enabled: false });
    const result = await plan(ctx);
    refused(result);
    assert.equal(result.reason, 'refused: note changes off');
    assert.equal(result.feedback, 'Not a user decision: the plugin refused this call because changing notes is turned off in the plugin settings.');
    assert.equal(vault.freshReads, 0);
    assert.equal(vault.textOf('VT/New.md'), undefined);
    assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => [e.source, e.text]), [['vault-tools', `Write called while note changes are off: ${tool}`]]);
  }
});

test('edit: warn and debug lines name the tool, path and reason or size, never note text', async () => {
  const { ctx, entries, clock } = setup();
  clock.now = 5;
  await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'Status: draft', new_text: 'Status: final\nOwner: me' });
  await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'TODO', new_text: 'DONE' });
  const planned = entries.find((e) => e.level === 'debug' && /^Planned/.test(e.text));
  assert.equal(planned.source, 'vault-tools');
  assert.match(planned.text, /^Planned vault_edit_note VT\/Plan\.md: 1 lines removed, 2 added, 0 ms$/);
  const warn = entries.find((e) => e.level === 'warn');
  assert.equal(warn.text, 'Write refused (old text found 2 times): vault_edit_note VT/Plan.md');
  const all = entries.map((e) => e.text).join('\n');
  for (const secret of ['Status', 'draft', 'final', 'Owner', 'TODO', 'DONE']) assert.ok(!all.includes(secret), secret);
});

// ── vault_create_note ──

test('create: a new note is planned with no before text', async () => {
  const { ctx, entries } = setup();
  const result = await P.planCreate(ctx, { path: 'VT/New.md', content: '- a\n- b\n' });
  assert.deepEqual(result, { ok: true, plan: { tool: 'vault_create_note', path: 'VT/New.md', before: null, after: '- a\n- b\n', placement: 'path' } });
  assert.ok(entries.some((e) => e.level === 'debug' && /^Planned vault_create_note VT\/New\.md: 0 lines removed, 2 added/.test(e.text)));
});

test('create: an existing note is refused with "use vault_edit_note"', async () => {
  const { ctx, logText } = setup();
  const result = await P.planCreate(ctx, { path: 'VT/Plan.md', content: 'x' });
  refused(result, /^Not a user decision: .*\[\[VT\/Plan\]\] exists\. Use vault_edit_note to change it\.$/);
  assert.equal(result.reason, 'note exists');
  assert.match(logText(), /Write refused \(note exists\): vault_create_note VT\/Plan\.md/);
});

test('create: a note or a parent folder in another case is refused, naming the existing path', async () => {
  const { ctx } = setup();
  const note = await P.planCreate(ctx, { path: 'vt/plan.md', content: 'x' });
  refused(note, /\[\[VT\/Plan\]\] exists with a different case\. Use vault_edit_note to change it\.$/);
  assert.ok(!note.feedback.includes('.md'), note.feedback);
  assert.equal(note.reason, 'note exists with other case');
  const folder = await P.planCreate(ctx, { path: 'vt/Other.md', content: 'x' });
  refused(folder, /`VT\/` exists with a different case; create the note under that folder\.$/);
  assert.ok(!folder.feedback.includes('.md'), folder.feedback);
  assert.equal(folder.reason, 'folder exists with other case');
});

test('create: a parent that is a note is refused', async () => {
  const { ctx } = setup();
  const result = await P.planCreate(ctx, { path: 'VT/Plan.md/Sub.md', content: 'x' });
  refused(result, /\[\[VT\/Plan\]\] is not a folder/);
});

test('create: content cap and type, a missing path, and the scope', async () => {
  const { ctx } = setup(undefined, { folders: ['Projects'] });
  refused(await P.planCreate(ctx, { path: 'Projects/A.md', content: 'c'.repeat(200_001) }), /200,000/);
  refused(await P.planCreate(ctx, { path: 'Projects/A.md' }), /content/);
  refused(await P.planCreate(ctx, { content: 'x' }), /vault path/);
  refused(await P.planCreate(ctx, { path: 'VT/A.md', content: 'x' }), /outside the folders/);
  // Not ending in `.md` and no location rule refuses it: a link, as in Obsidian (note-link-create, Decision 3).
  assert.equal((await P.planCreate(ctx, { path: 'Projects/A.txt', content: 'x' })).plan.path, 'Projects/A.txt.md');
  refused(await P.planCreate(ctx, { path: '.obsidian/A.md', content: 'x' }), /config folder/);
  assert.equal((await P.planCreate(ctx, { path: 'Projects/A.md', content: '' })).ok, true, 'an empty note is allowed');
});

test('every refusal reads correctly after "because" (no capital, one closing full stop)', async () => {
  const { ctx } = setup();
  const results = [
    await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'nope', new_text: 'x' }),
    await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'TODO', new_text: 'x' }),
    await P.planEdit(ctx, { path: 'VT/Gone.md', old_text: 'a', new_text: 'b' }),
    await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: 'a', new_text: 'a' }),
    await P.planEdit(ctx, { path: 'VT/Plan.md', old_text: '', new_text: 'a' }),
    await P.planCreate(ctx, { path: 'VT/Plan.md', content: 'x' }),
  ];
  for (const r of results) {
    const rest = r.feedback.slice(PREFIX.length);
    assert.ok(/^[a-z`[]/.test(rest), rest);
    assert.ok(!rest.endsWith('..'), rest);
  }
});

// ── diff line counts ──

test('lineCounts: the changed stretch in lines; a new note is all added', () => {
  assert.deepEqual(P.lineCounts('a\nb\nc\n', 'a\nB\nc\n'), { removed: 1, added: 1 });
  assert.deepEqual(P.lineCounts('a\nb\n', 'a\nb\nc\nd\n'), { removed: 0, added: 2 });
  assert.deepEqual(P.lineCounts(null, 'a\nb\nc\n'), { removed: 0, added: 3 });
  assert.deepEqual(P.lineCounts(null, ''), { removed: 0, added: 0 });
  assert.deepEqual(P.lineCounts('x\nx\n', 'x\n'), { removed: 1, added: 0 });
});

// ── PendingWrites ──

const plan = (id) => ({ toolCallId: id, tool: 'vault_edit_note', path: 'a.md', before: 'a', after: 'b', preparedAt: 0 });

test('pending: put, then take once; a second take finds nothing', () => {
  const pending = new PendingWrites();
  pending.put(plan('c1'));
  assert.equal(pending.size, 1);
  assert.deepEqual(pending.take('c1'), plan('c1'));
  assert.equal(pending.take('c1'), undefined);
  assert.equal(pending.size, 0);
});

test('pending: release removes; twice, unknown, or after take does nothing', () => {
  const pending = new PendingWrites();
  pending.put(plan('c1'));
  pending.put(plan('c2'));
  pending.release('c1');
  pending.release('c1');
  pending.release('nope');
  assert.equal(pending.take('c1'), undefined);
  assert.ok(pending.take('c2'));
  pending.release('c2');
  assert.equal(pending.size, 0);
});

test('pending: at most 20 plans; a 21st drops the oldest', () => {
  assert.equal(MAX_PENDING_WRITES, 20);
  const pending = new PendingWrites();
  for (let i = 1; i <= 21; i++) pending.put(plan(`c${i}`));
  assert.equal(pending.size, 20);
  assert.equal(pending.take('c1'), undefined);
  assert.ok(pending.take('c2'));
  assert.ok(pending.take('c21'));
});

// ── Edit by a link (note-link-tools 4.3) ──

test('edit by link: [[Plan]] plans against the resolved path; a heading in the link is ignored', async () => {
  const { ctx, vault } = setup();
  for (const path of ['[[Plan]]', 'Plan', '[[Plan|the plan]]', '[[Plan#Nope]]', '[[Plan#^blk]]']) {
    const result = await P.planEdit(ctx, { path, old_text: 'Status: draft', new_text: 'Status: final' });
    assert.equal(result.ok, true, path);
    assert.equal(result.plan.path, 'VT/Plan.md');
    assert.equal(result.plan.after, '# Plan\nStatus: final\nTODO one\nTODO two\n');
  }
  assert.equal(vault.readCount, 0);
});

test('edit by link: [[Folder/Note]] plans against that note, also when the name fits two notes', async () => {
  const vault = fakeVault({ notes: { 'A/Twin.md': 'a draft', 'B/Twin.md': 'b draft' } });
  const { ctx } = vaultToolContext({ vault });
  for (const [path, expected] of [['[[A/Twin]]', 'A/Twin.md'], ['[[B/Twin]]', 'B/Twin.md'], ['B/Twin', 'B/Twin.md'], ['[[B/Twin|the other]]', 'B/Twin.md']]) {
    const result = await P.planEdit(ctx, { path, old_text: 'draft', new_text: 'final' });
    assert.equal(result.ok, true, path);
    assert.equal(result.plan.path, expected, path);
    assert.equal(result.plan.link.fits, 1, `${path}: a folder-qualified link fits one note`);
  }
});

test('edit by link: a heading link finds a passage outside the section (the whole note is searched)', async () => {
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'Status: draft\n## Goals\ngoal\n' }, headings: { 'VT/Plan.md': [{ text: 'Goals', level: 2, line: 2 }] } });
  const t = vaultToolContext({ vault });
  const result = await P.planEdit(t.ctx, { path: '[[Plan#Goals]]', old_text: 'Status: draft', new_text: 'Status: final' });
  assert.equal(result.ok, true);
  assert.equal(result.plan.after, 'Status: final\n## Goals\ngoal\n');
});

test('edit by link: a link that fits two notes carries the link and the other note on the plan', async () => {
  const vault = fakeVault({ notes: { 'VT/Plan.md': 'a draft', 'Old/Plan.md': 'b' }, links: { Plan: 'VT/Plan.md' } });
  const { ctx } = vaultToolContext({ vault });
  const result = await P.planEdit(ctx, { path: '[[Plan]]', old_text: 'draft', new_text: 'final' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.plan.link, { written: '[[Plan]]', name: '[[Plan]]', subpath: null, others: ['Old/Plan.md'], fits: 2 });
});

test('edit by link: a link to nothing is refused as a missing note, naming the link and no path', async () => {
  const { ctx, entries } = setup();
  const result = await P.planEdit(ctx, { path: '[[Missing#Heading|text]]', old_text: 'a', new_text: 'b' });
  refused(result, /no note found for \[\[Missing#Heading\]\]\. Use vault_search_notes to find it, or vault_create_note for a new note/);
  assert.equal(result.reason, 'note missing');
  assert.ok(!entries.some((e) => /Heading|text/.test(e.text)), 'no heading or display text in a log line');
});

test('edit by link: outside "Allowed folders" is refused before any read, without the path, with the warn line', async () => {
  const { ctx, vault, entries } = setup({ 'Journal/Diary.md': 'private', 'Projects/Plan.md': 'x' }, { folders: ['Projects'] });
  const result = await P.planEdit(ctx, { path: '[[Diary]]', old_text: 'private', new_text: 'public' });
  refused(result, /\[\[Diary\]\] names a note outside the folders the user allows: `Projects`/);
  assert.ok(!result.feedback.includes('Journal/Diary.md'));
  assert.equal(result.reason, 'refused: allowed');
  assert.equal(vault.freshReads, 0);
  assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => e.text), ['Path refused (allowed): vault_edit_note [[Diary]] → Journal/Diary.md']);
});

test('edit by link: an empty link name is refused as invalid arguments', async () => {
  const { ctx } = setup();
  const result = await P.planEdit(ctx, { path: '[[#Goals]]', old_text: 'a', new_text: 'b' });
  refused(result, /the arguments are invalid: a link needs a note name/);
  assert.equal(result.reason, 'invalid arguments');
});

// ── vault_create_note given a link (note-link-create 1.1; design.md Decisions 3, 4, 8) ──

function createSetup({ newFolder = '', folders = [], notes, files } = {}) {
  const base = notes ?? { 'VT/Plan.md': '# Plan', 'Journal/Diary.md': 'x' };
  return vaultToolContext({ vault: fakeVault({ notes: base, newNoteFolder: newFolder, ...(files ? { files } : {}) }), folders });
}

test('create by link: a link without a folder is planned in the new-note folder; the debug line names the placement', async () => {
  const root = createSetup();
  const atRoot = await P.planCreate(root.ctx, { path: '[[Ideas]]', content: 'x' });
  assert.deepEqual(atRoot, { ok: true, plan: { tool: 'vault_create_note', path: 'Ideas.md', before: null, after: 'x', placement: 'new-note location' } });
  const inbox = createSetup({ newFolder: 'Inbox' });
  const result = await P.planCreate(inbox.ctx, { path: '[[Ideas]]', content: 'x' });
  assert.equal(result.plan.path, 'Inbox/Ideas.md');
  assert.ok(inbox.entries.some((e) => e.level === 'debug' && e.source === 'vault-tools' && e.text === 'Placed new note: vault_create_note [[Ideas]] → Inbox/Ideas.md (new-note location)'), inbox.logText());
});

test('create by link: a link with a folder is planned at that path, missing folders included; a path says "path"', async () => {
  const { ctx } = createSetup({ newFolder: 'Inbox' });
  const link = await P.planCreate(ctx, { path: '[[Some Folder/Scratch]]', content: 'x' });
  assert.equal(link.plan.path, 'Some Folder/Scratch.md');
  assert.equal(link.plan.placement, 'link folder');
  const path = await P.planCreate(ctx, { path: 'VT/New.md', content: 'x' });
  assert.equal(path.plan.placement, 'path');
});

test('create by link: outside "Allowed folders" is refused with the hint for the folder and for the root', async () => {
  const inbox = createSetup({ newFolder: 'Inbox', folders: ['Projects'] });
  const a = await P.planCreate(inbox.ctx, { path: '[[Ideas]]', content: 'x' });
  refused(a, /^Not a user decision: .*\[\[Ideas\]\] is outside the folders the user allows: `Projects`\. New notes without a folder go to `Inbox\/`; give a link with a folder inside them, e\.g\. \[\[Projects\/Ideas\]\]\.$/);
  assert.ok(!a.feedback.includes('.md'), a.feedback);
  assert.match(inbox.logText(), /Path refused \(allowed\): vault_create_note \[\[Ideas\]\] → Inbox\/Ideas\.md/);
  const root = createSetup({ folders: ['Projects'] });
  refused(await P.planCreate(root.ctx, { path: '[[Ideas]]', content: 'x' }), /New notes without a folder go to the vault root; give a link with a folder inside them, e\.g\. \[\[Projects\/Ideas\]\]\.$/);
  const folder = createSetup({ newFolder: 'Inbox', folders: ['Projects'] });
  const withFolder = await P.planCreate(folder.ctx, { path: '[[Other/Ideas]]', content: 'x' });
  refused(withFolder, /outside the folders the user allows/);
  assert.ok(!/New notes without a folder/.test(withFolder.feedback), 'no hint for a link with a folder');
});

test('create by link: inside "Allowed folders" is planned', async () => {
  const { ctx } = createSetup({ newFolder: 'Projects', folders: ['Projects'] });
  assert.equal((await P.planCreate(ctx, { path: '[[Ideas]]', content: 'x' })).plan.path, 'Projects/Ideas.md');
});

test('create by link: a link that names a note is refused with the warn line; in scope, out of scope', async () => {
  const { ctx, logText } = createSetup({ notes: { 'Projects/Ideas.md': 'x', 'Journal/Diary.md': 'x' }, folders: ['Projects'] });
  const inside = await P.planCreate(ctx, { path: '[[Ideas]]', content: 'x' });
  refused(inside, /\[\[Ideas\]\] already names \[\[Projects\/Ideas\]\]\. Use vault_edit_note to change it, or give a link with another folder for a new note\.$/);
  assert.equal(inside.reason, 'link names a note');
  assert.match(logText(), /Write refused \(link names a note\): vault_create_note \[\[Ideas\]\] → Projects\/Ideas\.md/);
  const outside = await P.planCreate(ctx, { path: '[[Diary]]', content: 'x' });
  refused(outside, /\[\[Diary\]\] already names a note outside the folders the user allows: `Projects`\.$/);
  assert.ok(!outside.feedback.includes('Journal'), outside.feedback);
});

test('create by link: a link that names a file that is not a note is refused by the Markdown rule', async () => {
  const { ctx } = createSetup({ files: ['Attachments/photo.png'] });
  refused(await P.planCreate(ctx, { path: '[[photo.png]]', content: 'x' }), /Markdown notes \(`\.md`\) only/);
});

test('create by link: a heading or block part is refused with the warn line, no note text or heading in any line', async () => {
  const { ctx, entries, logText } = createSetup();
  const result = await P.planCreate(ctx, { path: '[[Ideas#Secret goals]]', content: 'secret text' });
  refused(result, /a new note's link takes no heading or block; give \[\[Ideas\]\] and write the heading into the content\.$/);
  assert.equal(result.reason, 'link with heading');
  assert.match(logText(), /Write refused \(link with heading\): vault_create_note \[\[Ideas#…\]\]/);
  const display = await P.planCreate(ctx, { path: '[[Ideas|Display name]]', content: 'secret text' });
  assert.equal(display.ok, true);
  const all = entries.map((e) => e.text).join('\n');
  for (const secret of ['Secret goals', 'secret text', 'Display name']) assert.ok(!all.includes(secret), secret);
});

test('create by link: no path, then the example link is accepted', async () => {
  const { ctx } = createSetup();
  const none = await P.planCreate(ctx, { content: 'x' });
  refused(none, /no vault path was given; give one such as \[\[Folder\/Note\]\]/);
  assert.equal((await P.planCreate(ctx, { path: '[[Folder/Note]]', content: 'x' })).ok, true);
});

test('create by link: a link that already exists as a path is still refused as existing; case of a folder is refused', async () => {
  const { ctx } = createSetup({ notes: { 'VT/Plan.md': '# Plan' } });
  refused(await P.planCreate(ctx, { path: '[[vt/Other]]', content: 'x' }), /`VT\/` exists with a different case/);
});

test('create by link: a throwing newNoteFolder fails with the Decision 8 text, an error line and no plan', async () => {
  const { ctx, vault, entries } = createSetup();
  vault.failNewNoteFolder = new Error('no folder');
  const result = await P.planCreate(ctx, { path: '[[Ideas]]', content: 'x' });
  assert.equal(result.ok, false);
  assert.equal(result.feedback, 'Finding the folder for new notes failed inside the plugin. Tell the user; do not retry.');
  const error = entries.find((e) => e.level === 'error');
  assert.equal(error.source, 'vault-tools');
  assert.match(error.text, /^Finding the folder for new notes failed/);
  assert.equal((await P.planCreate(ctx, { path: 'VT/New.md', content: 'x' })).ok, true, 'a path never asks for the folder');
});

test('edit refusals no longer say "with a path"', async () => {
  const { ctx } = setup();
  const missing = await P.planEdit(ctx, { path: 'VT/Gone.md', old_text: 'a', new_text: 'b' });
  assert.match(missing.feedback, /Use vault_create_note for a new note, or vault_search_notes to find it\.$/);
  const link = await P.planEdit(ctx, { path: '[[Missing]]', old_text: 'a', new_text: 'b' });
  assert.match(link.feedback, /or vault_create_note for a new note$|or vault_create_note for a new note\.$/);
});
