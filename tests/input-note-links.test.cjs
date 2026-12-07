// Note links in the chat input (note-link-input-pills, design.md Decisions 1 to
// 3 and 7 to 13): the state field, the selection filter and the Backspace and
// Delete commands on the real @codemirror/state, view and commands. Which
// links exist is tested in note-links.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const view = require('@codemirror/view');
const { undo, redo } = require('@codemirror/commands');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');
const { fakeDocument } = require('./helpers/fake-dom.cjs');

const { EditorState, EditorSelection } = require('@codemirror/state');
// One copy of the links module, so the refresh effect is the one the state's field knows.
const linksModule = loadSource('ui/chat/input-note-links.ts');
const { refreshInputLinks } = linksModule;
const { chatInputExtensions } = loadSource('ui/chat/chat-input.ts', { './input-note-links': linksModule });

const FILES = ['Projects/Alpha/Plan.md', 'Inbox.md', 'Private/Secret.md', 'Private/pic.png'];
const inScope = (path) => !path.startsWith('Private/');
const noKeys = { enter: () => true, escape() {}, up: () => true, down: () => true };

function state(text, { pairing = false, notes = fakeNotes(FILES, { inScope }), caret = text.length } = {}) {
  return EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(caret),
    extensions: chatInputExtensions({
      placeholder: '',
      keys: noKeys,
      onEdit() {},
      log: recordingLogger().logger.forSource('chat-session'),
      autoPair: () => pairing,
      links: { notes },
    }),
  });
}

/** A view-like target applying transactions to the state; typing goes through the input handlers first. */
function target(s) {
  const t = { state: s, composing: false, dispatch: (spec) => { t.state = spec.state ?? t.state.update(spec).state; } };
  t.type = (text) => {
    const { from, to } = t.state.selection.main;
    const insert = () => t.state.update({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type' });
    for (const handler of t.state.facet(view.EditorView.inputHandler)) if (handler(t, from, to, text, insert)) return;
    t.dispatch(insert());
  };
  t.select = (anchor, head = anchor) => t.dispatch({ selection: { anchor, head } });
  t.sel = () => { const { anchor, head } = t.state.selection.main; return [anchor, head]; };
  return t;
}
const press = (t, key) => {
  for (const layer of t.state.facet(view.keymap)) for (const b of layer) if (b.key === key && b.run?.(t)) return true;
  return false;
};

/** The drawn links: range and widget. */
function drawn(s) {
  const out = [];
  for (const set of s.state ? [] : s.facet(view.EditorView.decorations)) {
    if (typeof set === 'function') continue;
    set.between(0, s.doc.length, (from, to, deco) => { out.push({ from, to, widget: deco.spec.widget }); });
  }
  return out;
}
const ranges = (s) => drawn(s).map((d) => [d.from, d.to]);
const el = (widget) => widget.toDOM({ dom: { ownerDocument: fakeDocument } });

const PICKED = 'Read [[Projects/Alpha/Plan|Plan]]';

// ── 3.2 drawing ──

test('a picked link is drawn from its first [ to its last ]', () => {
  const s = state(PICKED);
  assert.deepEqual(ranges(s), [[5, 33]]);
  const a = el(drawn(s)[0].widget);
  assert.equal(a.textContent, 'Plan');
});

test('hand-typed [[Inbox]], pairing on: text while the caret is before ]], drawn after two ]', () => {
  const t = target(state('', { pairing: true }));
  for (const ch of '[[Inbox') t.type(ch);
  assert.equal(t.state.doc.toString(), '[[Inbox]]');
  assert.deepEqual(ranges(t.state), []);
  t.type(']');
  assert.deepEqual(ranges(t.state), [], 'the caret is still inside');
  t.type(']');
  assert.equal(t.state.doc.toString(), '[[Inbox]]');
  assert.deepEqual(ranges(t.state), [[0, 9]]);
});

test('hand-typed [[Inbox]], pairing off: drawn after the last ]', () => {
  const t = target(state(''));
  for (const ch of '[[Inbox]') t.type(ch);
  assert.deepEqual(ranges(t.state), []);
  t.type(']');
  assert.deepEqual(ranges(t.state), [[0, 9]]);
});

test('[[pla]] with the caret inside, and the # accept state, stay text', () => {
  assert.deepEqual(ranges(state('[[pla]]', { caret: 5 })), []);
  assert.deepEqual(ranges(state('[[Projects/Alpha/Plan#]]', { caret: 22 })), []);
});

test('a link in a code span and an embed are not drawn', () => {
  assert.deepEqual(ranges(state('`[[Plan]]` ![[Plan]]')), []);
});

test('the atomic ranges are the drawn set', () => {
  const s = state(PICKED);
  const atomic = s.facet(view.EditorView.atomicRanges);
  assert.equal(atomic.length, 1);
  const set = atomic[0]({ state: s });
  const seen = [];
  set.between(0, s.doc.length, (from, to) => { seen.push([from, to]); });
  assert.deepEqual(seen, [[5, 33]]);
});

test('a missing note and an out-of-scope Markdown note look unresolved; a non-Markdown file is not scope-checked', () => {
  const look = (text) => el(drawn(state(text))[0].widget).attributes.class;
  assert.match(look('[[Nope]]'), /is-unresolved/);
  assert.match(look('[[Private/Secret]]'), /is-unresolved/);
  assert.doesNotMatch(look('[[Private/pic.png]]'), /is-unresolved/);
  assert.doesNotMatch(look('[[Projects/Alpha/Plan]]'), /is-unresolved/);
});

test('toDOM: the note link element with data-href, href and data-note-path; no title and no aria-label', () => {
  const a = el(drawn(state('[[Projects/Alpha/Plan#Goals]]'))[0].widget);
  assert.equal(a.tagName, 'A');
  assert.equal(a.attributes.class, 'internal-link kinetic-input-note-link');
  assert.equal(a.attributes['data-href'], 'Projects/Alpha/Plan#Goals');
  assert.equal(a.attributes.href, 'Projects/Alpha/Plan#Goals');
  assert.equal(a.attributes['data-note-path'], 'Projects/Alpha/Plan.md');
  assert.equal(a.textContent, 'Plan > Goals');
  assert.equal('title' in a.attributes, false);
  assert.equal('aria-label' in a.attributes, false);
  const missing = el(drawn(state('[[Ideas/New]]'))[0].widget);
  assert.equal(missing.attributes['data-note-path'], 'Ideas/New.md');
});

test('eq: the same link is equal, another label or look is not', () => {
  const [a] = drawn(state('[[Inbox]]'));
  const [b] = drawn(state('[[Inbox]] '));
  const [c] = drawn(state('[[Inbox|Mail]]'));
  const [d] = drawn(state('[[Nope]]'));
  assert.equal(a.widget.eq(b.widget), true);
  assert.equal(a.widget.eq(c.widget), false);
  assert.equal(a.widget.eq(d.widget), false);
});

test('a transaction that changes no link keeps the same decoration set', () => {
  const s = state(PICKED);
  const before = s.facet(view.EditorView.decorations)[0];
  const after = s.update({ selection: { anchor: 3 } }).state.facet(view.EditorView.decorations)[0];
  assert.equal(after, before);
});

// ── 3.3 selection filter, keys, refresh ──

test('selection filter: a caret put inside a drawn link lands on its edge, in the direction of travel', () => {
  const t = target(state(PICKED, { caret: 5 }));
  t.select(12);
  assert.deepEqual(t.sel(), [33, 33]);
  t.select(33);
  t.select(20);
  assert.deepEqual(t.sel(), [5, 5]);
});

test('selection filter: a range that ends inside a link grows outward to cover it', () => {
  const t = target(state(PICKED + ' end', { caret: 0 }));
  t.select(0, 20);
  assert.deepEqual(t.sel(), [0, 33]);
  t.select(35, 20);
  assert.deepEqual(t.sel(), [35, 5]);
  t.select(15, 25);
  assert.deepEqual(t.sel(), [5, 33]);
});

test('selection filter: inside a link still being typed it leaves the selection alone', () => {
  const t = target(state('[[pla', { caret: 0 }));
  t.select(3);
  assert.deepEqual(t.sel(), [3, 3]);
  const u = target(state('[[pla]]', { caret: 5 }));
  u.select(4);
  assert.deepEqual(u.sel(), [4, 4]);
});

test('Backspace at the end of a link removes it whole; one undo brings it back; redo removes it again', () => {
  const t = target(state(PICKED));
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), 'Read ');
  assert.equal(undo(t), true);
  assert.equal(t.state.doc.toString(), PICKED);
  assert.equal(redo(t), true);
  assert.equal(t.state.doc.toString(), 'Read ');
});

test('Delete at the start of a link removes it whole', () => {
  const t = target(state(PICKED, { caret: 5 }));
  assert.equal(press(t, 'Delete'), true);
  assert.equal(t.state.doc.toString(), 'Read ');
});

test('between [[A]] and [[B]]: Backspace removes A, Delete removes B', () => {
  const a = target(state('[[A]][[B]]', { caret: 5 }));
  assert.equal(press(a, 'Backspace'), true);
  assert.equal(a.state.doc.toString(), '[[B]]');
  const b = target(state('[[A]][[B]]', { caret: 5 }));
  assert.equal(press(b, 'Delete'), true);
  assert.equal(b.state.doc.toString(), '[[A]]');
});

test('Backspace and Delete decline elsewhere: the standard command deletes one character', () => {
  const t = target(state(PICKED, { caret: 3 }));
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), 'Rad [[Projects/Alpha/Plan|Plan]]'.replace('Rad', 'Rea'.slice(0, 2) + 'd'));
  const apart = target(state('x [[A]] y', { caret: 2 }));
  assert.equal(press(apart, 'Delete'), true, 'a link starts at 2: ours');
  assert.equal(apart.state.doc.toString(), 'x  y');
  const away = target(state('x [[A]] y', { caret: 1 }));
  assert.equal(press(away, 'Delete'), true, 'the standard command');
  assert.equal(away.state.doc.toString(), 'x[[A]] y');
});

test('Backspace after a link while composing is left to the standard command', () => {
  const t = target(state(PICKED));
  t.composing = true;
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), PICKED.slice(0, -1), 'one character, not the link');
});

test('a range selection over a link: Backspace deletes the range, not our command', () => {
  const t = target(state(PICKED + 'x', { caret: 0 }));
  t.select(5, 34);
  assert.deepEqual(t.sel(), [5, 34]);
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), 'Read ');
});

test('auto-pairing: Backspace between ( and ) still deletes both', () => {
  const t = target(state('', { pairing: true }));
  t.type('(');
  assert.equal(t.state.doc.toString(), '()');
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), '');
});

test('the focus refresh re-reads the resolver: a note created after drawing loses is-unresolved', () => {
  const notes = fakeNotes(FILES, { inScope });
  const s = state('[[Later]]', { notes });
  assert.match(el(drawn(s)[0].widget).attributes.class, /is-unresolved/);
  notes.files.add('Later.md');
  const t = target(s);
  refreshInputLinks(t);
  assert.doesNotMatch(el(drawn(t.state)[0].widget).attributes.class, /is-unresolved/);
});
