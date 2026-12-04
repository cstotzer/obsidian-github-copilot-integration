// The Undo button on an applied vault write's card line (vault-undo,
// design.md Decision 4, task 3.1), with a fake undo host on the fake DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { PermissionView, UNDO_LABEL } = loadSource('ui/chat/renderers/permission.ts');
const { TranscriptView } = loadSource('ui/chat/transcript-view.ts');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };

/** A fake UndoHost: entries by id, a listener list, recorded undo calls and notices. */
function fakeUndoHost(entries = {}) {
  const listeners = new Set();
  const host = {
    entries,
    undos: [],
    notices: [],
    outcome: null,
    entryFor: (id) => host.entries[id],
    undo: async (id) => {
      host.undos.push(id);
      return host.outcome ?? { type: 'undone', entry: { ...host.entries[id], state: 'undone' }, how: 'restored' };
    },
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    notify: (parts) => host.notices.push(parts),
    emit: (id) => { for (const l of [...listeners]) l(id); },
    get listenerCount() { return listeners.size; },
  };
  return host;
}

function context(undo) {
  const { logger } = recordingLogger();
  return {
    renderMarkdown: async () => {}, setIcon, log: logger.forSource('chat-session'), timers: fakeTimers(), now: () => 0, verbose: false,
    permissions: { answer: () => {}, chatInputBusy: () => false, log: logger.forSource('tool-permissions') },
    ...(undo ? { undo } : {}),
  };
}

const card = (extra = {}) => ({
  kind: 'permission', id: 'r1', toolCallId: 'c1', state: 'allowed-once', requestKind: 'custom-tool', toolName: 'vault_edit_note',
  mainArg: 'VT/Plan.md', openedAt: 0, resolvedAt: 1, ...extra,
});
const entry = (extra = {}) => ({ id: 'c1', tool: 'vault_edit_note', path: 'VT/Plan.md', before: 'a', after: 'b', at: 1, state: 'applied', ...extra });

function mount(item, host) {
  const el = new FakeElement();
  const view = new PermissionView(el, item, context(host));
  return { el, view };
}
const undoButton = (el) => el.find('copilot-permission-undo');

test('no entry (a reload, beyond the cap, not applied) → no button, the line unchanged', () => {
  const { el } = mount(card(), fakeUndoHost());
  assert.equal(undoButton(el), null);
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: vault_edit_note VT/Plan');
});

test('no undo host (a preview) → no button', () => {
  const { el } = mount(card());
  assert.equal(undoButton(el), null);
});

test('applied → a quiet icon button whose label and tooltip say it lasts until Obsidian restarts', () => {
  const { el } = mount(card(), fakeUndoHost({ c1: entry() }));
  const button = undoButton(el);
  assert.equal(button.tagName, 'BUTTON');
  assert.ok(button.classes.has('clickable-icon'));
  assert.ok(!button.classes.has('mod-warning'));
  assert.equal(button.getAttribute('aria-label'), UNDO_LABEL);
  assert.match(UNDO_LABEL, /^Undo this edit\. Available until Obsidian restarts\.$/);
  assert.ok(el.find('copilot-permission-outcome').children.includes(button), 'on the one line');
});

test('a click calls undo with the tool call id and shows the notice text', async () => {
  const host = fakeUndoHost({ c1: entry() });
  const { el } = mount(card(), host);
  undoButton(el).click();
  assert.equal(undoButton(el).disabled, true, 'disabled while it runs');
  await settle();
  assert.deepEqual(host.undos, ['c1']);
  assert.deepEqual(host.notices, [["Undid the agent's edit of ", { note: 'VT/Plan.md' }, '.']]);

  host.outcome = { type: 'refused', id: 'c1', entry: entry(), reason: 'note-changed' };
  host.emit('c1'); // the journal's event after the refusal: the line is drawn again, the button back
  undoButton(el).click();
  await settle();
  assert.deepEqual(host.notices.at(-1), [{ note: 'VT/Plan.md' }, " changed since the agent's edit; not undone."]);
});

test('undone → "Undone" after the line text, no button', () => {
  const { el } = mount(card(), fakeUndoHost({ c1: entry({ state: 'undone' }) }));
  assert.equal(undoButton(el), null);
  assert.equal(el.find('copilot-permission-outcome').textContent, 'Allowed once: vault_edit_note VT/Plan · Undone');
});

test('a denied or open card has no button, even with an entry for its call', () => {
  const host = fakeUndoHost({ c1: entry() });
  for (const state of ['denied-user', 'denied-stopped', 'denied-closed', 'denied-error']) {
    assert.equal(undoButton(mount(card({ state }), host).el), null, state);
  }
  assert.equal(undoButton(mount(card({ state: 'open' }), host).el), null, 'open');
});

test('a journal event re-renders only the line of that entry\'s card, also inside a sub-agent block', () => {
  const host = fakeUndoHost({ c1: entry(), c2: entry({ id: 'c2' }), c3: entry({ id: 'c3', path: 'VT/Sub.md' }) });
  const container = new FakeElement();
  const tool = (id) => ({ kind: 'tool', id, name: 'vault_edit_note', status: 'succeeded', summary: 'x', startedAt: 0, endedAt: 1 });
  const sub = {
    kind: 'subagent', id: 's', agentId: 'a', name: 'general', status: 'running', startedAt: 0,
    items: [tool('c3'), card({ id: 'r3', toolCallId: 'c3', mainArg: 'VT/Sub.md', subagentLabel: 'general' })],
  };
  new TranscriptView(container, context(host)).render([
    tool('c1'), card({ id: 'r1', toolCallId: 'c1' }), tool('c2'), card({ id: 'r2', toolCallId: 'c2' }), sub,
  ]);
  const lines = () => container.all().filter((e) => e.classes.has('copilot-permission-outcome'));
  assert.equal(lines().length, 3);
  const [line1, line2, line3] = lines();

  host.entries.c1 = entry({ state: 'undone' });
  host.emit('c1');
  const after = lines();
  assert.notEqual(after[0], line1, 'the first card\'s line was drawn again');
  assert.match(after[0].textContent, /· Undone$/);
  assert.equal(after[1], line2, 'the second card\'s line is untouched');
  assert.equal(after[2], line3);

  host.entries.c3 = entry({ id: 'c3', state: 'undone' });
  host.emit('c3');
  assert.match(lines()[2].textContent, /VT\/Sub · from sub-agent general · Undone$/);
});

test('destroy() unsubscribes', () => {
  const host = fakeUndoHost({ c1: entry() });
  const { view } = mount(card(), host);
  assert.equal(host.listenerCount, 1);
  view.destroy();
  assert.equal(host.listenerCount, 0);
});

// ── The chat view's undo host passes the trigger `button` (amendment, task 3.3) ──

test('undoHostFor: undo passes the trigger button; entryFor and subscribe go to the journal; notify to the given function', async () => {
  const { undoHostFor } = loadSource('ui/chat/undo-host.ts');
  const calls = [];
  const journal = {
    entryFor: (id) => (calls.push(['entryFor', id]), undefined),
    undo: async (id, trigger) => (calls.push(['undo', id, trigger]), { type: 'refused', id, entry: null, reason: 'unknown-entry' }),
    subscribe: (listener) => (calls.push(['subscribe', typeof listener]), () => {}),
  };
  const notices = [];
  const host = undoHostFor(journal, (parts) => notices.push(parts));
  host.entryFor('c1');
  await host.undo('c1');
  host.subscribe(() => {});
  host.notify(['hello']);
  assert.deepEqual(calls, [['entryFor', 'c1'], ['undo', 'c1', 'button'], ['subscribe', 'function']]);
  assert.deepEqual(notices, [['hello']]);
});
