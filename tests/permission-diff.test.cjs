// diff-view.ts with @codemirror/merge, view and state stubbed. The write card
// no longer shows a diff (write-without-card, ADR 0037); the view stays as a file.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

// ── diff-view.ts with stubbed CodeMirror ──

test('diff-view: a read-only unified merge view without merge controls, unchanged lines collapsed, no language', () => {
  const calls = { merge: null, views: [], destroyed: 0 };
  const mocks = {
    '@codemirror/merge': { unifiedMergeView: (config) => { calls.merge = config; return { ext: 'merge' }; } },
    '@codemirror/state': { EditorState: { readOnly: { of: (v) => ({ ext: 'readOnly', v }) } } },
    '@codemirror/view': {
      EditorView: Object.assign(function EditorView(config) { calls.views.push(config); this.destroy = () => { calls.destroyed++; }; }, {
        editable: { of: (v) => ({ ext: 'editable', v }) },
        lineWrapping: { ext: 'lineWrapping' },
      }),
    },
  };
  const { mountDiffView } = loadSource('ui/chat/renderers/diff-view.ts', mocks);
  const parent = {};
  const handle = mountDiffView(parent, { before: 'a\n', after: 'b\n' });
  assert.deepEqual(calls.merge, {
    original: 'a\n', mergeControls: false, highlightChanges: true, gutter: true, syntaxHighlightDeletions: false,
    collapseUnchanged: { margin: 3, minSize: 4 },
  });
  const [config] = calls.views;
  assert.equal(config.parent, parent);
  assert.equal(config.doc, 'b\n');
  assert.deepEqual(config.extensions, [{ ext: 'merge' }, { ext: 'readOnly', v: true }, { ext: 'editable', v: false }, { ext: 'lineWrapping' }]);
  handle.destroy();
  assert.equal(calls.destroyed, 1);
  mountDiffView(parent, { before: null, after: 'new\n' });
  assert.equal(calls.merge.original, '', 'a new note diffs against an empty text');
});
