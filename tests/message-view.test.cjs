// One message of the chat (chat-transcript-layout, design.md Decisions 2–4) on
// a fake DOM: the user's prompt, a reply's footer with its time and meta, and
// Copy and Insert as quiet icon buttons once the reply is complete.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { createDiv, createEl, createSpan, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

globalThis.createDiv = createDiv;
globalThis.createEl = createEl;
globalThis.createSpan = createSpan;
const { MessageView } = loadSource('ui/chat/message-view.ts');

function context(extra = {}) {
  const { logger } = recordingLogger();
  return {
    renderMarkdown: async (md, el) => { el.setText(md); },
    setIcon,
    log: logger.forSource('chat-session'),
    timers: fakeTimers(),
    now: () => 0,
    verbose: false,
    ...extra,
  };
}

function view(message, ctx = context(), View = MessageView) {
  const calls = { copy: [], insert: [] };
  const v = new View(message, ctx, {
    copy: (text) => calls.copy.push(text),
    insert: (text) => calls.insert.push(text),
  });
  return { v, el: v.el, calls };
}

const reply = (extra = {}) => ({ id: 'r', role: 'assistant', content: 'Hello', timestamp: 0, ...extra });
const footerChildren = (el) => el.find('copilot-message-footer').children;

test('message view: a finished reply has icon buttons Copy and Insert into note, no text, no mod-cta', () => {
  const { el, calls } = view(reply());
  const buttons = el.findAll('copilot-message-action-btn');
  assert.deepEqual(buttons.map((b) => b.icon), ['copy', 'file-input']);
  assert.deepEqual(buttons.map((b) => b.attributes['aria-label']), ['Copy', 'Insert into note']);
  for (const b of buttons) {
    assert.equal(b.tagName, 'BUTTON');
    assert.equal(b.textContent, '');
    assert.ok(b.classes.has('clickable-icon'));
    assert.equal(b.classes.has('mod-cta'), false);
  }
  buttons[0].click();
  buttons[1].click();
  assert.deepEqual(calls, { copy: ['Hello'], insert: ['Hello'] });
});

test('message view: a streaming reply has no Copy or Insert; finish() adds them', () => {
  const { v, el } = view(reply({ content: '', streaming: true }));
  assert.equal(el.findAll('copilot-message-action-btn').length, 0);
  v.finish(reply({ content: 'Done' }));
  assert.equal(el.findAll('copilot-message-action-btn').length, 2);
  assert.equal(el.classes.has('copilot-message-streaming'), false);
});

test('message view: a reply with only a notice has no Copy or Insert', () => {
  const { el } = view(reply({ content: '', items: [{ kind: 'notice', id: 'n', notice: 'cancelled', text: 'Cancelled', at: 0 }] }));
  assert.equal(el.findAll('copilot-message-action-btn').length, 0);
  assert.equal(el.find('copilot-message-actions'), null);
});

test('message view: a user message has the prompt, a footer with only the time, and no dot', () => {
  const { el } = view({ id: 'u', role: 'user', content: 'line 1\nline 2', timestamp: 0 });
  assert.equal(el.find('copilot-message-prompt').textContent, 'line 1\nline 2');
  assert.equal(el.find('copilot-message-content'), null);
  const children = footerChildren(el);
  assert.equal(children.length, 1);
  assert.ok(children[0].classes.has('copilot-message-time'));
  assert.equal(el.findAll('copilot-transcript-dot').length, 0);
  assert.equal(el.findAll('copilot-message-action-btn').length, 0);
});

test('message view: a reply\'s footer holds the actions, the time and the meta, in that order', () => {
  const { el } = view(reply({ turn: { status: 'completed', durationMs: 1200, inputTokens: 23_000, outputTokens: 280 } }));
  const kinds = footerChildren(el).map((c) => ['copilot-message-actions', 'copilot-message-time', 'copilot-message-meta'].find((k) => c.classes.has(k)));
  assert.deepEqual(kinds, ['copilot-message-actions', 'copilot-message-time', 'copilot-message-meta']);
  assert.equal(el.find('copilot-message-meta').textContent, '1.2 s · in 23k · out 280');
  assert.equal(el.find('copilot-message-timestamp'), null);
});

test('message view: the meta is empty without a turn, and finish() fills it', () => {
  const { v, el } = view(reply({ content: '', streaming: true }));
  assert.equal(el.find('copilot-message-meta').textContent, '');
  v.finish(reply({ turn: { status: 'completed', durationMs: 500 } }));
  assert.equal(el.find('copilot-message-meta').textContent, '0.5 s');
  // finish() again does not duplicate the actions.
  v.finish(reply());
  assert.equal(el.findAll('copilot-message-actions').length, 1);
});

// ── Wikilinks in the user's message (note-links, design.md Decision 4) ────────

const { fakeNotes } = require('./helpers/fake-notes.cjs');

const VAULT = ['Plan.md', 'Projects/Plan.md', 'Note.md'];
function userView(content, { notes = fakeNotes(VAULT), View } = {}) {
  const rec = recordingLogger();
  const ctx = context({ notes, log: rec.logger.forSource('chat-session') });
  if (!notes) delete ctx.notes;
  const { el } = view({ id: 'u1', role: 'user', content, timestamp: 0 }, ctx, View);
  return { prompt: el.find('copilot-message-prompt'), entries: rec.entries };
}
const links = (el) => el.querySelectorAll('a.internal-link');
const linkInfo = (a) => [a.getAttribute('data-href'), a.textContent, a.hasClass('is-unresolved')];

test('user message: a wikilink is Obsidian\'s link element; *this* stays literal', () => {
  const { prompt } = userView('See [[Plan]] and *this*');
  const found = links(prompt);
  assert.equal(found.length, 1);
  const a = found[0];
  assert.equal(a.tagName, 'A');
  assert.equal(a.getAttribute('data-href'), 'Plan');
  assert.equal(a.getAttribute('href'), 'Plan');
  assert.equal(a.getAttribute('target'), '_blank');
  assert.equal(a.getAttribute('rel'), 'noopener nofollow');
  assert.equal(a.textContent, 'Plan');
  assert.equal(a.hasClass('is-unresolved'), false);
  assert.equal(prompt.textContent, 'See Plan and *this*');
});

test('user message: an alias shows its alias; a heading shows "Note > Heading"', () => {
  assert.deepEqual(links(userView('Read [[Projects/Plan|the plan]]').prompt).map(linkInfo), [['Projects/Plan', 'the plan', false]]);
  assert.deepEqual(links(userView('[[Note#Heading]]').prompt).map(linkInfo), [['Note#Heading', 'Note > Heading', false]]);
});

test('user message: a link to a missing note gets is-unresolved', () => {
  assert.deepEqual(links(userView('Maybe [[Ideas]]').prompt).map(linkInfo), [['Ideas', 'Ideas', true]]);
});

test('user message: a wikilink in backticks and Markdown link syntax stay text', () => {
  const code = userView('Type `[[Plan]]` to link').prompt;
  assert.equal(links(code).length, 0);
  assert.equal(code.textContent, 'Type `[[Plan]]` to link');
  const md = userView('[x](Plan.md)').prompt;
  assert.equal(links(md).length, 0);
  assert.equal(md.textContent, '[x](Plan.md)');
});

test('user message: an embed is a link to its note, not an embed', () => {
  const { prompt } = userView('![[Plan]]');
  assert.deepEqual(links(prompt).map(linkInfo), [['Plan', 'Plan', false]]);
  assert.equal(prompt.querySelectorAll('.internal-embed').length, 0);
  assert.equal(prompt.textContent, 'Plan');
});

test('user message: without a resolver the prompt is plain textContent', () => {
  const { prompt } = userView('See [[Plan]]', { notes: null });
  assert.equal(links(prompt).length, 0);
  assert.equal(prompt.textContent, 'See [[Plan]]');
});

test('user message: a finder that throws falls back to plain text and logs at error without the message text', () => {
  const throwing = { findWikilinks: () => { throw new Error('boom'); } };
  const { MessageView: Throwing } = loadSource('ui/chat/message-view.ts', { '../../core/chat/note-links': throwing });
  const { prompt, entries } = userView('secret [[Plan]]', { View: Throwing });
  assert.equal(links(prompt).length, 0);
  assert.equal(prompt.textContent, 'secret [[Plan]]');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'error');
  assert.equal(entries[0].source, 'chat-session');
  assert.match(entries[0].text, /^Note links could not be found in a message/);
  assert.match(entries[0].text, /"message":"u1"/);
  assert.match(entries[0].text, /boom/);
  assert.doesNotMatch(entries[0].text, /secret/);
});

test('user prompt in a transcript (UserView): wikilinks are links, the rest plain; update() rebuilds', () => {
  const { UserView } = loadSource('ui/chat/renderers/simple.ts');
  const el = createDiv();
  const ctx = context({ notes: fakeNotes(VAULT) });
  const v = new UserView(el, { kind: 'user', id: 'p1', text: 'Do [[Plan]] *now*', at: 0 }, ctx);
  assert.deepEqual(links(el).map(linkInfo), [['Plan', 'Plan', false]]);
  assert.equal(el.textContent, 'Do Plan *now*');
  v.update({ kind: 'user', id: 'p1', text: 'Then [[Ideas]]', at: 0 });
  assert.deepEqual(links(el).map(linkInfo), [['Ideas', 'Ideas', true]]);
  assert.equal(el.textContent, 'Then Ideas');
});
