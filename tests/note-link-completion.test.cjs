// The note picker's completion source (note-link-input, design.md Decisions 2,
// 10 and the log points) on the real @codemirror/state and autocomplete, with a
// stub picker: the matching itself is tested in note-picker.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EditorState } = require('@codemirror/state');
const { history, undo, redo } = require('@codemirror/commands');
const { CompletionContext } = require('@codemirror/autocomplete');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { noteLinkSource, renderFolder, FOLDER_CLASS } = loadSource('ui/chat/note-link-completion.ts');

const NOTE = { path: 'Projects/Alpha/Plan.md', link: 'Projects/Alpha/Plan', label: 'Plan', folder: 'Projects/Alpha' };
const HEADING = { heading: 'Risks', level: 2, link: 'Projects/Alpha/Plan#Risks', label: 'Plan > Risks' };

function setup({ headings = [HEADING], notes = [NOTE] } = {}) {
  const rec = recordingLogger();
  const queries = [];
  const picker = {
    notes: (q) => { queries.push(['notes', q]); return notes; },
    headings: (note, q) => { queries.push(['headings', note, q]); return headings; },
    insertText: (o) => `[[${o.link}|${o.label}]]`,
  };
  const source = noteLinkSource({ picker, log: rec.logger.forSource('chat-session') });
  return { source, queries, entries: rec.entries };
}

/** A state with `marked` as its text (`^^` is the caret), history on; a view-like target applies transactions. */
function at(marked) {
  const caret = marked.indexOf('^^');
  const doc = marked.replace('^^', '');
  const t = { state: EditorState.create({ doc, selection: { anchor: caret }, extensions: [history()] }) };
  t.dispatch = (spec) => { t.state = spec.state ?? t.state.update(spec).state; };
  return t;
}
const run = (source, t) => source(new CompletionContext(t.state, t.state.selection.main.head, false));

test('source: the range for [[pla and for [[pla]] (an auto-paired ]] is swallowed); no filtering by CodeMirror', () => {
  const { source } = setup();
  const typed = run(source, at('[[pla^^'));
  assert.equal(typed.from, 0);
  assert.equal(typed.to, 5);
  assert.equal(typed.filter, false);
  const paired = run(source, at('see [[pla^^]]'));
  assert.equal(paired.from, 4);
  assert.equal(paired.to, 11);
});

test('source: rows show the label; the folder is not part of the label or the detail', () => {
  const { source } = setup();
  const result = run(source, at('[[^^'));
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].displayLabel, 'Plan');
  assert.equal(result.options[0].detail, undefined, 'the folder is not put in detail');
});

/** A view-like target with a document that makes plain elements. */
const fakeView = { dom: { ownerDocument: { createElement: (tag) => ({ tag, className: '', textContent: '' }) } } };

test('render: a note row gets the full folder as a dimmed element of its own; a root note and a heading get none', () => {
  const ROOT = { path: 'Inbox.md', link: 'Inbox', label: 'Inbox', folder: '' };
  const { source } = setup({ notes: [NOTE, ROOT] });
  const [plan, inbox] = run(source, at('[[^^')).options;
  const span = renderFolder(plan, null, fakeView);
  assert.equal(span.className, FOLDER_CLASS);
  assert.equal(span.textContent, 'Projects/Alpha');
  assert.equal(renderFolder(inbox, null, fakeView), null);
  const [heading] = run(source, at('[[Plan#^^')).options;
  assert.equal(renderFolder(heading, null, fakeView), null);
  assert.equal(FOLDER_CLASS, 'kinetic-note-picker-folder');
});

test('apply a note: the labeled link, the caret after ]], one undo returns [[pla', () => {
  const { source, entries } = setup();
  const t = at('[[pla^^');
  const result = run(source, t);
  result.options[0].apply(t, result.options[0], result.from, result.to);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan|Plan]]');
  assert.equal(t.state.selection.main.head, 28);
  assert.equal(t.state.selection.main.empty, true);
  assert.equal(undo({ state: t.state, dispatch: t.dispatch }), true);
  assert.equal(t.state.doc.toString(), '[[pla');
  assert.equal(redo({ state: t.state, dispatch: t.dispatch }), true);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan|Plan]]');
  assert.equal(entries.filter((e) => e.text.startsWith('Note link inserted from the picker')).length, 1);
});

test('apply over an auto-paired ]]: the link replaces it', () => {
  const { source } = setup();
  const t = at('[[pla^^]]');
  const result = run(source, t);
  result.options[0].apply(t, result.options[0], result.from, result.to);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan|Plan]]');
});

test('apply a heading: [[Folder/Note#Heading|Label > Heading]]', () => {
  const { source, queries } = setup();
  const t = at('[[Projects/Alpha/Plan#Ri^^');
  const result = run(source, t);
  assert.deepEqual(queries.at(-1), ['headings', 'Projects/Alpha/Plan', 'Ri']);
  result.options[0].apply(t, result.options[0], result.from, result.to);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan#Risks|Plan > Risks]]');
});

test('each pick logs one debug line with only its kind', () => {
  const { source, entries } = setup();
  const n = at('[[pla^^');
  const rn = run(source, n);
  rn.options[0].apply(n, rn.options[0], rn.from, rn.to);
  const h = at('[[Plan#^^');
  const rh = run(source, h);
  rh.options[0].apply(h, rh.options[0], rh.from, rh.to);
  const lines = entries.filter((e) => e.level === 'debug');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, 'Note link inserted from the picker {"kind":"note"}');
  assert.equal(lines[1].text, 'Note link inserted from the picker {"kind":"heading"}');
  for (const l of lines) assert.equal(l.source, 'chat-session');
});

test('no result for [x], after |, or for a note without headings; typing logs nothing', () => {
  const { source, entries } = setup({ headings: [] });
  assert.equal(run(source, at('[x^^')), null);
  assert.equal(run(source, at('[[Folder/Note|La^^')), null);
  assert.equal(run(source, at('[[Note#^^')), null);
  assert.equal(entries.length, 0);
});

test('a null heading list (no such note) gives no result', () => {
  const { source } = setup({ headings: null });
  assert.equal(run(source, at('[[Nope#^^')), null);
});

// ── 3.3 Auto pair brackets ──

const view = require('@codemirror/view');
const { chatInputState } = loadSource('ui/chat/chat-input.ts');

function chatState(on, doc = '') {
  const keys = { enter: () => true, escape() {}, up: () => true, down: () => true };
  return chatInputState(doc, { placeholder: '', keys, onEdit() {}, log: recordingLogger().logger.forSource('chat-session'), autoPair: () => on });
}
/** A target for typing: user input goes through the state's input handlers first, as CodeMirror does. */
function typing(state) {
  const t = { state, composing: false, compositionStarted: false, dispatch: (spec) => { t.state = spec.state ?? t.state.update(spec).state; } };
  t.type = (text) => {
    const { from, to } = t.state.selection.main;
    const insert = () => t.state.update({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.type' });
    for (const handler of t.state.facet(view.EditorView.inputHandler)) if (handler(t, from, to, text, insert)) return;
    t.dispatch(insert());
  };
  return t;
}
const press = (t, key) => {
  for (const layer of t.state.facet(view.keymap)) for (const b of layer) if (b.key === key && b.run?.(t)) return true;
  return false;
};

test('pairing on: [ ( { and backtick pair; [[ gives [[]]; quotes do not', () => {
  for (const [typed, expected] of [['[', '[]'], ['(', '()'], ['{', '{}'], ['`', '``'], ['[[', '[[]]'], ['"', '"'], ["'", "'"]]) {
    const t = typing(chatState(true));
    for (const ch of typed) t.type(ch);
    assert.equal(t.state.doc.toString(), expected, typed);
  }
  const t = typing(chatState(true));
  t.type('[');
  t.type('[');
  assert.equal(t.state.selection.main.head, 2, 'the caret stays inside [[]]');
});

test('pairing on: Backspace between a pair deletes both', () => {
  const t = typing(chatState(true));
  t.type('(');
  assert.equal(t.state.doc.toString(), '()');
  assert.equal(press(t, 'Backspace'), true);
  assert.equal(t.state.doc.toString(), '');
});

test('pairing off: nothing is paired', () => {
  const t = typing(chatState(false));
  for (const ch of '[({`') t.type(ch);
  assert.equal(t.state.doc.toString(), '[({`');
});

const { readAutoPairBrackets, syncAutoPair, autoPairing } = loadSource('ui/chat/note-link-completion.ts');

test('readAutoPairBrackets: a boolean as is, with no warn', () => {
  const rec = recordingLogger();
  const log = rec.logger.forSource('chat-session');
  assert.equal(readAutoPairBrackets({ vault: { getConfig: () => false } }, log)(), false);
  assert.equal(readAutoPairBrackets({ vault: { getConfig: (k) => (k === 'autoPairBrackets' ? true : undefined) } }, log)(), true);
  assert.equal(rec.entries.length, 0);
});

test('readAutoPairBrackets: a missing getConfig, a throw or a non-boolean gives true and one warn per view', () => {
  for (const vault of [{}, { getConfig() { throw new Error('boom'); } }, { getConfig: () => 'yes' }, { getConfig: () => undefined }]) {
    const rec = recordingLogger();
    const read = readAutoPairBrackets({ vault }, rec.logger.forSource('chat-session'));
    assert.equal(read(), true);
    assert.equal(read(), true);
    const warns = rec.entries.filter((e) => e.level === 'warn');
    assert.equal(warns.length, 1, JSON.stringify(Object.keys(vault)));
    assert.equal(warns[0].source, 'chat-session');
    assert.match(warns[0].text, /^Could not read "Auto pair brackets"; pairing stays on/);
  }
  // A new view (reader) warns again.
  const rec = recordingLogger();
  const log = rec.logger.forSource('chat-session');
  readAutoPairBrackets({ vault: {} }, log)();
  readAutoPairBrackets({ vault: {} }, log)();
  assert.equal(rec.entries.filter((e) => e.level === 'warn').length, 2);
});

test('syncAutoPair: reconfigures only when the value changed', () => {
  // The same module copy builds the state and syncs it (loadSource gives each load its own constants).
  const t = typing(EditorState.create({ doc: '', extensions: [autoPairing(true)] }));
  const dispatched = [];
  const real = t.dispatch;
  t.dispatch = (spec) => { if (spec.effects && !spec.state) dispatched.push(spec); real(spec); };
  syncAutoPair(t, true);
  assert.equal(dispatched.length, 0, 'unchanged');
  syncAutoPair(t, false);
  assert.equal(dispatched.length, 1);
  t.type('[');
  assert.equal(t.state.doc.toString(), '[', 'off now');
  syncAutoPair(t, false);
  assert.equal(dispatched.length, 1);
  syncAutoPair(t, true);
  assert.equal(dispatched.length, 2);
  const u = typing(t.state);
  u.state = t.state.update({ changes: { from: 0, to: 1, insert: '' } }).state;
  u.type('(');
  assert.equal(u.state.doc.toString(), '()');
});

// ── note-link-hash-accept 1.1: baseline for the `#` accept ──

test('baseline: applying "Goals" over [[Projects/Alpha/Plan#|Plan]] gives the heading link', () => {
  const goals = { heading: 'Goals', level: 1, link: 'Projects/Alpha/Plan#Goals', label: 'Plan > Goals' };
  const { source } = setup({ headings: [goals] });
  const t = at('[[Projects/Alpha/Plan#^^|Plan]]');
  const result = run(source, t);
  result.options[0].apply(t, result.options[0], result.from, result.to);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan#Goals|Plan > Goals]]');
});

// ── note-link-hash-accept 3.1 / 3.2: the `#` input handler ──

const autocomplete = require('@codemirror/autocomplete');

/** The picker with real-shaped hash methods over fixed notes; `completionStatus` / `selectedCompletion` / `startCompletion` are mocked. */
function hashSetup({ notes = [NOTE], headings = [HEADING], status = 'active', doc = '[[pla^^]]', composing = false, selectIndex = null } = {}) {
  const rec = recordingLogger();
  const ranked = (q) => (q === 'zzq' ? [] : notes);
  const picker = {
    notes: ranked,
    headings: () => headings,
    insertText: (o) => `[[${o.link}|${o.label}]]`,
    hashText: (o) => `[[${o.link}#`,
    hashChoice: (note, shown) => (shown && shown.query === note ? shown.option : ranked(note)[0] ?? null),
  };
  const state = { status, selected: null, started: 0 };
  const mocked = loadSource('ui/chat/note-link-completion.ts', {
    '@codemirror/autocomplete': {
      ...autocomplete,
      completionStatus: () => state.status,
      selectedCompletion: () => state.selected,
      startCompletion: () => { state.started++; return true; },
    },
  });
  const deps = { picker, log: rec.logger.forSource('chat-session') };
  const handler = mocked.hashAccept(deps).value;
  const source = mocked.noteLinkSource(deps);
  const t = at(doc);
  t.composing = composing;
  t.dom = {};
  const real = t.dispatch;
  t.dispatch = (spec) => real(spec);
  const type = (text = '#') => {
    const head = t.state.selection.main.head;
    return handler(t, head, head, text, () => null);
  };
  // Build the rows the list would show for the current text, select one like the user's highlight.
  const rows = () => run(source, t);
  if (selectIndex !== null) state.selected = rows().options[selectIndex];
  return { t, state, type, rows, entries: rec.entries, picker };
}
const docOf = (t) => t.state.doc.toString();
const caretOf = (t) => t.state.selection.main.head;

test('hash accept: [[pla]] + # gives [[Projects/Alpha/Plan#]] with the caret after #, and reopens the picker', () => {
  const h = hashSetup({ selectIndex: 0 });
  assert.equal(h.type(), true);
  assert.equal(docOf(h.t), '[[Projects/Alpha/Plan#]]');
  assert.equal(caretOf(h.t), 22);
  assert.equal(h.state.started, 1);
});

test('hash accept: a moved highlight wins over the first ranked note', () => {
  const HOME = { path: 'Home/Plan.md', link: 'Home/Plan', label: 'Home/Plan', folder: 'Home' };
  const h = hashSetup({ notes: [NOTE, HOME], doc: '[[plan^^', selectIndex: 1 });
  assert.equal(h.type(), true);
  assert.equal(docOf(h.t), '[[Home/Plan#');
});

test('hash accept: a stale row (built for another query) falls back to the first ranked note', () => {
  const HOME = { path: 'Home/Plan.md', link: 'Home/Plan', label: 'Home/Plan', folder: 'Home' };
  const h = hashSetup({ notes: [NOTE, HOME], doc: '[[pla^^', selectIndex: 1 });
  h.t.dispatch({ changes: { from: 5, insert: 'n' }, selection: { anchor: 6 } }); // typed "n" while the old list stays
  assert.equal(docOf(h.t), '[[plan');
  assert.equal(h.type(), true);
  assert.equal(docOf(h.t), '[[Projects/Alpha/Plan#');
});

test('hash accept: status pending with no row shown yet accepts the first ranked note', () => {
  const h = hashSetup({ status: 'pending', doc: '[[plan^^' });
  assert.equal(h.state.selected, null);
  assert.equal(h.type(), true);
  assert.equal(docOf(h.t), '[[Projects/Alpha/Plan#');
  assert.equal(h.state.started, 1);
});

test('hash accept: closed picker, no results, [[#, mid-query, label, composition and other text change nothing', () => {
  const cases = [
    { name: 'closed', opts: { status: null } },
    { name: 'no results', opts: { doc: '[[zzq^^' } },
    { name: 'empty query', opts: { doc: '[[^^' } },
    { name: 'mid-query', opts: { doc: '[[pl^^an]]' } },
    { name: 'label', opts: { doc: '[[Projects/Alpha/Plan|La^^bel]]' } },
    { name: 'composing', opts: { composing: true } },
  ];
  for (const { name, opts } of cases) {
    const h = hashSetup(opts);
    const before = docOf(h.t);
    assert.equal(h.type(), false, name);
    assert.equal(docOf(h.t), before, name);
    assert.equal(h.state.started, 0, name);
  }
  assert.equal(hashSetup().type('a'), false, 'only # is caught');
});

test('hash accept: one undo restores [[pla]] with the caret before ]]; redo accepts again; it logs nothing', () => {
  const h = hashSetup({ selectIndex: 0 });
  h.type();
  assert.equal(undo({ state: h.t.state, dispatch: h.t.dispatch }), true);
  assert.equal(docOf(h.t), '[[pla]]');
  assert.equal(caretOf(h.t), 5);
  assert.equal(redo({ state: h.t.state, dispatch: h.t.dispatch }), true);
  assert.equal(docOf(h.t), '[[Projects/Alpha/Plan#]]');
  assert.equal(h.entries.length, 0, 'the accept writes no log line');
});

test('hash accept: after the accept a note without headings gives no list; a heading pick logs one debug line', () => {
  const INBOX = { path: 'Inbox.md', link: 'Inbox', label: 'Inbox', folder: '' };
  const none = hashSetup({ notes: [INBOX], headings: [], doc: '[[inb^^', selectIndex: 0 });
  none.type();
  assert.equal(docOf(none.t), '[[Inbox#');
  assert.equal(none.rows(), null);
  const h = hashSetup({ selectIndex: 0 });
  h.type();
  const result = h.rows();
  result.options[0].apply(h.t, result.options[0], result.from, result.to);
  assert.equal(docOf(h.t), '[[Projects/Alpha/Plan#Risks|Plan > Risks]]');
  const lines = h.entries.filter((e) => e.level === 'debug');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Note link inserted from the picker {"kind":"heading"}');
});
