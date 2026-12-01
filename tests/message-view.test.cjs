// One message of the chat (chat-transcript-layout, design.md Decisions 2–4) on
// a fake DOM: the user's prompt, a reply's footer with its time and meta, and
// Copy and Insert as quiet icon buttons once the reply is complete.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { createDiv, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

globalThis.createDiv = createDiv;
const { MessageView } = loadSource('ui/chat/message-view.ts');

function context() {
  const { logger } = recordingLogger();
  return {
    renderMarkdown: async (md, el) => { el.setText(md); },
    setIcon,
    log: logger.forSource('chat-session'),
    timers: fakeTimers(),
    now: () => 0,
    verbose: false,
  };
}

function view(message) {
  const calls = { copy: [], insert: [] };
  const v = new MessageView(message, context(), {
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
