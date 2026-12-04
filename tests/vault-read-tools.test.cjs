// vault_read_note and vault_list_folder (src/core/vault-tools/read-tools.ts;
// design.md of vault-read-tools, Decisions 4–6 and 9) against the fake vault.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { vaultToolContext } = require('./helpers/vault-tool-context.cjs');

const { readNoteTool, listFolderTool, READ_MAX_CHARS, LIST_MAX_ENTRIES } = loadSource('core/vault-tools/read-tools.ts');

const REFUSAL = 'Not a user decision: the plugin refused this call because';
const lines = (n, f = (i) => `line ${i}`) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n');

function setup(options = {}) {
  const vault = options.vault ?? fakeVault({
    notes: {
      'Projects/Plan.md': '---\ntags: x\n---\n# Plan\nsecret plan text\n',
      'Projects/Long.md': lines(300),
      'Top.md': 'top',
      '.obsidian/notes.md': 'config',
      '.trash/old.md': 'old',
      'Empty.md': '',
    },
    files: ['Projects/photo.png', '.obsidian/app.json'],
  });
  const t = vaultToolContext({ vault, ...options });
  return { ...t, read: readNoteTool(t.ctx), list: listFolderTool(t.ctx) };
}

// ── vault_read_note ──────────────────────────────────────────────────────────

test('read: a whole note, frontmatter included, with a header of lines', async () => {
  const { read } = setup();
  const result = await read.handler({ path: 'Projects/Plan.md' }, { toolCallId: 'c' });
  assert.deepEqual(result, { ok: true, text: 'Projects/Plan.md · lines 1–5 of 5\n---\ntags: x\n---\n# Plan\nsecret plan text' });
});

test('read: a line range of a 300-line note gives those 11 lines and the total', async () => {
  const { read } = setup();
  const result = await read.handler({ path: 'Projects/Long.md', start_line: 10, end_line: 20 }, { toolCallId: 'c' });
  const [header, ...body] = result.text.split('\n');
  assert.equal(header, 'Projects/Long.md · lines 10–20 of 300');
  assert.equal(body.length, 11);
  assert.equal(body[0], 'line 10');
  assert.equal(body[10], 'line 20');
  const tail = await read.handler({ path: 'Projects/Long.md', start_line: 299, end_line: 900 }, { toolCallId: 'c' });
  assert.equal(tail.text.split('\n')[0], 'Projects/Long.md · lines 299–300 of 300');
});

test('read: past 40,000 characters the read is cut at a line end, with "read on with start_line"', async () => {
  const line = 'x'.repeat(99); // 100 characters with its line break
  const vault = fakeVault({ notes: { 'Big.md': lines(1000, () => line) } });
  const { read } = setup({ vault });
  const result = await read.handler({ path: 'Big.md' }, { toolCallId: 'c' });
  const [header, ...body] = result.text.split('\n');
  assert.equal(READ_MAX_CHARS, 40_000);
  assert.equal(body.length, 400);
  assert.ok(body.join('\n').length <= READ_MAX_CHARS);
  assert.equal(header, 'Big.md · lines 1–400 of 1000 · cut: read on with start_line 401');
  const next = await read.handler({ path: 'Big.md', start_line: 401 }, { toolCallId: 'c' });
  assert.match(next.text.split('\n')[0], /^Big\.md · lines 401–800 of 1000 · cut: read on with start_line 801$/);
});

test('read: one line longer than the cap is cut inside the line, and the header says so', async () => {
  const vault = fakeVault({ notes: { 'One.md': `${'y'.repeat(50_000)}\nsecond` } });
  const { read } = setup({ vault });
  const result = await read.handler({ path: 'One.md' }, { toolCallId: 'c' });
  const [header, body] = result.text.split('\n');
  assert.equal(body.length, READ_MAX_CHARS);
  assert.equal(header, 'One.md · lines 1–1 of 2 · line 1 is longer than 40000 characters and was cut · cut: read on with start_line 2');
});

test('read: an empty note', async () => {
  const { read } = setup();
  assert.deepEqual(await read.handler({ path: 'Empty.md' }, { toolCallId: 'c' }), { ok: true, text: 'Empty.md · empty note (0 lines)' });
});

test('read: not found, a folder, and end_line before start_line are plain failures', async () => {
  const vault = fakeVault({ notes: { 'Projects/Plan.md': 'x' }, folders: ['Folder.md'] });
  const { read } = setup({ vault });
  const missing = await read.handler({ path: 'Projects/Missing.md' }, { toolCallId: 'c' });
  assert.equal(missing.ok, false);
  assert.match(missing.forModel, /^Note not found: Projects\/Missing\.md/);
  assert.equal(missing.reason, 'not found');
  const folder = await read.handler({ path: 'Folder.md' }, { toolCallId: 'c' });
  assert.equal(folder.reason, 'is a folder');
  assert.match(folder.forModel, /is a folder; use vault_list_folder/);
  const range = await read.handler({ path: 'Projects/Plan.md', start_line: 5, end_line: 2 }, { toolCallId: 'c' });
  assert.equal(range.reason, 'invalid arguments');
  for (const bad of [{ start_line: 0 }, { start_line: 1.5 }, { end_line: '3' }, { start_line: 9 }]) {
    const result = await read.handler({ path: 'Projects/Plan.md', ...bad }, { toolCallId: 'c' });
    assert.equal(result.reason, 'invalid arguments', JSON.stringify(bad));
  }
  for (const result of [missing, folder, range]) assert.ok(!result.forModel.startsWith('Not a user decision'), result.forModel);
});

test('refusals start with "Not a user decision: the plugin refused this call because"; each scope rule', async () => {
  const cases = [
    [{ path: 42 }, [], 'refused: type'],
    [{ path: '/etc/hosts' }, [], 'refused: absolute'],
    [{ path: '../secrets.md' }, [], 'refused: parent'],
    [{ path: '.obsidian/app.json' }, [], 'refused: config'],
    [{ path: '.trash/old.md' }, [], 'refused: trash'],
    [{ path: 'Projects/photo.png' }, [], 'refused: markdown'],
    [{ path: 'Top.md' }, ['Projects'], 'refused: allowed'],
    [{ path: 'Top.md' }, ['../outside'], 'refused: allowed'],
  ];
  for (const [args, folders, reason] of cases) {
    const { read, vault } = setup({ folders });
    const result = await read.handler(args, { toolCallId: 'c' });
    assert.equal(result.ok, false, JSON.stringify(args));
    assert.equal(result.reason, reason);
    assert.ok(result.forModel.startsWith(REFUSAL), result.forModel);
    assert.equal(vault.readCount, 0, 'a refused call reads nothing');
  }
  const config = await setup().read.handler({ path: '.obsidian/app.json' }, { toolCallId: 'c' });
  assert.equal(config.forModel, `${REFUSAL} the config folder \`.obsidian\` is not available to vault tools.`);

});

test('read: outside the allowed folders is refused by the scope, with its warn line and nothing read', async () => {
  const { read, vault, entries } = setup({ folders: ['Projects'] });
  const result = await read.handler({ path: 'Top.md' }, { toolCallId: 'c' });
  assert.equal(result.reason, 'refused: allowed');
  assert.ok(result.forModel.startsWith(REFUSAL), result.forModel);
  assert.equal(vault.readCount, 0);
  assert.deepEqual(entries.filter((e) => e.level === 'warn').map((e) => e.text), ['Path refused (allowed): vault_read_note Top.md']);
});

test('read and list succeed with note changes off and log no toggle line (vault-write-toggle)', async () => {
  const { read, list, entries } = setup({ enabled: false });
  assert.equal((await read.handler({ path: 'Top.md' }, { toolCallId: 'c' })).ok, true);
  assert.equal((await list.handler({ path: 'Projects' }, { toolCallId: 'c' })).ok, true);
  assert.deepEqual(entries.filter((e) => e.level === 'warn'), []);
  assert.ok(!entries.some((e) => /note changes|vault tools are off/.test(e.text)));
});

test('read: a read that throws fails with "failed inside the plugin", logs an error, and never throws', async () => {
  const { read, vault, entries } = setup();
  vault.failRead = new Error('disk gone');
  const result = await read.handler({ path: 'Top.md' }, { toolCallId: 'c' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'failed inside the plugin');
  assert.match(result.forModel, /failed inside the plugin/);
  const errors = entries.filter((e) => e.level === 'error');
  assert.equal(errors.length, 1);
  assert.match(errors[0].text, /Reading Top\.md failed/);
  assert.match(errors[0].text, /disk gone/);
});

test('read: Windows-style paths are normalized', async () => {
  const { read } = setup();
  const result = await read.handler({ path: 'Projects\\Plan.md' }, { toolCallId: 'c' });
  assert.equal(result.ok, true);
  assert.match(result.text, /^Projects\/Plan\.md · /);
});

// ── vault_list_folder ────────────────────────────────────────────────────────

test('list: the root, folders first, without the config folder, .trash and non-Markdown files', async () => {
  const vault = fakeVault({
    notes: { 'b.md': '', 'A.md': '', 'Zeta/x.md': '', 'alpha/y.md': '', '.obsidian/n.md': '', '.trash/t.md': '' },
    files: ['image.png', 'alpha/pic.jpg'],
  });
  const { list } = setup({ vault });
  for (const args of [{}, { path: '' }, undefined]) {
    const result = await list.handler(args, { toolCallId: 'c' });
    assert.deepEqual(result, { ok: true, text: '/\nalpha/\nZeta/\nA.md\nb.md' });
  }
  const sub = await list.handler({ path: 'alpha' }, { toolCallId: 'c' });
  assert.equal(sub.text, 'alpha/\nalpha/y.md');
});

test('list: the 500-entry cap names how many were left out', async () => {
  const notes = {};
  for (let i = 0; i < 520; i++) notes[`Many/n${String(i).padStart(3, '0')}.md`] = '';
  const { list } = setup({ vault: fakeVault({ notes }) });
  const result = await list.handler({ path: 'Many' }, { toolCallId: 'c' });
  const out = result.text.split('\n');
  assert.equal(LIST_MAX_ENTRIES, 500);
  assert.equal(out.length, 1 + 500 + 1);
  assert.equal(out.at(-1), '… and 20 more');
});

test('list: with Projects/Work allowed, the root shows only Projects/, Projects only Work/, no notes beside them', async () => {
  const vault = fakeVault({ notes: { 'Top.md': '', 'Journal/j.md': '', 'Projects/Plan.md': '', 'Projects/Work/w.md': '', 'Projects/Other/o.md': '' } });
  const { list } = setup({ vault, folders: ['Projects/Work'] });
  assert.equal((await list.handler({}, { toolCallId: 'c' })).text, '/\nProjects/');
  assert.equal((await list.handler({ path: 'Projects' }, { toolCallId: 'c' })).text, 'Projects/\nProjects/Work/');
  assert.equal((await list.handler({ path: 'Projects/Work' }, { toolCallId: 'c' })).text, 'Projects/Work/\nProjects/Work/w.md');
  assert.equal((await list.handler({ path: 'Journal' }, { toolCallId: 'c' })).reason, 'refused: allowed');
});

test('list: a missing folder and a note are plain failures', async () => {
  const { list } = setup();
  const missing = await list.handler({ path: 'Nope' }, { toolCallId: 'c' });
  assert.equal(missing.reason, 'not found');
  assert.ok(!missing.forModel.startsWith('Not a user decision'));
  assert.equal((await list.handler({ path: 'Top.md' }, { toolCallId: 'c' })).reason, 'is a note');
});

// ── Log lines ────────────────────────────────────────────────────────────────

test('log: reads and lists at debug with path, counts and duration, refusals at warn with rule, tool and path; never note text', async () => {
  const { read, list, entries, clock, logText } = setup();
  const pending = read.handler({ path: 'Projects/Plan.md' }, { toolCallId: 'c' });
  clock.now += 7;
  await pending;
  await list.handler({ path: 'Projects' }, { toolCallId: 'c' });
  await read.handler({ path: '.obsidian/app.json' }, { toolCallId: 'c' });
  await read.handler({ path: 'Projects/Missing.md' }, { toolCallId: 'c' });
  const debug = entries.filter((e) => e.level === 'debug').map((e) => e.text);
  assert.match(debug[0], /^vault_read_note Projects\/Plan\.md: lines 1–5 of 5, \d+ characters, \d+ ms$/);
  assert.match(debug[1], /^vault_list_folder Projects: 0 folders, 2 notes, \d+ ms$/);
  assert.equal(debug[2], 'vault_read_note: not found');
  const warn = entries.filter((e) => e.level === 'warn').map((e) => e.text);
  assert.deepEqual(warn, ['Path refused (config): vault_read_note .obsidian/app.json']);
  assert.ok(entries.every((e) => e.source === 'vault-tools'));
  assert.ok(!/secret plan text|# Plan|tags: x/.test(logText()), 'no note text');
});

// tool-block-outcomes, Decision 7: a refusal is marked, so its block shows as refused, not failed.
test('every result built with refusal() carries refused: true and a reason starting "refused: "; plain failures do not', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const results = loadSource('core/vault-tools/results.ts');
  const refusals = [
    ...['config', 'trash', 'outside', 'allowed', 'invalid'].map((rule) => results.scopeRefused(rule, 'x')),
    results.NOTE_CHANGES_OFF,
    results.NO_APPROVED_CHANGE,
    results.noteChanged('VT/Plan.md'),
    results.refused('anything', 'y'),
  ];
  for (const r of refusals) {
    assert.ok(r.forModel.startsWith(REFUSAL), r.reason);
    assert.equal(r.refused, true, r.reason);
    assert.match(r.reason, /^refused: /);
  }
  assert.deepEqual([results.NOTE_CHANGES_OFF.reason, results.NO_APPROVED_CHANGE.reason, results.noteChanged('a').reason],
    ['refused: note changes off', 'refused: no approved change', 'refused: note changed']);
  assert.equal(results.NOTE_CHANGES_OFF.forModel, 'Not a user decision: the plugin refused this call because changing notes is turned off in the plugin settings.');
  assert.equal('TURNED_OFF' in results, false);
  const plain = [results.noteNotFound('a'), results.folderNotFound('a'), results.isAFolder('a'), results.isANote('a'),
    results.invalidArguments('x'), results.readFailed('a'), results.writeFailed('a')];
  for (const r of plain) {
    assert.equal('refused' in r, false, r.reason);
    assert.ok(!r.forModel.startsWith(REFUSAL), r.reason);
  }
  // Every refusal() in results.ts goes through refused(): its one use is there.
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'vault-tools', 'results.ts'), 'utf8');
  assert.equal(source.match(/forModel: refusal\(/g).length, 1);
  assert.equal(source.match(/refusal\(/g).length, 2, 'the definition and its one use in refused()');
});
