// The chat input module (codemirror-input, design.md Decisions 8 to 15): the
// state and keymap on the real @codemirror/state, view and commands, and
// mountChatInput with EditorView replaced by a recording fake.
const test = require('node:test');
const assert = require('node:assert/strict');
const view = require('@codemirror/view');
const commands = require('@codemirror/commands');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement } = require('./helpers/fake-dom.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

const { chatInputState, chatInputExtensions, chatInputBindings, caretOfState } = loadSource('ui/chat/chat-input.ts');

function keys(overrides = {}) {
  const calls = [];
  const k = {
    calls,
    enter() { calls.push('enter'); return true; },
    escape() { calls.push('escape'); },
    up() { calls.push('up'); return true; },
    down() { calls.push('down'); return false; },
    ...overrides,
  };
  return k;
}
const options = (extra = {}) => ({ placeholder: 'Type a message...', keys: keys(), onEdit() {}, log: recordingLogger().logger.forSource('chat-session'), ...extra });

/** A state at a selection, with a view-like object that applies transactions to it. */
function target(text, from = text.length, to = from, extra = {}) {
  const t = { state: chatInputState(text, options()).update({ selection: { anchor: from, head: to } }).state, composing: false, ...extra };
  t.dispatch = (spec) => { t.state = spec.state ?? t.state.update(spec).state; };
  return t;
}
const binding = (bindings, key) => bindings.find((b) => b.key === key);
const type = (s, text) => s.update({ changes: { from: s.selection.main.head, insert: text }, userEvent: 'input.type' }).state;

// ── 3.1 state and extensions ──

test('chatInputState: the text with the caret at the end', () => {
  const s = chatInputState('a\nbc', options());
  assert.equal(s.doc.toString(), 'a\nbc');
  assert.equal(s.selection.main.head, 4);
  assert.equal(s.selection.main.anchor, 4);
});

test('caretOfState: first, middle and last line, and a selection', () => {
  const at = (from, to) => caretOfState(target('a\nb\nc', from, to).state);
  assert.deepEqual(at(0, 0), { onFirstLine: true, onLastLine: false, hasSelection: false });
  assert.deepEqual(at(2, 2), { onFirstLine: false, onLastLine: false, hasSelection: false });
  assert.deepEqual(at(5, 5), { onFirstLine: false, onLastLine: true, hasSelection: false });
  assert.deepEqual(at(0, 5), { onFirstLine: true, onLastLine: true, hasSelection: true });
  assert.deepEqual(caretOfState(chatInputState('', options())), { onFirstLine: true, onLastLine: true, hasSelection: false });
});

test('caretOfState: a one-line text holding a link, caret after it, is on the first and last line', () => {
  const text = 'Read [[Projects/Alpha/Plan|Plan]]';
  assert.deepEqual(caretOfState(target(text, text.length).state), { onFirstLine: true, onLastLine: true, hasSelection: false });
});

test('history: typing is undone and redone', () => {
  let s = chatInputState('', options());
  s = type(s, 'hello');
  const t = { state: s, dispatch: (spec) => { t.state = spec.state ?? t.state.update(spec).state; } };
  assert.equal(commands.undo(t), true);
  assert.equal(t.state.doc.toString(), '');
  assert.equal(commands.redo(t), true);
  assert.equal(t.state.doc.toString(), 'hello');
});

test('history: a fresh state has nothing to undo; after a recall undo stops at the recalled text', () => {
  const fresh = { state: chatInputState('sent text', options()), dispatch() {} };
  assert.equal(commands.undo(fresh), false, 'nothing to undo right after text was put in');
  let s = chatInputState('recalled', options());
  s = type(s, ' more');
  const t = { state: s, dispatch: (spec) => { t.state = spec.state ?? t.state.update(spec).state; } };
  assert.equal(commands.undo(t), true);
  assert.equal(t.state.doc.toString(), 'recalled');
  assert.equal(commands.undo(t), false, 'no further than the recalled text');
});

test('extensions: the facets the input needs are set', () => {
  const s = chatInputState('', options());
  const attrList = s.facet(view.EditorView.contentAttributes);
  assert.ok(attrList.some((a) => a.class === 'cm-lineWrapping'), 'wrapped lines');
  const attrs = Object.assign({}, ...attrList);
  assert.equal(attrs.spellcheck, 'true');
  assert.equal(attrs.autocorrect, 'on');
  assert.equal(attrs.autocapitalize, 'off');
  assert.equal(attrs['aria-label'], 'Message');
  const editorAttrs = s.facet(view.EditorView.editorAttributes).map((a) => a.class).filter(Boolean);
  assert.ok(editorAttrs.includes('copilot-chat-input'));
  assert.ok(Array.isArray(chatInputExtensions(options())));
});

// ── 3.2 the keymap ──

test('keymap: Enter, Mod-, Ctrl- and Alt-Enter call enter and return its answer', () => {
  const k = keys();
  const bindings = chatInputBindings(k);
  for (const name of ['Enter', 'Mod-Enter', 'Ctrl-Enter', 'Alt-Enter']) {
    k.calls.length = 0;
    assert.equal(binding(bindings, name).run(target('x')), true, name);
    assert.deepEqual(k.calls, ['enter'], name);
  }
});

test('keymap: Enter, Up and Down do nothing while composing', () => {
  const k = keys();
  const bindings = chatInputBindings(k);
  for (const name of ['Enter', 'ArrowUp', 'ArrowDown']) {
    assert.equal(binding(bindings, name).run(target('x', 0, 0, { composing: true })), false, name);
  }
  assert.deepEqual(k.calls, []);
});

test('keymap: Shift-Enter inserts a newline and copies no indent', () => {
  const t = target('  a');
  assert.equal(binding(chatInputBindings(keys()), 'Shift-Enter').run(t), true);
  assert.equal(t.state.doc.toString(), '  a\n');
});

test('keymap: Escape calls escape and returns false', () => {
  const k = keys();
  assert.equal(binding(chatInputBindings(k), 'Escape').run(target('x')), false);
  assert.deepEqual(k.calls, ['escape']);
});

test('keymap: Up and Down return the handler\'s answer', () => {
  const k = keys();
  const bindings = chatInputBindings(k);
  assert.equal(binding(bindings, 'ArrowUp').run(target('x')), true);
  assert.equal(binding(bindings, 'ArrowDown').run(target('x')), false);
  assert.deepEqual(k.calls, ['up', 'down']);
});

const pickerDeps = () => ({
  picker: { notes: () => [], headings: () => null, insertText: () => '' },
  log: recordingLogger().logger.forSource('chat-session'),
});

test('keymap: the picker\'s keys first, ours next, then history and standard; code-editor keys stay unbound; Tab only accepts', () => {
  const s = chatInputState('', options({ completion: pickerDeps() }));
  const layers = s.facet(view.keymap);
  assert.ok(layers[0].some((b) => b.key === 'Tab') && layers[0].some((b) => b.key === 'Ctrl-Space'), 'the picker\'s keymap is the first layer');
  assert.ok(layers[1].some((b) => b.key === 'Shift-Enter'), 'ours is the next layer');
  const all = layers.flat();
  const bound = new Set(all.flatMap((b) => [b.key, b.mac, b.win, b.linux].filter(Boolean)));
  for (const key of ['Alt-ArrowUp', 'Alt-ArrowDown', 'Mod-]', 'Mod-[', 'Shift-Mod-k', 'Mod-/', 'Alt-l']) {
    assert.equal(bound.has(key), false, `${key} stays unbound`);
  }
  assert.ok(bound.has('Mod-z'), 'undo is bound');
  const tabs = layers.map((layer, i) => [i, layer.filter((b) => b.key === 'Tab' || b.mac === 'Tab')]).filter(([, l]) => l.length > 0);
  assert.deepEqual(tabs.map(([i]) => i), [0], 'Tab is bound only by the picker');
  const withoutPicker = chatInputState('', options()).facet(view.keymap);
  assert.ok(withoutPicker[0].some((b) => b.key === 'Enter'), 'without a picker ours is first');
  // note-link-hash-accept: the `#` input handler is part of the picker's extensions, and only of them.
  assert.equal(s.facet(view.EditorView.inputHandler).length, 1, 'the picker adds the # input handler');
  assert.equal(withoutPicker.length > 0 && chatInputState('', options()).facet(view.EditorView.inputHandler).length, 0, 'none without a picker');
});

// ── note-link-input 1.2: keys through the state's whole keymap, in precedence order ──

/** Presses `key` the way CodeMirror does: the first binding in the facet's layers that is bound to it and returns true wins. */
function press(t, key, shift = false) {
  t.moveVertically ??= (range) => range; // a key that falls through to standardKeymap's cursor commands
  t.moveToLineBoundary ??= (range) => range;
  const name = shift ? `Shift-${key}` : key;
  for (const layer of t.state.facet(view.keymap)) {
    for (const b of layer) {
      const bound = [b.key, b.mac, b.win, b.linux].filter(Boolean);
      if (!bound.includes(name) || !b.run) continue;
      if (b.run(t)) return true;
    }
  }
  return false;
}
const withKeys = (k, extra = {}) => ({ keys: k, ...extra });

test('whole keymap: Enter (all four) calls enter and is handled', () => {
  const k = keys();
  const t = target('x');
  t.state = chatInputState('x', options(withKeys(k)));
  t.dispatch = (spec) => { t.state = spec.state ?? t.state.update(spec).state; };
  for (const name of ['Enter', 'Mod-Enter', 'Ctrl-Enter', 'Alt-Enter']) {
    k.calls.length = 0;
    assert.equal(press(t, name), true, name);
    assert.deepEqual(k.calls, ['enter'], name);
  }
});

test('whole keymap: Shift-Enter inserts a newline, Escape calls escape and continues, Up and Down reach their handlers', () => {
  const k = keys();
  const t = { composing: false, state: chatInputState('ab', options(withKeys(k))) };
  t.dispatch = (spec) => { t.state = spec.state ?? t.state.update(spec).state; };
  assert.equal(press(t, 'Enter', true), true);
  assert.equal(t.state.doc.toString(), 'ab\n');
  assert.equal(press(t, 'Escape'), false);
  assert.equal(press(t, 'ArrowUp'), true);
  assert.equal(press(t, 'ArrowDown'), false);
  assert.deepEqual(k.calls, ['escape', 'up', 'down']);
});

test('whole keymap: nothing is called while composing', () => {
  const k = keys();
  const t = { composing: true, state: chatInputState('ab', options(withKeys(k))), dispatch() {} };
  for (const name of ['Enter', 'ArrowUp', 'ArrowDown']) press(t, name);
  assert.deepEqual(k.calls, []);
});

test('whole keymap: undo and redo of typing and after setText', () => {
  let s = type(chatInputState('', options()), 'hello');
  const t = { composing: false, state: s, dispatch: (spec) => { t.state = spec.state ?? t.state.update(spec).state; } };
  assert.equal(press(t, 'Mod-z'), true);
  assert.equal(t.state.doc.toString(), '');
  assert.equal(press(t, 'Mod-y') || press(t, 'Mod-Shift-z') || press(t, 'Shift-Mod-z'), true);
  assert.equal(t.state.doc.toString(), 'hello');
  const fresh = { composing: false, state: chatInputState('set text', options()), dispatch() {} };
  assert.equal(press(fresh, 'Mod-z'), false, 'setText leaves nothing to undo');
});

// ── 3.3 mountChatInput with a fake EditorView ──

class FakeEditorView {
  constructor(config) {
    FakeEditorView.created.push(this);
    if (FakeEditorView.fail) throw FakeEditorView.fail;
    this.parent = config.parent;
    this.state = config.state;
    this.destroyed = 0;
    this.focused = 0;
    this.hasFocus = false;
  }
  setState(s) { this.state = s; }
  focus() { this.focused++; }
  destroy() { this.destroyed++; }
  /** A user edit: applies the change and runs the update listeners as CodeMirror would. */
  userEdit(text) {
    const tr = this.state.update({ changes: { from: 0, to: this.state.doc.length, insert: text }, userEvent: 'input.type' });
    this.state = tr.state;
    for (const l of this.state.facet(view.EditorView.updateListener)) l({ docChanged: true, state: this.state, view: this });
  }
}
for (const name of ['lineWrapping', 'contentAttributes', 'editorAttributes', 'updateListener']) FakeEditorView[name] = view.EditorView[name];

function mount(extra = {}) {
  FakeEditorView.created = [];
  FakeEditorView.fail = null;
  const { mountChatInput } = loadSource('ui/chat/chat-input.ts', { '@codemirror/view': { ...view, EditorView: FakeEditorView } });
  const rec = recordingLogger();
  const edits = [];
  const parent = new FakeElement();
  const input = mountChatInput(parent, { placeholder: 'p', keys: keys(), onEdit: () => edits.push(1), log: rec.logger.forSource('chat-session'), ...extra });
  return { input, parent, edits, rec, view: FakeEditorView.created[0], mountChatInput };
}

test('mountChatInput: setText puts the text in with the caret at the end and does not call onEdit', () => {
  const { input, edits } = mount();
  input.setText('a\nb');
  assert.equal(input.text, 'a\nb');
  assert.deepEqual(input.caret(), { onFirstLine: false, onLastLine: true, hasSelection: false });
  input.clear();
  assert.equal(input.text, '');
  assert.deepEqual(edits, []);
});

test('mountChatInput: a user edit calls onEdit once', () => {
  const { input, edits, view: v } = mount();
  v.userEdit('typed');
  assert.equal(edits.length, 1);
  assert.equal(input.text, 'typed');
});

test('mountChatInput: focus, hasFocus and destroy reach the view', () => {
  const { input, view: v } = mount();
  assert.equal(input.hasFocus(), false);
  v.hasFocus = true;
  assert.equal(input.hasFocus(), true);
  input.focus();
  assert.equal(v.focused, 1);
  input.destroy();
  assert.equal(v.destroyed, 1);
});

test('mountChatInput: a view that cannot be created logs one error without text, shows a line and returns null', () => {
  FakeEditorView.created = [];
  FakeEditorView.fail = new Error('boom');
  const { mountChatInput } = loadSource('ui/chat/chat-input.ts', { '@codemirror/view': { ...view, EditorView: FakeEditorView } });
  const rec = recordingLogger();
  const parent = new FakeElement();
  const input = mountChatInput(parent, { placeholder: 'p', keys: keys(), onEdit() {}, log: rec.logger.forSource('chat-session') });
  assert.equal(input, null);
  const errors = rec.entries.filter((e) => e.level === 'error');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].source, 'chat-session');
  assert.match(errors[0].text, /Could not create the chat input/);
  assert.match(errors[0].text, /boom/);
  assert.equal(rec.entries.length, 1);
  assert.match(JSON.stringify(parent.children.map((c) => c.textContent)), /The chat input could not be created\. See the log\./);
});

// ── note-link-input 3.2: keys while the picker is open ──

const autocomplete = require('@codemirror/autocomplete');
function withStatus(status) {
  return loadSource('ui/chat/chat-input.ts', { '@codemirror/autocomplete': { ...autocomplete, completionStatus: () => status } });
}
function viewFor(mod, k, extra = {}) {
  const t = { composing: false, ...extra, state: mod.chatInputState('x', options({ keys: k, completion: pickerDeps() })) };
  t.dispatch = (spec) => { t.state = spec.state ?? t.state.update(spec).state; };
  return t;
}

test('picker open: Enter (all four), Up, Down and Escape call no chat handler', () => {
  const k = keys();
  const t = viewFor(withStatus('active'), k);
  for (const name of ['Enter', 'Mod-Enter', 'Ctrl-Enter', 'Alt-Enter', 'ArrowUp', 'ArrowDown']) assert.equal(press(t, name), true, `${name} is handled`);
  assert.equal(press(t, 'Escape'), false);
  assert.deepEqual(k.calls, []);
});

test('picker closed: the chat\'s keys keep today\'s meaning', () => {
  for (const status of [null, 'pending']) {
    const k = keys();
    const t = viewFor(withStatus(status), k);
    for (const name of ['Enter', 'Mod-Enter', 'Ctrl-Enter', 'Alt-Enter']) press(t, name);
    press(t, 'Escape');
    press(t, 'ArrowUp');
    press(t, 'ArrowDown');
    assert.deepEqual(k.calls, ['enter', 'enter', 'enter', 'enter', 'escape', 'up', 'down'], String(status));
  }
});

test('picker open or closed: composing sends nothing and the picker\'s Enter and Tab pick nothing', () => {
  for (const status of [null, 'active']) {
    const k = keys();
    const t = viewFor(withStatus(status), k, { composing: true });
    for (const name of ['Enter', 'Tab', 'ArrowUp', 'ArrowDown']) press(t, name);
    assert.deepEqual(k.calls, [], String(status));
  }
  const accepted = [];
  const t = viewFor(loadSource('ui/chat/chat-input.ts', { '@codemirror/autocomplete': { ...autocomplete, acceptCompletion: () => { accepted.push(1); return true; } } }), keys(), { composing: true });
  press(t, 'Enter');
  press(t, 'Tab');
  assert.deepEqual(accepted, []);
  t.composing = false;
  assert.equal(press(t, 'Tab'), true);
  assert.deepEqual(accepted, [1]);
});

test('picker keys: Escape closes, Ctrl-Space starts, Up and Down move; Tab declines with no picker open', () => {
  const calls = [];
  const mod = loadSource('ui/chat/chat-input.ts', {
    '@codemirror/autocomplete': {
      ...autocomplete,
      closeCompletion: () => { calls.push('close'); return true; },
      startCompletion: () => { calls.push('start'); return true; },
      moveCompletionSelection: (forward, by) => () => { calls.push(`move ${forward ? 'down' : 'up'}${by ? ` ${by}` : ''}`); return true; },
    },
  });
  const t = viewFor(mod, keys());
  assert.equal(press(t, 'Escape'), true);
  assert.equal(press(t, 'Ctrl-Space'), true);
  assert.equal(press(t, 'ArrowDown'), true);
  assert.equal(press(t, 'ArrowUp'), true);
  assert.equal(press(t, 'PageDown'), true);
  assert.equal(press(t, 'PageUp'), true);
  assert.deepEqual(calls, ['close', 'start', 'move down', 'move up', 'move down page', 'move up page']);
  // The real accept takes no key with no picker open; Tab keeps moving the focus.
  const k = keys();
  const closed = viewFor(loadSource('ui/chat/chat-input.ts'), k);
  assert.equal(press(closed, 'Tab'), false);
});

// ── note-link-input-pills 4.1: links in the input ──

const { fakeNotes } = require('./helpers/fake-notes.cjs');
const withLinks = () => options({ links: { notes: fakeNotes(['Projects/Alpha/Plan.md']) } });

test('links: the keymap layers are the chat\'s, then the Prec.high link keys, then history and standard', () => {
  const s = chatInputState('', { ...withLinks(), completion: pickerDeps() });
  const layers = s.facet(view.keymap);
  assert.ok(layers[0].some((b) => b.key === 'Tab'), 'the picker\'s keymap first');
  assert.ok(layers[1].some((b) => b.key === 'Shift-Enter'), 'the chat\'s keys next');
  assert.deepEqual(layers[2].map((b) => b.key), ['Backspace', 'Delete'], 'the link keys after them');
});

test('links: without the option nothing is drawn and no key is added', () => {
  const s = chatInputState('Read [[Projects/Alpha/Plan|Plan]]', options());
  assert.equal(s.facet(view.keymap).some((layer) => layer.some((b) => b.key === 'Delete' && b.run.toString().includes('composing'))), false);
  assert.equal(s.facet(view.EditorView.atomicRanges).length, 0);
});

test('links: a text set at once draws its links (recall, take-back, Edit); a select-all slice is the raw text', () => {
  const text = 'Read [[Projects/Alpha/Plan|Plan]] now';
  const s = chatInputState(text, withLinks());
  assert.equal(s.facet(view.EditorView.atomicRanges).length, 1);
  assert.equal(s.sliceDoc(0, s.doc.length), text);
  const set = s.facet(view.EditorView.atomicRanges)[0]({ state: s });
  assert.equal(set.size, 1);
});

test('links: Backspace after a link removes it, one undo restores it', () => {
  const t = target('', 0);
  t.state = chatInputState('Read [[Projects/Alpha/Plan|Plan]]', withLinks());
  const press = (key) => { for (const layer of t.state.facet(view.keymap)) for (const b of layer) if (b.key === key && b.run?.(t)) return true; return false; };
  assert.equal(press('Backspace'), true);
  assert.equal(t.state.doc.toString(), 'Read ');
  assert.equal(commands.undo(t), true);
  assert.equal(t.state.doc.toString(), 'Read [[Projects/Alpha/Plan|Plan]]');
});
