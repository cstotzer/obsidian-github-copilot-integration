// NoteActions (chat-view-split, design.md Q1), without the chat view.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { FakeElement } = require('./helpers/fake-dom.cjs');

const notices = [];
class Notice { constructor(message) { notices.push(message); } }
class MarkdownView {}
const { NoteNameIndex } = loadSource('core/notes/note-identity.ts');
const { NoteActions } = loadSource('ui/chat/note-actions.ts', {
  obsidian: {
    Notice,
    MarkdownView,
    Keymap: { isModEvent: (event) => (event.metaKey ? 'tab' : false) },
    getLinkpath: (linktext) => linktext.split('#')[0],
    Platform: { isWin: false },
  },
});

function setup(files = []) {
  const { logger, entries } = recordingLogger();
  const opened = [];
  const triggered = [];
  const app = {
    metadataCache: { getFirstLinkpathDest: (linkpath) => (files.includes(`${linkpath}.md`) ? { path: `${linkpath}.md` } : null) },
    vault: { adapter: {}, getFileByPath: (path) => (files.includes(path) ? { path } : null) },
    workspace: {
      openLinkText: async (...args) => { opened.push(args); },
      trigger: (...args) => triggered.push(args),
      getActiveViewOfType: () => null,
      getMostRecentLeaf: () => null,
      getLeavesOfType: () => [],
      rootSplit: {},
    },
  };
  const parent = {};
  const noteNames = new NoteNameIndex(() => files.filter((f) => /\.md$/i.test(f)), logger.forSource('chat-session'));
  const notes = new NoteActions({ log: (source) => logger.forSource(source), noteNames: () => noteNames }, { app: () => app, hoverParent: parent, hoverSource: 'copilot-chat' });
  return { notes, app, opened, triggered, entries, parent };
}

const link = (attrs) => new FakeElement('p').createEl('a', { cls: 'internal-link', text: 'x', attr: attrs });
const click = (target, extra = {}) => ({ target, button: 0, preventDefault() {}, ...extra });

test('note actions: a tool path that is gone shows the notice, logs at debug and opens nothing', () => {
  notices.length = 0;
  const { notes, opened, entries } = setup([]);
  notes.open(click(link({ 'data-href': 'Gone.md', 'data-tool-path': '' })));
  assert.deepEqual(notices, ['File not found: Gone.md']);
  assert.deepEqual(opened, []);
  const line = entries.find((e) => e.text.startsWith('Tool path not found'));
  assert.deepEqual([line.level, line.source], ['debug', 'chat-session']);
});

test('note actions: Cmd-click opens a new tab, a plain click the same tab', () => {
  const { notes, opened } = setup(['Plan.md']);
  const el = link({ 'data-href': 'Plan' });
  notes.open(click(el));
  notes.open(click(el, { metaKey: true }));
  assert.deepEqual(opened, [['Plan', '', false], ['Plan', '', 'tab']]);
});

test('note actions: a tool path that exists opens as its vault path', () => {
  const { notes, opened } = setup(['Projects/Plan.md']);
  notes.open(click(link({ 'data-href': 'Projects/Plan.md', 'data-tool-path': '' })));
  assert.deepEqual(opened, [['Projects/Plan.md', '', false]]);
});

test('note actions: a click outside a link does nothing and is not prevented', () => {
  const { notes, opened } = setup();
  let prevented = 0;
  notes.open(click(new FakeElement('div'), { preventDefault() { prevented++; } }));
  assert.equal(prevented, 0);
  assert.deepEqual(opened, []);
});

test('note actions: a hover triggers the page preview with the view as hover parent and the view type as source', () => {
  const { notes, triggered, parent } = setup();
  const el = link({ 'data-href': 'Plan#Agenda' });
  const event = click(el);
  notes.preview(event);
  assert.equal(triggered.length, 1);
  const [name, info] = triggered[0];
  assert.equal(name, 'hover-link');
  assert.deepEqual([info.event, info.source, info.hoverParent, info.targetEl, info.linktext, info.sourcePath], [event, 'copilot-chat', parent, el, 'Plan#Agenda', '']);
});

test('note actions: Insert without a note shows its notice', () => {
  notices.length = 0;
  const { notes } = setup();
  notes.insert('text');
  assert.deepEqual(notices, ['No document open. Please open a markdown file.']);
});

test('note actions: Insert writes at the cursor of the active note', () => {
  notices.length = 0;
  const { notes, app } = setup();
  const written = [];
  const view = Object.assign(new MarkdownView(), { editor: { getCursor: () => ({ line: 2, ch: 1 }), replaceRange: (text, at) => written.push([text, at]) } });
  app.workspace.getActiveViewOfType = () => view;
  notes.insert('hello');
  assert.deepEqual(written, [['\nhello\n', { line: 2, ch: 1 }]]);
  assert.deepEqual(notices, ['Content inserted into document']);
});

test('note actions: the resolver finds a link text through the metadata cache and a tool path through the vault files', () => {
  const { notes } = setup(['Plan.md', 'Projects/A.md']);
  const resolver = notes.resolver();
  assert.equal(resolver.resolveNote('Plan#Heading'), 'Plan.md');
  assert.equal(resolver.resolveNote('Missing'), null);
  assert.equal(resolver.vaultPathOf('Projects/A.md'), 'Projects/A.md');
  assert.equal(resolver.vaultPathOf('Nope.md'), null);
});
