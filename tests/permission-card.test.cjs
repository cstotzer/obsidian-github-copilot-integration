// The approval card's renderer (tool-permissions, design.md Decisions 7 and 8)
// on a fake DOM: sections, buttons per scope, answers, keyboard, focus, the
// one-line outcome, and the render failure that denies the request.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { PermissionView, outcomeText } = loadSource('ui/chat/renderers/permission.ts');
const { TranscriptView } = loadSource('ui/chat/transcript-view.ts');
const { RENDER_ERROR_TEXT } = loadSource('ui/chat/keyed-list.ts');

function context({ busy = false, setIconImpl = setIcon, host = true } = {}) {
  const { logger, entries } = recordingLogger();
  const answers = [];
  const timers = fakeTimers();
  const ctx = {
    renderMarkdown: async () => {},
    setIcon: setIconImpl,
    log: logger.forSource('chat-session'),
    timers,
    now: () => 0,
    verbose: false,
    ...(host ? {
      permissions: {
        answer: (requestId, answer) => answers.push([requestId, answer]),
        chatInputBusy: () => busy,
        log: logger.forSource('tool-permissions'),
      },
    } : {}),
  };
  return { ctx, answers, entries, timers };
}

const item = (extra = {}) => ({
  kind: 'permission', id: 'r1', toolCallId: 'c1', state: 'open', requestKind: 'url', toolName: 'web_fetch',
  mainArg: 'https://example.com', argsText: '{\n  "url": "https://example.com"\n}', reason: 'Fetch the page title',
  sessionScopeLabel: 'example.com', openedAt: 0, ...extra,
});

function mount(value, opts) {
  const c = context(opts);
  const el = new FakeElement();
  FakeElement.focused = null;
  const view = new PermissionView(el, value, c.ctx);
  return { ...c, el, view, card: el.find('copilot-permission-card') };
}

const buttons = (el) => el.all().filter((e) => e.tagName === 'BUTTON' && e.classes.has('copilot-permission-button'));
const button = (el, label) => buttons(el).find((b) => b.ownText.startsWith(label));
const key = (target, k, extra = {}) => {
  let stopped = false;
  let prevented = false;
  return { event: { key: k, target, stopPropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; }, ...extra }, stopped: () => stopped, prevented: () => prevented };
};
const press = (card, target, k) => {
  const e = key(target, k);
  for (const fn of card.listeners.keydown ?? []) fn(e.event);
  return e;
};

test('open card: header with title, server tag and read-only label; main argument; reason; collapsed arguments', () => {
  const { el } = mount(item({ requestKind: 'mcp', toolName: 'time-now', toolTitle: 'now', mcpServer: 'time', readOnlyHint: true, sessionScopeLabel: 'now on time' }));
  assert.equal(el.find('copilot-permission-title').textContent, 'Allow now?');
  assert.equal(el.find('copilot-permission-name').textContent, 'time-now');
  assert.equal(el.find('copilot-permission-server').textContent, 'time');
  assert.equal(el.find('copilot-permission-readonly').textContent, 'read-only (server says)');
  assert.equal(el.find('copilot-permission-main').textContent, 'https://example.com');
  assert.equal(el.find('copilot-permission-reason').textContent, 'Fetch the page title');
  assert.equal(el.find('copilot-permission-args-text'), null, 'arguments start collapsed');
  el.find('copilot-permission-args-toggle').click();
  assert.equal(el.find('copilot-permission-args-text').textContent, '{\n  "url": "https://example.com"\n}');
  assert.ok(el.find('copilot-transcript-dot').classes.has('is-attention'));
});

test('open card: without a read-only flag or server, no tag and no label', () => {
  const { el } = mount(item());
  assert.equal(el.find('copilot-permission-title').textContent, 'Allow web_fetch?');
  assert.equal(el.find('copilot-permission-server'), null);
  assert.equal(el.find('copilot-permission-readonly'), null);
});

test('buttons per scope: the session button for url, mcp and sub-agent start; none for a write', () => {
  for (const [value, label] of [
    [item(), 'example.com'],
    [item({ requestKind: 'mcp', sessionScopeLabel: 'get_time on time' }), 'get_time on time'],
    [item({ requestKind: 'hook', toolName: 'task', sessionScopeLabel: 'sub-agents' }), 'sub-agents'],
  ]) {
    const { el } = mount(value);
    assert.deepEqual(buttons(el).map((b) => b.ownText), ['Allow once', `Allow for this session · ${label}`, 'Deny']);
  }
  const { el } = mount(item({ requestKind: 'custom-tool', toolName: 'write_note', sessionScopeLabel: undefined }));
  assert.deepEqual(buttons(el).map((b) => b.ownText), ['Allow once', 'Deny']);
});

test('buttons: Allow once is the call to action, and every button has an accessible name', () => {
  const { el } = mount(item());
  assert.ok(button(el, 'Allow once').classes.has('mod-cta'));
  assert.equal(button(el, 'Deny').classes.has('mod-cta'), false);
  for (const b of buttons(el)) assert.ok(b.getAttribute('aria-label'));
});

test('answers: Allow once, Allow for this session, Deny with and without a comment', () => {
  let m = mount(item());
  button(m.el, 'Allow once').click();
  assert.deepEqual(m.answers, [['r1', { type: 'allow-once' }]]);

  m = mount(item());
  button(m.el, 'Allow for this session').click();
  assert.deepEqual(m.answers, [['r1', { type: 'allow-session' }]]);

  m = mount(item());
  m.el.find('copilot-permission-comment').value = '  use the note instead ';
  button(m.el, 'Deny').click();
  assert.deepEqual(m.answers, [['r1', { type: 'deny', comment: 'use the note instead' }]]);

  m = mount(item());
  button(m.el, 'Deny').click();
  assert.deepEqual(m.answers, [['r1', { type: 'deny' }]]);
});

test('answers: a card answers once; the buttons are disabled after the first answer', () => {
  const m = mount(item());
  button(m.el, 'Allow once').click();
  button(m.el, 'Deny').click();
  assert.equal(m.answers.length, 1);
  assert.ok(buttons(m.el).every((b) => b.disabled));
});

test('keyboard: Enter allows once, Escape denies, and Escape does not reach the chat input (no turn cancel)', () => {
  let m = mount(item());
  press(m.card, m.card, 'Enter');
  assert.deepEqual(m.answers, [['r1', { type: 'allow-once' }]]);

  m = mount(item());
  const esc = press(m.card, m.card, 'Escape');
  assert.deepEqual(m.answers, [['r1', { type: 'deny' }]]);
  assert.ok(esc.stopped(), 'Escape stops here, so the chat input\'s handler (turn cancel) never sees it');
  assert.ok(esc.prevented());
});

test('keyboard: Enter in the comment field denies with the comment; Escape there clears it', () => {
  let m = mount(item());
  const field = m.el.find('copilot-permission-comment');
  field.value = 'not needed';
  press(m.card, field, 'Escape');
  assert.equal(field.value, '');
  assert.deepEqual(m.answers, []);

  m = mount(item());
  const field2 = m.el.find('copilot-permission-comment');
  field2.value = 'not needed';
  press(m.card, field2, 'Enter');
  assert.deepEqual(m.answers, [['r1', { type: 'deny', comment: 'not needed' }]]);
});

test('keyboard: Enter on a button is left to the button', () => {
  const m = mount(item());
  press(m.card, button(m.el, 'Deny'), 'Enter');
  assert.deepEqual(m.answers, []);
});

test('focus: the card is focusable and takes the focus, unless the chat input is focused and holds text', () => {
  const m = mount(item());
  assert.equal(m.card.getAttribute('tabindex'), '0');
  assert.equal(FakeElement.focused, m.card);
  mount(item(), { busy: true });
  assert.equal(FakeElement.focused, null);
});

test('the detail section exists and is empty', () => {
  const { el } = mount(item());
  const detail = el.find('copilot-permission-detail');
  assert.ok(detail);
  assert.equal(detail.children.length, 0);
  assert.equal(detail.textContent, '');
});

test('one line after the answer, with the outcome and the tool, in the words of its block (tool-block-outcomes)', () => {
  const cases = [
    [{ state: 'allowed-once' }, 'Allowed once: web_fetch https://example.com', 'is-succeeded'],
    [{ state: 'allowed-session' }, 'Allowed for this session (example.com): web_fetch', 'is-succeeded'],
    [{ state: 'allowed-by-session' }, 'Allowed by session approval (example.com): web_fetch', 'is-succeeded'],
    [{ state: 'denied-user', comment: 'use the note instead' }, 'Denied by you: web_fetch: “use the note instead”', 'is-denied'],
    [{ state: 'denied-user' }, 'Denied by you: web_fetch', 'is-denied'],
    [{ state: 'denied-stopped' }, 'Cancelled: web_fetch', 'is-stopped'],
    [{ state: 'denied-closed' }, 'Cancelled: web_fetch (the chat was closed)', 'is-stopped'],
    [{ state: 'denied-left' }, 'Cancelled: web_fetch (you left the conversation)', 'is-stopped'],
    [{ state: 'denied-error' }, 'Failed: web_fetch (card could not be shown)', 'is-failed'],
  ];
  for (const [extra, text, marker] of cases) {
    const { el } = mount(item(extra));
    assert.equal(el.find('copilot-permission-card'), null, `${extra.state}: no card`);
    assert.equal(el.find('copilot-permission-outcome').textContent, text);
    assert.ok(el.find('copilot-transcript-dot').classes.has(marker), `${extra.state}: ${marker}`);
    assert.equal(outcomeText(item(extra)), text);
  }
});

test('a saved line without its main argument still names the tool', () => {
  const { el } = mount(item({ state: 'allowed-once', mainArg: undefined, argsText: undefined, reason: undefined }));
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: web_fetch');
});

test('update: an open card that gets answered shrinks to its line', () => {
  const m = mount(item());
  m.view.update(item({ state: 'allowed-once', resolvedAt: 5 }));
  assert.equal(m.el.find('copilot-permission-card'), null);
  assert.equal(m.el.find('copilot-permission-outcome').textContent, 'Allowed once: web_fetch https://example.com');
});

test('render failure: denies with render-failed, shows the error line and logs an error from tool-permissions', () => {
  const m = mount(item(), { setIconImpl: () => { throw new Error('icons broken'); } });
  assert.deepEqual(m.answers, [], 'the answer waits until the render has returned');
  m.timers.advance(0);
  assert.deepEqual(m.answers, [['r1', { type: 'deny', reason: 'render-failed' }]]);
  assert.equal(m.el.findText(RENDER_ERROR_TEXT).length, 1);
  assert.ok(m.el.find('copilot-transcript-dot').classes.has('is-failed'));
  const errors = m.entries.filter((e) => e.level === 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].source, 'tool-permissions');
  assert.match(errors[0].text, /The approval card could not be shown, denied/);
  assert.match(errors[0].text, /icons broken/);
});

test('render failure: a resolved card that fails to render does not answer again', () => {
  const m = mount(item({ state: 'allowed-once' }), { setIconImpl: () => { throw new Error('icons broken'); } });
  m.timers.advance(0);
  assert.deepEqual(m.answers, []);
  assert.equal(m.el.findText(RENDER_ERROR_TEXT).length, 1);
});

test('without a permission host (a saved reply) the card renders and its buttons do nothing', () => {
  const m = mount(item(), { host: false });
  button(m.el, 'Allow once').click();
  assert.ok(m.el.find('copilot-permission-card'));
});

test('transcript view: a permission item renders as a card below its tool block', () => {
  const { ctx } = context();
  const container = new FakeElement();
  new TranscriptView(container, ctx).render([
    { kind: 'tool', id: 'c1', name: 'web_fetch', status: 'running', summary: 'web_fetch', startedAt: 0 },
    item(),
  ]);
  assert.equal(container.children.length, 2);
  assert.ok(container.children[1].find('copilot-permission-card'));
});

test('transcript view: a folded run keeps its resolved cards inside, and an open card stays visible', () => {
  const { ctx } = context();
  const container = new FakeElement();
  const call = (id) => ({ kind: 'tool', id, name: 'time-now', mcpServer: 'time', status: 'succeeded', summary: 'now', startedAt: 0, endedAt: 1 });
  new TranscriptView(container, ctx).render([
    call('c1'), item({ id: 'r1', toolCallId: 'c1', state: 'allowed-once' }), call('c2'), item({ id: 'r2', toolCallId: 'c2' }),
  ]);
  assert.equal(container.children.length, 2);
  assert.equal(container.children[0].find('copilot-transcript-summary').textContent, '× 2');
  assert.ok(container.children[1].find('copilot-permission-card'));
});

// ── A card from a sub-agent names it (vault-write-tools, task 4.1) ──

test('sub-agent: the open card\'s header and the one line name the sub-agent', () => {
  const extra = { requestKind: 'custom-tool', toolName: 'vault_edit_note', mainArg: 'VT/Plan.md', sessionScopeLabel: undefined, subagentLabel: 'general: Tidy notes' };
  const { el } = mount(item(extra));
  assert.equal(el.find('copilot-permission-subagent').textContent, '· from sub-agent general: Tidy notes');
  assert.match(el.find('copilot-permission-header').textContent, /^Allow vault_edit_note\?· from sub-agent general: Tidy notes$/);
  const { el: line } = mount(item({ ...extra, state: 'allowed-once' }));
  assert.equal(line.find('copilot-permission-outcome').textContent, 'Allowed once: vault_edit_note VT/Plan · from sub-agent general: Tidy notes');
  const { el: denied } = mount(item({ ...extra, state: 'denied-closed', mainArg: undefined }));
  assert.equal(denied.find('copilot-permission-outcome').textContent, 'Cancelled: vault_edit_note (the chat was closed) · from sub-agent general: Tidy notes');
  const { el: byYou } = mount(item({ ...extra, state: 'denied-user', comment: 'keep it', mainArg: undefined }));
  assert.equal(byYou.find('copilot-permission-outcome').textContent, 'Denied by you: vault_edit_note: “keep it” · from sub-agent general: Tidy notes');
});

test('sub-agent: a main-agent card names none', () => {
  const { el } = mount(item());
  assert.equal(el.find('copilot-permission-subagent'), null);
  assert.ok(!outcomeText(item({ state: 'allowed-once' })).includes('sub-agent'));
});

test('a saved card line from an earlier version shows with the new words (its saved state is unchanged)', () => {
  // As readSavedItems gives it back: one line, no arguments; the state as an earlier version saved it.
  const saved = { kind: 'permission', id: 'r9', toolCallId: 'c9', state: 'denied-stopped', requestKind: 'custom-tool', toolName: 'vault_edit_note', openedAt: 1, resolvedAt: 2 };
  const { el } = mount(saved);
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Cancelled: vault_edit_note');
  assert.ok(el.find('copilot-transcript-dot').classes.has('is-stopped'));
});

// ── vault-undo baseline (task 1.1): an applied write's line is text only ──

test('baseline: the line of an allowed-once vault write has its text and no buttons', () => {
  const write = { requestKind: 'custom-tool', toolName: 'vault_edit_note', mainArg: 'VT/Plan.md', sessionScopeLabel: undefined, state: 'allowed-once' };
  const { el } = mount(item(write));
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: vault_edit_note VT/Plan');
  assert.equal(el.all().filter((e) => e.tagName === 'BUTTON').length, 0);
});

// ── turn-review: the card has no Undo any more ──

test('turn-review: an applied write\'s line has no Undo button and no "Undone"; the changes are accepted or declined in Changed notes', () => {
  const write = { requestKind: 'custom-tool', toolName: 'vault_edit_note', mainArg: 'VT/Plan.md', sessionScopeLabel: undefined, state: 'allowed-once' };
  const { el } = mount(item(write));
  assert.equal(el.find('copilot-permission-undo'), null);
  assert.equal(el.find('copilot-permission-undone'), null);
  assert.ok(!el.textContent.includes('Undone'));
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: vault_edit_note VT/Plan');
});

// ── A vault tool's card names its note (note-link-display, Decision 4) ───────

const { fakeNotes } = require('./helpers/fake-notes.cjs');
globalThis.createEl = require('./helpers/fake-dom.cjs').createEl;

const readItem = (extra = {}) => item({ requestKind: 'custom-tool', toolName: 'vault_read_note', mainArg: 'Projects/Plan.md', argsText: '{\n  "path": "Projects/Plan.md"\n}', sessionScopeLabel: undefined, ...extra });
function cardWith(value, paths, state) {
  const c = context();
  if (paths) c.ctx.notes = fakeNotes(paths);
  const el = new FakeElement();
  new PermissionView(el, { ...value, ...(state ? { state } : {}) }, c.ctx);
  return el;
}

test('a read card with its note: the main line is the note link (label, no .md), unresolved when the note is missing', () => {
  const el = cardWith(readItem({ mainArgNote: 'Projects/Plan.md' }), ['Projects/Plan.md']);
  const main = el.find('copilot-permission-main');
  const [a] = main.querySelectorAll('a.internal-link');
  assert.equal(main.textContent, 'Plan');
  assert.equal(a.getAttribute('data-href'), 'Projects/Plan');
  assert.equal(a.getAttribute('data-note-path'), 'Projects/Plan.md');
  assert.equal(a.hasClass('is-unresolved'), false);
  const missing = cardWith(readItem({ mainArgNote: 'Projects/Gone.md' }), ['Projects/Plan.md']);
  assert.ok(missing.find('copilot-permission-main').querySelector('a').hasClass('is-unresolved'));
});

test('same-named notes: each card shows its folder part', () => {
  const paths = ['A/Twin.md', 'B/Twin.md'];
  assert.equal(cardWith(readItem({ mainArgNote: 'A/Twin.md', mainArg: 'A/Twin.md' }), paths).find('copilot-permission-main').textContent, 'A/Twin');
  assert.equal(cardWith(readItem({ mainArgNote: 'B/Twin.md', mainArg: 'B/Twin.md' }), paths).find('copilot-permission-main').textContent, 'B/Twin');
});

test('the answered line ends with the note link; the Arguments section keeps the path as sent', () => {
  const el = cardWith(readItem({ mainArgNote: 'Projects/Plan.md' }), ['Projects/Plan.md'], 'allowed-once');
  const line = el.find('copilot-permission-outcome');
  assert.equal(line.textContent, 'Allowed once: vault_read_note Plan');
  const [a] = line.querySelectorAll('a.internal-link');
  assert.equal(a.getAttribute('data-note-path'), 'Projects/Plan.md');
  const open = cardWith(readItem({ mainArgNote: 'Projects/Plan.md' }), ['Projects/Plan.md']);
  open.find('copilot-permission-args-toggle').click();
  assert.equal(open.find('copilot-permission-args-text').textContent, '{\n  "path": "Projects/Plan.md"\n}');
});

test('a sub-agent\'s answered line keeps its ending after the link', () => {
  const el = cardWith(readItem({ mainArgNote: 'Projects/Plan.md', subagentLabel: 'general' }), ['Projects/Plan.md'], 'allowed-once');
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: vault_read_note Plan · from sub-agent general');
});

test('without a note: a vault tool\'s argument shows without .md as text, no link, on the card and the answered line', () => {
  for (const mainArg of ['Projects/Plan.md', 'Projects/Plan.MD', '[[Missing]]', 'Outside/Plan.md']) {
    const shown = mainArg.replace(/\.md$/i, '');
    const el = cardWith(readItem({ mainArg }), ['Projects/Plan.md']);
    assert.equal(el.find('copilot-permission-main').textContent, shown, mainArg);
    assert.equal(el.querySelectorAll('a').length, 0, mainArg);
    const line = cardWith(readItem({ mainArg }), ['Projects/Plan.md'], 'allowed-once');
    assert.equal(line.find('copilot-permission-outcome').textContent, `Allowed once: vault_read_note ${shown}`, mainArg);
    assert.equal(line.querySelectorAll('a').length, 0, mainArg);
  }
});

test('a URL card and a saved line are unchanged', () => {
  const url = cardWith(item({ mainArg: 'https://example.com/a.md' }), ['x.md']);
  assert.equal(url.find('copilot-permission-main').textContent, 'https://example.com/a.md');
  const saved = cardWith(item({ mainArg: undefined, toolName: 'vault_read_note', requestKind: 'custom-tool' }), ['x.md'], 'allowed-once');
  assert.equal(saved.find('copilot-permission-outcome').textContent, 'Allowed once: vault_read_note');
});

test('without a resolver, the card shows the file name without .md as text', () => {
  const el = cardWith(readItem({ mainArgNote: 'Projects/Plan.md' }));
  assert.equal(el.find('copilot-permission-main').textContent, 'Plan');
  assert.equal(el.querySelectorAll('a').length, 0);
});
