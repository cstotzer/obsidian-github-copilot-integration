// Notices with a note link (note-link-display, Decision 6): showNoteNotice and
// noteNoticeDeps, with a fake Notice, a recording Log and the fake DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { createEl } = require('./helpers/fake-dom.cjs');

class FakeFragment {
  constructor() { this.nodes = []; }
  appendText(text) { this.nodes.push(text); }
  appendChild(el) { this.nodes.push(el); }
  get textContent() { return this.nodes.map((node) => (typeof node === 'string' ? node : node.textContent)).join(''); }
}
globalThis.createFragment = () => new FakeFragment();
globalThis.createEl = createEl;

const shown = [];
class Notice { constructor(message) { shown.push(message); } }
const { showNoteNotice, noteNoticeDeps } = loadSource('ui/chat/note-notice.ts', {
  obsidian: { Notice, Keymap: { isModEvent: (event) => (event.metaKey ? 'tab' : false) } },
});
const { NoteNameIndex } = loadSource('core/notes/note-identity.ts');

const textOf = (message) => (typeof message === 'string' ? message : message.textContent);
const linksOf = (message) => message.nodes.filter((node) => typeof node !== 'string');

function setup(files) {
  shown.length = 0;
  const { logger, entries } = recordingLogger();
  const opened = [];
  const names = new NoteNameIndex(() => [...files], logger.forSource('chat-session'));
  const app = {
    vault: { getFileByPath: (path) => (files.includes(path) ? { path } : null) },
    workspace: { openLinkText: async (...args) => { opened.push(args); } },
  };
  const deps = noteNoticeDeps(app, names, logger.forSource('chat-session'));
  return { deps, opened, entries, files };
}
const click = (el, extra = {}) => el.dispatch('click', extra);

test('an existing note is a link; its click opens its full vault path, Cmd/Ctrl in a new tab', () => {
  const { deps, opened } = setup(['VT/Plan.md']);
  showNoteNotice(["Undid the agent's edit of ", { note: 'VT/Plan.md' }, '.'], deps);
  assert.equal(textOf(shown[0]), "Undid the agent's edit of Plan.");
  const [a] = linksOf(shown[0]);
  assert.equal(a.getAttribute('data-note-path'), 'VT/Plan.md');
  assert.equal(a.getAttribute('data-href'), 'VT/Plan');
  assert.equal(a.hasClass('is-unresolved'), false);
  click(a);
  click(a, { metaKey: true });
  assert.deepEqual(opened, [['VT/Plan.md', '', false], ['VT/Plan.md', '', 'tab']]);
});

test('a trashed or missing note is an unresolved link; its click says "Note not found: <label>" and creates nothing', () => {
  const { deps, opened } = setup(['VT/Plan.md']);
  showNoteNotice(['Moved ', { note: 'Ideas/Ideas.md' }, ' to the trash.'], deps);
  assert.equal(textOf(shown[0]), 'Moved Ideas to the trash.');
  const [a] = linksOf(shown[0]);
  assert.ok(a.hasClass('is-unresolved'));
  click(a);
  assert.deepEqual(opened, []);
  assert.equal(shown[1], 'Note not found: Ideas');
});

test('a note deleted after the notice was built does the same; one restored after a trash notice opens', () => {
  const { deps, opened, files } = setup(['VT/Plan.md']);
  showNoteNotice([{ note: 'VT/Plan.md' }, ' changed'], deps);
  const [a] = linksOf(shown[0]);
  files.length = 0;
  click(a);
  assert.deepEqual(opened, []);
  assert.equal(shown.at(-1), 'Note not found: Plan');
  showNoteNotice(['Moved ', { note: 'VT/New.md' }, ' to the trash.'], deps);
  const [b] = linksOf(shown.at(-1));
  assert.ok(b.hasClass('is-unresolved'));
  files.push('VT/New.md');
  click(b);
  assert.deepEqual(opened, [['VT/New.md', '', false]]);
});

test('a note whose name has dots opens by its vault path, or says "Note not found: 2026.12.04"', () => {
  const { deps, opened, files } = setup(['Journal/2026.12.04.md']);
  showNoteNotice([{ note: 'Journal/2026.12.04.md' }], deps);
  const [a] = linksOf(shown[0]);
  click(a);
  assert.deepEqual(opened, [['Journal/2026.12.04.md', '', false]]);
  files.length = 0;
  click(a);
  assert.equal(shown.at(-1), 'Note not found: 2026.12.04');
});

test('a text-only notice is shown as text; same-named notes read with their folder part', () => {
  const { deps } = setup(['A/Twin.md', 'B/Twin.md']);
  showNoteNotice(['No agent edit to undo in this Obsidian session.'], deps);
  assert.equal(textOf(shown[0]), 'No agent edit to undo in this Obsidian session.');
  showNoteNotice([{ note: 'B/Twin.md' }, ' no longer exists; not undone.'], deps);
  assert.equal(textOf(shown[1]), 'B/Twin no longer exists; not undone.');
});

test('a throwing identity logs the error and shows the parts as plain text, paths without .md', () => {
  const { deps, entries } = setup(['VT/Plan.md']);
  showNoteNotice(['Moved ', { note: 'VT/Plan.md' }, ' to the trash.'], { ...deps, identity: () => { throw new Error('no index'); } });
  assert.equal(shown[0], 'Moved VT/Plan to the trash.');
  const line = entries.find((e) => e.level === 'error');
  assert.equal(line.source, 'chat-session');
  assert.ok(line.text.startsWith('A notice with a note link could not be shown'));
  assert.ok(!line.text.includes('VT/Plan'), 'no path in the text');
});
