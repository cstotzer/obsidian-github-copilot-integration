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

const { noteLinkSource, FOLDER_CLASS } = loadSource('ui/chat/note-link-completion.ts');

const NOTE = { path: 'Projects/Alpha/Plan.md', link: 'Projects/Alpha/Plan', label: 'Plan', folder: 'Projects/Alpha' };
const HEADING = { heading: 'Risks', level: 2, link: 'Projects/Alpha/Plan#Risks', label: 'Plan > Risks' };

function setup({ headings = [HEADING] } = {}) {
  const rec = recordingLogger();
  const queries = [];
  const picker = {
    notes: (q) => { queries.push(['notes', q]); return [NOTE]; },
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

test('source: rows show the label and carry the folder for the dimmed span', () => {
  const { source } = setup();
  const result = run(source, at('[[^^'));
  assert.equal(result.options.length, 1);
  assert.equal(result.options[0].displayLabel, 'Plan');
  assert.equal(result.options[0].detail, undefined, 'the folder is not put in detail');
  assert.ok(FOLDER_CLASS);
});

test('apply a note: the labeled link, the caret after ]], one undo returns [[pla', () => {
  const { source, entries } = setup();
  const t = at('[[pla^^');
  const result = run(source, t);
  result.options[0].apply(t, result.options[0], result.from, result.to);
  assert.equal(t.state.doc.toString(), '[[Projects/Alpha/Plan|Plan]]');
  assert.equal(t.state.selection.main.head, 28);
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
