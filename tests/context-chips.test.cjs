// The chip row above the chat input (vault-context, design.md Decisions 7, 8):
// texts, classes and labels per state, and the callbacks, on the fake DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { createDiv, setIcon } = require('./helpers/fake-dom.cjs');

const { ContextChipRow, chipText, LEFT_OUT_TOOLTIP } = loadSource('ui/chat/context-chips.ts');

const item = (over = {}) => ({ kind: 'note', origin: 'active', name: 'Plan', path: 'Plan.md', text: 'x', chars: 1, delivery: 'inline', readable: true, ...over });

function rowWith(state) {
  const calls = [];
  const el = createDiv();
  const row = new ContextChipRow(el, { setIcon }, {
    removeActive: () => calls.push('removeActive'),
    restoreActive: () => calls.push('restoreActive'),
    removePinned: () => calls.push('removePinned'),
  });
  if (state) row.render(state);
  return { row, el, calls };
}
const chips = (el) => el.findAll('copilot-context-chip');
const labels = (el) => el.findAll('copilot-context-label').map((l) => l.textContent);

test('chips: an empty row is hidden and has no chip', () => {
  const { el } = rowWith({ items: [], removedActive: null });
  assert.equal(chips(el).length, 0);
  assert.ok(el.classes.has('is-hidden'));
  assert.ok(el.classes.has('copilot-context-row'));
});

test('chips: the active note shows its name, with a close button labelled "Remove from context"', () => {
  const { el, calls } = rowWith({ items: [item()], removedActive: null });
  assert.deepEqual(labels(el), ['Plan']);
  assert.ok(!el.classes.has('is-hidden'));
  const close = el.find('copilot-context-remove');
  assert.equal(close.getAttribute('aria-label'), 'Remove from context');
  assert.equal(close.icon, 'x');
  close.click();
  assert.deepEqual(calls, ['removeActive']);
});

test('chips: a selection in the active note says how many lines are selected', () => {
  const sel = item({ kind: 'selection', lines: [10, 14] });
  assert.equal(chipText(sel), 'Plan · 5 lines selected');
  assert.equal(chipText(item({ kind: 'selection', lines: [3, 3] })), 'Plan · 1 line selected');
  const { el } = rowWith({ items: [sel], removedActive: null });
  assert.deepEqual(labels(el), ['Plan · 5 lines selected']);
  assert.ok(chips(el)[0].classes.has('is-selection'));
});

test('chips: the pinned selection keeps the selection label and its own close button', () => {
  const pinned = item({ kind: 'selection', origin: 'pinned', name: 'Ideas', text: 'picked words', lines: [1, 2] });
  const { el, calls } = rowWith({ items: [pinned], removedActive: null });
  assert.equal(labels(el)[0], '\u{1F4CE} "Ideas" — picked words');
  const close = el.find('copilot-context-remove');
  assert.equal(close.getAttribute('aria-label'), 'Remove selection');
  close.click();
  assert.deepEqual(calls, ['removePinned']);
});

test('chips: the note and the pinned selection are two chips, the note first', () => {
  const { el } = rowWith({ items: [item(), item({ kind: 'selection', origin: 'pinned', name: 'Ideas', text: 'abc' })], removedActive: null });
  assert.equal(chips(el).length, 2);
  assert.equal(labels(el)[0], 'Plan');
});

test('chips: a reference says so before the send, with a tooltip', () => {
  const { el } = rowWith({ items: [item({ delivery: 'reference', chars: 70_000 })], removedActive: null });
  assert.deepEqual(labels(el), ['Plan · reference']);
  const chip = chips(el)[0];
  assert.ok(chip.classes.has('is-reference'));
  assert.equal(chip.getAttribute('aria-label'), 'Too large to include (about 70,000 characters). Copilot reads it with the vault tools.');
});

test('chips: an item that is left out has the warning style and says it is not sent', () => {
  const { el } = rowWith({ items: [item({ delivery: 'left-out', chars: 90_000, readable: false })], removedActive: null });
  const chip = chips(el)[0];
  assert.ok(chip.classes.has('is-left-out'));
  assert.equal(chip.getAttribute('aria-label'), LEFT_OUT_TOOLTIP);
  assert.deepEqual(labels(el), ['Plan · not sent']);
});

test('chips: a removed active note shows a restore chip "+ Plan" that brings it back', () => {
  const { el, calls } = rowWith({ items: [], removedActive: 'Plan' });
  assert.ok(!el.classes.has('is-hidden'));
  const restore = el.find('is-restore');
  assert.equal(restore.textContent, '+ Plan');
  assert.equal(restore.getAttribute('aria-label'), 'Add Plan to the context');
  restore.click();
  assert.deepEqual(calls, ['restoreActive']);
});

test('chips: rendering again replaces the chips', () => {
  const { row, el } = rowWith({ items: [item()], removedActive: null });
  row.render({ items: [item({ name: 'Ideas' })], removedActive: null });
  assert.deepEqual(labels(el), ['Ideas']);
  row.render({ items: [], removedActive: null });
  assert.equal(chips(el).length, 0);
});
