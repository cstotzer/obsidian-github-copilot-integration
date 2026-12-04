// The diff in a write card's detail section (vault-write-tools design.md,
// Decision 7, task 4.3): permission.ts with diff-view.ts stubbed, and
// diff-view.ts itself with @codemirror/merge, view and state stubbed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');

globalThis.createEl = require('./helpers/fake-dom.cjs').createEl;

/** The diff-view stub: records mounts and destroys; `fail` makes the next mount throw. */
const diffStub = {
  mounts: [],
  destroyed: 0,
  fail: null,
  mountDiffView(parent, diff) {
    if (diffStub.fail) throw diffStub.fail;
    diffStub.mounts.push({ parent, diff });
    parent.createDiv({ cls: 'cm-editor-stub' });
    return { destroy: () => { diffStub.destroyed++; } };
  },
};
const reset = () => { diffStub.mounts = []; diffStub.destroyed = 0; diffStub.fail = null; };

const { PermissionView, DIFF_MAX_CHARS } = loadSource('ui/chat/renderers/permission.ts', { './diff-view': diffStub });

function mount(value) {
  reset();
  const { logger, entries } = recordingLogger();
  const answers = [];
  const ctx = {
    renderMarkdown: async () => {},
    setIcon,
    log: logger.forSource('chat-session'),
    timers: fakeTimers(),
    now: () => 0,
    verbose: false,
    permissions: { answer: (id, a) => answers.push([id, a]), chatInputBusy: () => false, log: logger.forSource('tool-permissions') },
  };
  const el = new FakeElement();
  const view = new PermissionView(el, value, ctx);
  return { el, view, entries, answers };
}

const EDIT = { path: 'VT/Plan.md', before: '# Plan\nStatus: draft\nend\n', after: '# Plan\nStatus: final\nend\n' };
const writeItem = (extra = {}) => ({
  kind: 'permission', id: 'w1', toolCallId: 'cw', state: 'open', requestKind: 'custom-tool', toolName: 'vault_edit_note',
  mainArg: 'VT/Plan.md', argsText: '{}', diff: EDIT, openedAt: 0, ...extra,
});

test('an open write card mounts the diff with before and after, under a header line', () => {
  const { el } = mount(writeItem());
  assert.equal(diffStub.mounts.length, 1);
  assert.deepEqual(diffStub.mounts[0].diff, { before: EDIT.before, after: EDIT.after });
  const detail = el.find('copilot-permission-detail');
  assert.equal(el.find('copilot-permission-diff-header').textContent, 'Plan · 1 line removed, 1 added');
  assert.ok(detail.find('copilot-permission-diff').find('cm-editor-stub'));
});

test('a new note: header "new note · n lines", and before stays null (all added)', () => {
  const { el } = mount(writeItem({ toolName: 'vault_create_note', diff: { path: 'VT/New.md', before: null, after: 'a\nb\nc\nd\ne\n' } }));
  assert.equal(diffStub.mounts[0].diff.before, null);
  assert.equal(el.find('copilot-permission-diff-header').textContent, 'New · new note in VT · 5 lines');
});

test('a resolved card shows no diff, and the open card\'s view is destroyed on answer', () => {
  const { view, el } = mount(writeItem());
  assert.equal(diffStub.destroyed, 0);
  view.update(writeItem({ state: 'allowed-once', diff: undefined }));
  assert.equal(diffStub.destroyed, 1);
  assert.equal(el.find('copilot-permission-diff'), null);
  const resolved = mount(writeItem({ state: 'denied-user', diff: undefined }));
  assert.equal(diffStub.mounts.length, 0);
  assert.equal(resolved.el.find('copilot-permission-diff'), null);
});

test('removing the card destroys its diff view', () => {
  const { view } = mount(writeItem());
  view.destroy();
  assert.equal(diffStub.destroyed, 1);
  view.destroy();
  assert.equal(diffStub.destroyed, 1, 'once');
});

test('too large: no editor, the sizes in lines, and the card stays answerable', () => {
  assert.equal(DIFF_MAX_CHARS, 200_000);
  const big = 'x\n'.repeat(100_001);
  const { el, answers } = mount(writeItem({ diff: { path: 'Big.md', before: big, after: `${big}y\n` } }));
  assert.equal(diffStub.mounts.length, 0);
  assert.equal(el.find('copilot-permission-diff-toolarge').textContent, 'Too large to show as a diff: 100,001 → 100,002 lines.');
  const allow = el.all().find((e) => e.tagName === 'BUTTON' && e.ownText === 'Allow once');
  allow.listeners.click[0]();
  assert.deepEqual(answers, [['w1', { type: 'allow-once' }]]);
});

test('a throwing diff view: "could not be shown", an error line, and the card stays answerable', () => {
  reset();
  const { logger, entries } = recordingLogger();
  const answers = [];
  diffStub.fail = new Error('no codemirror');
  const el = new FakeElement();
  new PermissionView(el, writeItem(), {
    renderMarkdown: async () => {}, setIcon, log: logger.forSource('chat-session'), timers: fakeTimers(), now: () => 0, verbose: false,
    permissions: { answer: (id, a) => answers.push([id, a]), chatInputBusy: () => false, log: logger.forSource('tool-permissions') },
  });
  assert.equal(el.find('copilot-permission-diff-error').textContent, 'The diff could not be shown.');
  const error = entries.find((e) => e.level === 'error');
  assert.equal(error.source, 'tool-permissions');
  assert.match(error.text, /^The diff could not be shown/);
  assert.match(error.text, /no codemirror/);
  assert.deepEqual(answers, [], 'not denied');
  assert.ok(el.find('copilot-permission-card'), 'the card is still there');
  const deny = el.all().find((e) => e.tagName === 'BUTTON' && e.ownText === 'Deny');
  deny.listeners.click[0]();
  assert.deepEqual(answers, [['w1', { type: 'deny' }]]);
});

test('keyboard: Enter inside the diff does not allow; Escape there still denies', () => {
  const { el, answers } = mount(writeItem());
  const card = el.find('copilot-permission-card');
  const inside = el.find('cm-editor-stub');
  const press = (target, key) => { for (const fn of card.listeners.keydown) fn({ key, target, preventDefault() {}, stopPropagation() {} }); };
  press(inside, 'Enter');
  assert.deepEqual(answers, []);
  press(inside, 'Escape');
  assert.deepEqual(answers, [['w1', { type: 'deny' }]]);
});

test('a card without a diff keeps an empty detail section', () => {
  const { el } = mount(writeItem({ diff: undefined }));
  assert.equal(el.find('copilot-permission-detail').children.length, 0);
  assert.equal(diffStub.mounts.length, 0);
});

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

// ── The header names the note as a link (note-link-display, Decision 4) ───────

function mountWithNotes(value, paths) {
  reset();
  const { logger } = recordingLogger();
  const ctx = {
    renderMarkdown: async () => {}, setIcon, log: logger.forSource('chat-session'), timers: fakeTimers(), now: () => 0, verbose: false,
    permissions: { answer: () => {}, chatInputBusy: () => false, log: logger.forSource('tool-permissions') },
    notes: fakeNotes(paths),
  };
  const el = new FakeElement();
  new PermissionView(el, value, ctx);
  return el;
}

test('header of an edit: the note as a link, then "R lines removed, A added"', () => {
  const el = mountWithNotes(writeItem(), ['VT/Plan.md']);
  const header = el.find('copilot-permission-diff-header');
  assert.equal(header.textContent, 'Plan · 1 line removed, 1 added');
  const [a] = header.querySelectorAll('a.internal-link');
  assert.equal(a.getAttribute('data-note-path'), 'VT/Plan.md');
  assert.equal(a.getAttribute('data-href'), 'VT/Plan');
  assert.equal(a.hasClass('is-unresolved'), false);
});

test('header of a new note: the unresolved look, "new note · n lines"; same-named notes tell themselves apart', () => {
  const el = mountWithNotes(writeItem({ toolName: 'vault_create_note', diff: { path: 'VT/Ideas.md', before: null, after: 'a\nb\nc\nd\ne\n' } }), ['VT/Plan.md']);
  const header = el.find('copilot-permission-diff-header');
  assert.equal(header.textContent, 'Ideas · new note in VT · 5 lines');
  assert.ok(header.querySelector('a').hasClass('is-unresolved'));
  const twin = mountWithNotes(writeItem({ diff: { ...EDIT, path: 'A/Twin.md' } }), ['A/Twin.md', 'B/Twin.md']);
  assert.equal(twin.find('copilot-permission-diff-header').textContent, 'A/Twin · 1 line removed, 1 added');
});

// ── The new-note line names its folder (note-link-create 1.2, Decision 5) ──────

test('a new note names its folder, or the vault root; a nested folder is named whole; edits are unchanged', () => {
  const header = (path) => mount(writeItem({ toolName: 'vault_create_note', diff: { path, before: null, after: 'a\nb\nc\n' } })).el.find('copilot-permission-diff-header');
  assert.equal(header('Inbox/Ideas.md').textContent, 'Ideas · new note in Inbox · 3 lines');
  assert.equal(header('Some Folder/Deep/Scratch.md').textContent, 'Scratch · new note in Some Folder/Deep · 3 lines');
  assert.equal(header('Ideas.md').textContent, 'Ideas · new note at the vault root · 3 lines');
  const linked = mountWithNotes(writeItem({ toolName: 'vault_create_note', diff: { path: 'Inbox/Ideas.md', before: null, after: 'a\n' } }), []);
  assert.equal(linked.find('copilot-permission-diff-header').querySelectorAll('a').length, 1, 'the folder is text, not a link');
  assert.equal(mount(writeItem()).el.find('copilot-permission-diff-header').textContent, 'Plan · 1 line removed, 1 added');
});

// ── One line is singular (note-link-display 4.3, Decision 4) ──────────────────

test('header: "line" is singular for exactly 1, plural otherwise (0 included); "added" has no noun', () => {
  const headerOf = (diff) => mount(writeItem({ diff: { path: 'VT/Plan.md', ...diff } })).el.find('copilot-permission-diff-header').textContent;
  assert.equal(headerOf({ before: null, after: 'a\n' }), 'Plan · new note in VT · 1 line');
  assert.equal(headerOf({ before: null, after: 'a\nb\nc\nd\ne\n' }), 'Plan · new note in VT · 5 lines');
  assert.equal(headerOf({ before: 'a\nb\n', after: 'a\nB\n' }), 'Plan · 1 line removed, 1 added');
  assert.equal(headerOf({ before: 'a\nb\n', after: 'a\nx\ny\nz\n' }), 'Plan · 1 line removed, 3 added');
  assert.equal(headerOf({ before: 'a\nb\nc\n', after: 'a\nX\n' }), 'Plan · 2 lines removed, 1 added');
  assert.equal(headerOf({ before: 'a\n', after: 'a\nb\n' }), 'Plan · 0 lines removed, 1 added');
  assert.equal(headerOf({ before: 'a\nb\nc\n', after: 'a\nX\nY\n' }), 'Plan · 2 lines removed, 2 added');
});
