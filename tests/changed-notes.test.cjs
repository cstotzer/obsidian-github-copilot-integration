// The Changed notes block and its review host (turn-review, design.md Decision 8, task 4.1), on the fake DOM
// and the real review set over the fake vault.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement } = require('./helpers/fake-dom.cjs');
const { fakeVault } = require('./helpers/fake-vault.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

globalThis.createEl = require('./helpers/fake-dom.cjs').createEl;

const { ChangedNotesView } = loadSource('ui/chat/changed-notes.ts');
const { reviewHostFor } = loadSource('ui/chat/review-host.ts');
const { ReviewSet } = loadSource('core/vault-tools/review.ts');

const L = (...lines) => lines.join('\n');
const DRAFT = L('# Plan', 'Status: draft', 'Goal', '');
const FINAL = L('# Plan', 'Status: final', 'Goal', '');
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve)); };
const text = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.note)).join('');

function setup({ notes = { 'VT/Plan.md': FINAL, 'VT/Other.md': FINAL }, confirm = true, save = async () => {} } = {}) {
  const vault = fakeVault({ notes });
  const { logger } = recordingLogger();
  const reviews = new ReviewSet({ port: vault, log: logger.forSource('vault-tools'), onDeclined: () => {} });
  const notices = [];
  const confirms = [];
  const opened = [];
  const saves = [];
  const host = reviewHostFor(reviews, {
    save: async (path) => { saves.push(path); await save(path); },
    notify: (parts) => notices.push(text(parts)),
    confirm: async (options) => { confirms.push(options); return confirm; },
    openAt: (path, line, newTab) => opened.push([path, line, newTab]),
    exists: (path) => vault.stat(path) !== null,
    label: (path) => path.split('/').pop().replace(/\.md$/, ''),
  });
  const errors = [];
  const icons = [];
  const ctx = {
    setIcon: (el, icon) => { el.icon = icon; icons.push(icon); },
    destructive: (el) => el.addClass('mod-destructive'),
    isModEvent: (event) => !!event?.metaKey,
    notes: fakeNotes(Object.keys(notes)),
    onError: (error) => errors.push(error),
  };
  const conversation = { id: 'c1' };
  const view = new ChangedNotesView(new FakeElement('div'), ctx, host, () => conversation.id);
  reviews.subscribe((id) => { if (id === conversation.id) view.render(); });
  let n = 0;
  const write = (path, { before = DRAFT, after = FINAL, id = 'c1' } = {}) => {
    const call = `call${++n}`;
    reviews.bind(call, id, 't1');
    reviews.add({ id: call, tool: before === null ? 'vault_create_note' : 'vault_edit_note', path, before, after, at: n });
  };
  const rows = () => view.el.findAll('copilot-changed-notes-row');
  return { vault, reviews, view, host, saves, notices, confirms, opened, errors, icons, write, rows, conversation, ctx };
}

test('hidden and empty without a review; a row per note with its label as a link', () => {
  const t = setup();
  assert.ok(t.view.el.classes.has('is-hidden'));
  t.write('VT/Plan.md');
  t.write('VT/Other.md');
  assert.ok(!t.view.el.classes.has('is-hidden'));
  assert.equal(t.view.el.find('copilot-changed-notes-title').textContent, 'Changed notes');
  assert.equal(t.view.el.find('copilot-changed-notes-count').textContent, '2');
  assert.deepEqual(t.rows().map((r) => r.find('copilot-changed-notes-label').textContent), ['Plan', 'Other']);
  assert.equal(t.rows()[0].find('copilot-changed-notes-label').children[0].getAttribute('data-note-path'), 'VT/Plan.md');
});

test('each row button has its aria-label and its icon, and Decline and Decline all use the destructive style', () => {
  const t = setup();
  t.write('VT/Plan.md');
  const [accept, decline] = t.rows()[0].findAll('clickable-icon');
  assert.equal(accept.getAttribute('aria-label'), "Accept the agent's changes in Plan");
  assert.equal(decline.getAttribute('aria-label'), "Decline the agent's changes in Plan");
  assert.deepEqual([accept.icon, decline.icon], ['check', 'x']);
  assert.ok(!accept.classes.has('mod-destructive'));
  assert.ok(decline.classes.has('mod-destructive'));
  const buttons = t.view.el.find('copilot-changed-notes-footer').children;
  assert.deepEqual(buttons.map((b) => b.textContent), ['Accept all', 'Decline all']);
  assert.ok(!buttons[0].classes.has('mod-destructive'));
  assert.ok(buttons[1].classes.has('mod-destructive'));
});

test('Accept closes the review and leaves the note', () => {
  const t = setup();
  t.write('VT/Plan.md');
  t.rows()[0].findAll('clickable-icon')[0].click();
  assert.equal(t.rows().length, 0);
  assert.ok(t.view.el.classes.has('is-hidden'));
  assert.equal(t.vault.textOf('VT/Plan.md'), FINAL);
});

test('Decline reverts the note without a dialog and shows one notice; the row goes', async () => {
  const t = setup();
  t.write('VT/Plan.md');
  t.rows()[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.equal(t.confirms.length, 0);
  assert.equal(t.vault.textOf('VT/Plan.md'), DRAFT);
  assert.deepEqual(t.notices, ["Declined the agent's changes in VT/Plan.md."]);
  assert.equal(t.rows().length, 0);
});

test('a refused decline keeps its row and says why', async () => {
  const t = setup({ notes: { 'VT/New.md': 'hi' } });
  t.write('VT/New.md', { before: null, after: 'hi' });
  t.vault.setText('VT/New.md', 'hi typed');
  t.rows()[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.equal(t.rows().length, 1);
  assert.deepEqual(t.notices, ['VT/New.md was created by the agent and you edited it; not moved to the trash.']);
});

test('Decline all asks first; Cancel changes nothing; OK declines every note with one summary notice', async () => {
  const cancelled = setup({ confirm: false });
  cancelled.write('VT/Plan.md');
  cancelled.write('VT/Other.md');
  cancelled.view.el.find('copilot-changed-notes-footer').children[1].click();
  await settle();
  assert.equal(cancelled.confirms.length, 1);
  assert.deepEqual(cancelled.confirms[0], {
    title: 'Decline all agent changes?',
    message: "Reverts the agent's changes in 2 notes. Your own edits stay. Notes the agent created go to the trash.",
    confirmText: 'Decline all',
  });
  assert.equal(cancelled.rows().length, 2);
  assert.equal(cancelled.vault.textOf('VT/Plan.md'), FINAL);
  assert.deepEqual(cancelled.notices, []);

  const ok = setup();
  ok.write('VT/Plan.md');
  ok.write('VT/Other.md');
  ok.view.el.find('copilot-changed-notes-footer').children[1].click();
  await settle();
  assert.equal(ok.rows().length, 0);
  assert.equal(ok.vault.textOf('VT/Other.md'), DRAFT);
  assert.deepEqual(ok.notices, ["Declined the agent's changes in 2 notes."]);
});

test('Accept all closes every review without a dialog or a notice', () => {
  const t = setup();
  t.write('VT/Plan.md');
  t.write('VT/Other.md');
  t.view.el.find('copilot-changed-notes-footer').children[0].click();
  assert.equal(t.rows().length, 0);
  assert.equal(t.confirms.length, 0);
  assert.deepEqual(t.notices, []);
});

test('two views of one conversation both update on a review event', async () => {
  const t = setup();
  const second = new ChangedNotesView(new FakeElement('div'), t.ctx, t.host, () => 'c1');
  t.reviews.subscribe((id) => { if (id === 'c1') second.render(); });
  t.write('VT/Plan.md');
  assert.equal(second.el.findAll('copilot-changed-notes-row').length, 1);
  t.rows()[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.equal(second.el.findAll('copilot-changed-notes-row').length, 0);
  assert.equal(t.rows().length, 0);
});

test('another conversation\'s reviews do not show', () => {
  const t = setup();
  t.write('VT/Plan.md', { id: 'other-conv' });
  assert.equal(t.rows().length, 0);
});

test('a click on a row opens the note at its first change; a created note at the top; a modifier asks for a new tab', async () => {
  const t = setup({ notes: { 'VT/Plan.md': L('new', ...FINAL.split('\n')), 'VT/New.md': 'hi' } });
  t.write('VT/Plan.md');
  t.write('VT/New.md', { before: null, after: 'hi' });
  const [plan, created] = t.rows().map((r) => r.find('copilot-changed-notes-label').children[0]);
  plan.dispatch('click', { preventDefault() {} });
  await settle();
  created.dispatch('click', { preventDefault() {}, metaKey: true });
  await settle();
  assert.deepEqual(t.opened, [['VT/Plan.md', 2, false], ['VT/New.md', null, true]]);
});

test('a click on a note that is gone says so and opens nothing', async () => {
  const t = setup();
  t.write('VT/Plan.md');
  const link = t.rows()[0].find('copilot-changed-notes-label').children[0];
  t.vault.remove('VT/Plan.md');
  link.dispatch('click', { preventDefault() {} });
  await settle();
  assert.deepEqual(t.opened, []);
  assert.deepEqual(t.notices, ['Note not found: Plan']);
});

test('leaving accepts the reviews with one notice, only when there were some', () => {
  const t = setup();
  t.host.leave('c1', 'switch');
  assert.deepEqual(t.notices, []);
  t.write('VT/Plan.md');
  t.write('VT/Other.md');
  t.host.leave('c1', 'switch');
  assert.deepEqual(t.notices, ["Accepted the agent's changes in 2 notes."]);
  t.write('VT/Plan.md');
  t.host.leave('c1', 'delete');
  assert.deepEqual(t.notices.slice(1), ["Accepted the agent's changes in VT/Plan.md."]);
});

test('an action that throws goes to onError and not to the page', async () => {
  const t = setup();
  t.write('VT/Plan.md');
  t.vault.failWrite = new Error('x');
  t.reviews.decline = () => Promise.reject(new Error('boom'));
  const host = reviewHostFor(t.reviews, { save: async () => {}, notify() {}, confirm: async () => true, openAt() {}, exists: () => true, label: (p) => p });
  const view = new ChangedNotesView(new FakeElement('div'), t.ctx, host, () => 'c1');
  view.el.findAll('copilot-changed-notes-row')[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.equal(t.errors.length, 1);
});

// ── change-highlights 4.2: a decline saves the note's editors first ──

test('Decline saves the note first; a failing save shows the notice, declines nothing and keeps the row', async () => {
  const order = [];
  const t = setup({ save: async (path) => { order.push(['save', path, t.vault.textOf(path) === FINAL]); } });
  t.write('VT/Plan.md');
  t.rows()[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.deepEqual(order, [['save', 'VT/Plan.md', true]], 'saved while the note still held the agent\'s text');
  assert.equal(t.vault.textOf('VT/Plan.md'), DRAFT);

  const failing = setup({ save: async () => { throw new Error('disk full'); } });
  failing.write('VT/Plan.md');
  failing.rows()[0].findAll('clickable-icon')[1].click();
  await settle();
  assert.equal(failing.vault.textOf('VT/Plan.md'), FINAL);
  assert.equal(failing.rows().length, 1);
  assert.deepEqual(failing.notices, ['Could not save VT/Plan.md before declining. Nothing was declined.']);
});

test('Decline all saves each note just before its own decline; a note that cannot be saved is skipped', async () => {
  const events = [];
  const t = setup({ save: async (path) => { events.push(`save ${path}`); if (path === 'VT/Other.md') throw new Error('no'); } });
  const original = t.vault.transform.bind(t.vault);
  t.vault.transform = (path, fn) => { events.push(`transform ${path}`); return original(path, fn); };
  t.write('VT/Plan.md');
  t.write('VT/Other.md');
  t.view.el.find('copilot-changed-notes-footer').children[1].click();
  await settle();
  assert.deepEqual(events, ['save VT/Plan.md', 'transform VT/Plan.md', 'save VT/Other.md']);
  assert.equal(t.vault.textOf('VT/Plan.md'), DRAFT);
  assert.equal(t.vault.textOf('VT/Other.md'), FINAL);
  assert.equal(t.rows().length, 1);
  assert.deepEqual(t.notices, ['Could not save VT/Other.md before declining. Nothing was declined.', "Declined the agent's changes in 1 note. 1 note was not declined; see Changed notes."]);
});
