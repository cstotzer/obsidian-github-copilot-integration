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
  const calls = { copy: [], insert: [], edit: [], regenerate: [] };
  const v = new View(message, ctx, {
    copy: (text) => calls.copy.push(text),
    insert: (text) => calls.insert.push(text),
    edit: (m) => calls.edit.push(m),
    regenerate: (m) => calls.regenerate.push(m),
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
  assert.deepEqual(calls, { copy: ['Hello'], insert: ['Hello'], edit: [], regenerate: [] });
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

test('message view: a user message has the rendered prompt, a footer with Copy and the time, and no dot', async () => {
  const calls = [];
  const ctx = context({ renderMarkdown: async (md, el) => { calls.push(md); el.setText(md); } });
  const { el } = view({ id: 'u', role: 'user', content: 'line 1\nline 2', timestamp: 0 }, ctx);
  await flush();
  const prompt = el.find('copilot-message-prompt');
  assert.ok(prompt.classes.has('copilot-message-content'));
  assert.ok(prompt.classes.has('markdown-rendered'));
  assert.deepEqual(calls, ['line 1\nline 2']);
  const kinds = footerChildren(el).map((c) => ['copilot-message-actions', 'copilot-message-time'].find((k) => c.classes.has(k)));
  assert.deepEqual(kinds, ['copilot-message-actions', 'copilot-message-time']);
  assert.equal(el.findAll('copilot-transcript-dot').length, 0);
});

test('message view: Copy on a user message copies the typed text; there is no Insert', () => {
  const { el, calls } = view({ id: 'u', role: 'user', content: 'Use **bold** here', timestamp: 0 });
  const buttons = el.findAll('copilot-message-action-btn');
  assert.deepEqual(buttons.map((b) => b.attributes['aria-label']), ['Copy', 'Edit']);
  assert.equal(buttons[0].icon, 'copy');
  assert.ok(buttons[0].classes.has('clickable-icon'));
  buttons[0].click();
  assert.deepEqual(calls, { copy: ['Use **bold** here'], insert: [], edit: [], regenerate: [] });
});

// message-edit (task 5.1, design.md Decision 9): an Edit icon after Copy on every user message.
test('message view: a user message has an Edit icon (pencil, label "Edit") after Copy; a click edits that message', () => {
  const message = { id: 'u', role: 'user', content: 'My cat is called Miso', timestamp: 0 };
  const { el, calls } = view(message);
  const buttons = el.findAll('copilot-message-action-btn');
  assert.deepEqual(buttons.map((b) => b.attributes['aria-label']), ['Copy', 'Edit']);
  const edit = buttons[1];
  assert.equal(edit.icon, 'pencil');
  assert.ok(edit.classes.has('copilot-message-edit'));
  assert.ok(edit.classes.has('clickable-icon'));
  assert.ok(!buttons[0].classes.has('copilot-message-edit'));
  edit.click();
  assert.deepEqual(calls.edit, [message]);
  assert.deepEqual(calls.copy, []);
});

test('message view: a reply has no Edit icon, finished or not', () => {
  const { el } = view(reply());
  assert.equal(el.findAll('copilot-message-edit').length, 0);
  const { v, el: streaming } = view(reply({ content: '', streaming: true }));
  v.finish(reply());
  assert.equal(streaming.findAll('copilot-message-edit').length, 0);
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

// ── The user's message as Markdown (user-message-markdown) ──────────────────

const { fakeNotes } = require('./helpers/fake-notes.cjs');

const flush = () => new Promise((resolve) => setImmediate(resolve));
const VAULT = ['Plan.md', 'Projects/Plan.md', 'Note.md'];
/** A fake MarkdownRenderer: draws each [[link]] (not an embed) as Obsidian's a.internal-link. */
async function fakeRender(md, el) {
  el.setText(md.replace(/!?\[\[[^\]]+\]\]/g, ''));
  for (const m of md.matchAll(/(?<!!)\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
    el.createEl('a', { cls: 'internal-link', text: m[1], attr: { 'data-href': m[1], href: m[1] } });
  }
}
async function userView(content, { notes = fakeNotes(VAULT), View, fail = false } = {}) {
  const rec = recordingLogger();
  const ctx = context({
    notes,
    log: rec.logger.forSource('chat-session'),
    renderMarkdown: fail ? async () => { throw new Error('render boom'); } : fakeRender,
  });
  if (!notes) delete ctx.notes;
  const { el } = view({ id: 'u1', role: 'user', content, timestamp: 0 }, ctx, View);
  await flush();
  return { prompt: el.find('copilot-message-prompt'), entries: rec.entries };
}
const links = (el) => el.querySelectorAll('a.internal-link');
const linkInfo = (a) => [a.getAttribute('data-href'), a.textContent, a.hasClass('is-unresolved')];

test('user message: rendered links to missing notes get is-unresolved', async () => {
  const { prompt, entries } = await userView('See [[Plan]] and [[Ideas]]');
  assert.deepEqual(links(prompt).map(linkInfo), [['Plan', 'Plan', false], ['Ideas', 'Ideas', true]]);
  assert.equal(entries.length, 0);
});

test('user message: a failed render shows the typed text with wikilinks as links; *this* stays literal', async () => {
  const { prompt, entries } = await userView('See [[Plan]] and *this*', { fail: true });
  assert.deepEqual(links(prompt).map(linkInfo), [['Plan', 'Plan', false]]);
  assert.equal(prompt.textContent, 'See Plan and *this*');
  assert.ok(prompt.classes.has('copilot-md-plain'));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'warn');
});

test('user message fallback: an alias shows its alias; a heading shows "Note > Heading"', async () => {
  assert.deepEqual(links((await userView('Read [[Projects/Plan|the plan]]', { fail: true })).prompt).map(linkInfo), [['Projects/Plan', 'the plan', false]]);
  assert.deepEqual(links((await userView('[[Note#Heading]]', { fail: true })).prompt).map(linkInfo), [['Note#Heading', 'Note > Heading', false]]);
});

test('user message fallback: a wikilink in backticks and Markdown link syntax stay text; an embed is a link', async () => {
  const code = (await userView('Type `[[Plan]]` to link', { fail: true })).prompt;
  assert.equal(links(code).length, 0);
  assert.equal(code.textContent, 'Type `[[Plan]]` to link');
  const md = (await userView('[x](Plan.md)', { fail: true })).prompt;
  assert.equal(md.textContent, '[x](Plan.md)');
  const embed = (await userView('![[Plan]]', { fail: true })).prompt;
  assert.deepEqual(links(embed).map(linkInfo), [['Plan', 'Plan', false]]);
});

test('user message fallback: without a resolver the text is plain', async () => {
  const { prompt } = await userView('See [[Plan]]', { notes: null, fail: true });
  assert.equal(links(prompt).length, 0);
  assert.equal(prompt.textContent, 'See [[Plan]]');
});

test('user message fallback: a finder that throws too shows plain text and logs without the message text', async () => {
  const throwing = { findWikilinks: () => { throw new Error('boom'); } };
  const { MessageView: Throwing } = loadSource('ui/chat/message-view.ts', { '../../core/chat/note-links': throwing });
  const { prompt, entries } = await userView('secret [[Plan]]', { View: Throwing, fail: true });
  assert.equal(links(prompt).length, 0);
  assert.equal(prompt.textContent, 'secret [[Plan]]');
  assert.deepEqual(entries.map((e) => [e.level, e.source]), [['error', 'chat-session'], ['warn', 'chat-session']]);
  assert.match(entries[0].text, /^Note links could not be found in a message/);
  for (const e of entries) {
    assert.match(e.text, /"message":"u1"/);
    assert.doesNotMatch(e.text, /secret/);
  }
});

test('user prompt in a transcript (UserView): rendered as Markdown; update() renders again', async () => {
  const { UserView } = loadSource('ui/chat/renderers/simple.ts');
  const el = createDiv();
  const calls = [];
  const ctx = context({ notes: fakeNotes(VAULT), renderMarkdown: async (md, target) => { calls.push(md); await fakeRender(md, target); } });
  const v = new UserView(el, { kind: 'user', id: 'p1', text: 'Do [[Plan]] *now*', at: 0 }, ctx);
  await flush();
  assert.deepEqual(links(el).map(linkInfo), [['Plan', 'Plan', false]]);
  assert.ok(el.classes.has('markdown-rendered'));
  v.update({ kind: 'user', id: 'p1', text: 'Then [[Ideas]]', at: 0 });
  await flush();
  assert.deepEqual(calls, ['Do [[Plan]] *now*', 'Then [[Ideas]]']);
  assert.deepEqual(links(el).map(linkInfo), [['Ideas', 'Ideas', true]]);
});

// message-regenerate (task 4.1, design.md Decision 1): a Regenerate icon on the last reply.
test('message view: setRegenerate(true) adds Regenerate (refresh-cw) after Copy and Insert; a click regenerates that reply', () => {
  const message = reply();
  const { v, el, calls } = view(message);
  assert.equal(el.findAll('copilot-message-regenerate').length, 0, 'not offered by default');
  v.setRegenerate(true);
  const buttons = el.findAll('copilot-message-action-btn');
  assert.deepEqual(buttons.map((b) => b.attributes['aria-label']), ['Copy', 'Insert into note', 'Regenerate']);
  const regenerate = buttons[2];
  assert.equal(regenerate.icon, 'refresh-cw');
  assert.ok(regenerate.classes.has('copilot-message-regenerate'));
  assert.ok(regenerate.classes.has('clickable-icon'));
  regenerate.click();
  assert.deepEqual(calls.regenerate, [message]);
  assert.deepEqual(calls.copy, []);
});

test('message view: setRegenerate twice adds one icon; setRegenerate(false) removes it again, and a user message never offers it', () => {
  const { v, el } = view(reply());
  v.setRegenerate(true);
  v.setRegenerate(true);
  assert.equal(el.findAll('copilot-message-regenerate').length, 1);
  v.setRegenerate(false);
  assert.equal(el.findAll('copilot-message-regenerate').length, 0);
  assert.deepEqual(el.findAll('copilot-message-action-btn').map((b) => b.attributes['aria-label']), ['Copy', 'Insert into note']);
  const user = view({ id: 'u', role: 'user', content: 'hi', timestamp: 0 });
  user.v.setRegenerate(true);
  assert.equal(user.el.findAll('copilot-message-regenerate').length, 0);
});

test('message view: a reply without text offers Regenerate as its only icon, and none again when it is taken away', () => {
  const { v, el } = view(reply({ content: '', items: [{ kind: 'notice', id: 'n', notice: 'cancelled', text: 'Cancelled', at: 0 }] }));
  v.setRegenerate(true);
  assert.deepEqual(el.findAll('copilot-message-action-btn').map((b) => b.attributes['aria-label']), ['Regenerate']);
  assert.ok(el.find('copilot-message-actions'));
  v.setRegenerate(false);
  assert.equal(el.findAll('copilot-message-action-btn').length, 0);
  assert.equal(el.find('copilot-message-actions'), null);
});

test('message view: a streaming reply never offers Regenerate; after finish() the view asks again', () => {
  const { v, el } = view(reply({ content: '', streaming: true }));
  v.setRegenerate(true);
  assert.equal(el.findAll('copilot-message-regenerate').length, 0);
  v.finish(reply());
  v.setRegenerate(true);
  assert.equal(el.findAll('copilot-message-regenerate').length, 1);
  v.finish(reply());
  assert.equal(el.findAll('copilot-message-regenerate').length, 0, 'finish rebuilds the icons without it');
});

// ── context-items (task 4.4): the label line under a sent user message ──

const userMessage = (extra = {}) => ({ id: 'u', role: 'user', content: 'Explain this', timestamp: 0, ...extra });
const labelOf = (extra = {}) => ({ kind: 'note', name: 'Plan', path: 'Projects/Plan.md', delivery: 'inline', ...extra });
const lineOf = (el) => el.find('copilot-message-context');
const chipsIn = (el) => el.findAll('copilot-message-context-label');

test('message view: a user message with two labels shows them on the footer line, before the time', () => {
  const { el } = view(userMessage({ context: [labelOf(), labelOf({ kind: 'selection', name: 'Ideas', path: 'Ideas.md', lines: [10, 14] })] }));
  const line = lineOf(el);
  assert.ok(line, 'the label line');
  const chips = chipsIn(el);
  assert.equal(chips.length, 2);
  assert.equal(chips[0].findAll('internal-link')[0].textContent, 'Plan');
  assert.equal(chips[1].findAll('internal-link')[0].textContent, 'Ideas');
  assert.ok(chips[1].textContent.endsWith('Ideas · lines 10-14'), 'the lines follow the link as text');
  assert.ok(chips[1].classes.has('is-selection'));
  assert.deepEqual(chips.map((c) => c.find('copilot-message-context-icon').icon), ['file-text', 'text-select']);
  const footer = el.find('copilot-message-footer');
  const kids = footer.children.map((c) => c.className);
  assert.equal(kids[0], 'copilot-message-context', 'first in the footer');
  assert.ok(kids.indexOf('copilot-message-context') < kids.indexOf('copilot-message-time'), 'before the time');
});

test('message view: a label is a note link to its path, so a click opens the note', () => {
  const { el } = view(userMessage({ context: [labelOf()] }));
  const link = chipsIn(el)[0].find('internal-link');
  assert.equal(link.getAttribute('data-href'), 'Projects/Plan');
  assert.equal(link.getAttribute('data-note-path'), 'Projects/Plan.md');
});

test('message view: with a resolver a label is the shortest unique name, unresolved when the note is gone, lines as text (note-link-display)', () => {
  const notes = fakeNotes(['Projects/Ideas.md', 'A/Twin.md', 'B/Twin.md']);
  const labels = [labelOf({ name: 'Ideas', path: 'Projects/Ideas.md', kind: 'selection', lines: [3, 8] }), labelOf({ name: 'Twin', path: 'A/Twin.md' }), labelOf({ name: 'Twin', path: 'B/Twin.md' }), labelOf({ name: 'Gone', path: 'Gone.md' })];
  const { el } = view(userMessage({ context: labels }), context({ notes }));
  const chips = chipsIn(el);
  const links = chips.map((c) => c.find('internal-link'));
  assert.deepEqual(links.map((a) => [a.textContent, a.getAttribute('data-href'), a.hasClass('is-unresolved')]), [
    ['Ideas', 'Projects/Ideas', false], ['A/Twin', 'A/Twin', false], ['B/Twin', 'B/Twin', false], ['Gone', 'Gone', true],
  ]);
  assert.ok(chips[0].textContent.endsWith('Ideas · lines 3-8'));
});

test('message view: the delivery shows as an icon with a tooltip; inline shows none', () => {
  const { el } = view(userMessage({ context: [labelOf(), labelOf({ delivery: 'reference' }), labelOf({ delivery: 'unchanged' }), labelOf({ delivery: 'left-out' })] }));
  const marks = el.findAll('copilot-message-context-delivery');
  assert.deepEqual(marks.map((m) => m.getAttribute('aria-label')), ['Sent as a reference', 'Unchanged, not sent again', 'Left out: too large']);
  assert.equal(chipsIn(el)[0].findAll('copilot-message-context-delivery').length, 0);
});

test('message view: a reply, a message without labels and one with an empty list show no label line', () => {
  assert.equal(lineOf(view(reply({ context: [labelOf()] })).el), null);
  assert.equal(lineOf(view(userMessage()).el), null);
  assert.equal(lineOf(view(userMessage({ context: [] })).el), null);
});

test('message view: setContext puts the line in place once the labels are known, replaces it and removes it', () => {
  const { v, el } = view(userMessage());
  assert.equal(lineOf(el), null);
  v.setContext([labelOf()]);
  assert.equal(chipsIn(el).length, 1);
  v.setContext([labelOf(), labelOf({ name: 'Ideas' })]);
  assert.equal(el.findAll('copilot-message-context').length, 1, 'one line, replaced');
  assert.equal(chipsIn(el).length, 2);
  assert.ok(el.find('copilot-message-prompt'), 'the text is not rendered again');
  v.setContext(undefined);
  assert.equal(lineOf(el), null);
});

test('message view: the "+N" control counts the labels that do not fit and "show" expands the line', () => {
  const { v, el } = view(userMessage({ context: [labelOf(), labelOf({ name: 'Ideas' }), labelOf({ name: 'Journal' })] }));
  const labelsEl = el.find('copilot-message-context-labels');
  const more = el.find('copilot-message-context-more');
  assert.ok(more.classes.has('is-hidden'), 'everything fits: no control');
  // The layout: a 100 px line, three 40 px labels; the third one is cut off.
  labelsEl.clientWidth = 100;
  labelsEl.children.forEach((chip, i) => { chip.offsetLeft = i * 44; chip.offsetWidth = 40; });
  v.layoutContext();
  assert.equal(more.classes.has('is-hidden'), false);
  assert.equal(more.textContent, '+1');
  assert.equal(more.getAttribute('aria-label'), 'Show 1 more');
  more.click();
  assert.ok(lineOf(el).classes.has('is-expanded'), 'every label shows');
  assert.equal(more.textContent, 'Show less');
  v.layoutContext();
  assert.ok(lineOf(el).classes.has('is-expanded'), 'a resize does not collapse it');
  more.click();
  assert.equal(lineOf(el).classes.has('is-expanded'), false);
  assert.equal(more.textContent, '+1');
  // The pane gets wider: all fit, the control goes.
  labelsEl.clientWidth = 300;
  v.layoutContext();
  assert.ok(more.classes.has('is-hidden'));
});

test('baseline (note-link-replies): Copy and Insert pass a reply\'s content unchanged, a vault path included', () => {
  const { el, calls } = view(reply({ content: 'see Projects/Plan.md and `Projects/Plan.md`' }));
  const [copy, insert] = el.findAll('copilot-message-action-btn');
  copy.click();
  insert.click();
  assert.deepEqual(calls.copy, ['see Projects/Plan.md and `Projects/Plan.md`']);
  assert.deepEqual(calls.insert, ['see Projects/Plan.md and `Projects/Plan.md`']);
});
