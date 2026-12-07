// The chat's message input: a CodeMirror 6 editor on Obsidian's shared
// instances (codemirror-input design.md Decisions 8 to 15, ADR 0030). Key
// decisions stay in core (`input-keys.ts`); the chat view wires them through
// `ChatInputKeys`. The pure parts (`chatInputState`, `chatInputExtensions`,
// `chatInputBindings`) run on the real libraries in tests.

import { completionStatus } from '@codemirror/autocomplete';
import { history, historyKeymap, insertNewline, standardKeymap } from '@codemirror/commands';
import { EditorSelection, EditorState, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder, type KeyBinding } from '@codemirror/view';
import { caretOf, type InputCaret } from '../../core/chat/input-keys';
import type { Log } from '../../core/diagnostics/logger';
import type { NoteResolver } from './context';
import { inputNoteLinkExtensions } from './input-note-links';
import { inputCompletion } from './input-completion';
import type { CommandMenuDeps } from './command-menu';
import { autoPairing, syncAutoPair, type NoteLinkCompletionDeps } from './note-link-completion';

export interface ChatInputKeys {
  /** Enter (also Mod-, Ctrl- and Alt-Enter) outside a composition. True: handled. */
  enter(): boolean;
  /** Escape. The return value is ignored: Escape always continues to CodeMirror and the document. */
  escape(): void;
  /** Up and Down without modifiers, outside a composition. True: handled (no caret move). */
  up(): boolean;
  down(): boolean;
}

export interface ChatInputOptions {
  placeholder: string;
  keys: ChatInputKeys;
  /** The user changed the text (typing, paste, cut, undo); never called for setText() or clear(). */
  onEdit(): void;
  log: Log;
  /** The note picker (note-link-input): `[[` opens it. Absent: no picker. */
  completion?: NoteLinkCompletionDeps;
  /** The `/` command menu (chat-commands): `/` at the start opens it. Absent: no menu. */
  commands?: CommandMenuDeps;
  /** Obsidian's "Auto pair brackets", read at each state creation and on focus. Absent: no pairing. */
  autoPair?: () => boolean;
  /** Complete wikilinks drawn as note links (note-link-input-pills). Absent: the text is shown as typed. */
  links?: { notes: NoteResolver };
}

export interface ChatInput {
  readonly text: string;
  /** Replaces the text, caret at the end, fresh undo history. Does not focus. */
  setText(text: string): void;
  clear(): void;
  caret(): InputCaret;
  hasFocus(): boolean;
  focus(): void;
  destroy(): void;
}

/** Whether the completion (note picker or command menu) has rows open: then its keys decide and the chat's keys do nothing (Decision 5). */
const pickerOpen = (view: EditorView): boolean => completionStatus(view.state) === 'active';

/** The input's own keys, ahead of the standard ones (Decision 10); inert while the note picker is open. */
export function chatInputBindings(keys: ChatInputKeys): KeyBinding[] {
  // Open picker: the key is handled and nothing happens (the picker's own keys ran first and declined, e.g. in its first 75 ms).
  const enter = (view: EditorView): boolean => (pickerOpen(view) ? true : view.composing ? false : keys.enter());
  return [
    { key: 'Enter', run: enter },
    { key: 'Mod-Enter', run: enter },
    { key: 'Ctrl-Enter', run: enter },
    { key: 'Alt-Enter', run: enter },
    { key: 'Shift-Enter', run: insertNewline },
    { key: 'Escape', run: (view) => { if (!pickerOpen(view)) keys.escape(); return false; } },
    { key: 'ArrowUp', run: (view) => (pickerOpen(view) ? true : view.composing ? false : keys.up()) },
    { key: 'ArrowDown', run: (view) => (pickerOpen(view) ? true : view.composing ? false : keys.down()) },
  ];
}

/** Bracket auto-pairing that follows Obsidian's setting: read now, and again when the input gains focus (Decision 8). */
function pairingExtensions(read: () => boolean): Extension[] {
  return [
    autoPairing(read()),
    EditorView.domEventHandlers({ focus: (_event, view) => { syncAutoPair(view, read()); return false; } }),
  ];
}

export function chatInputExtensions(options: ChatInputOptions): Extension[] {
  return [
    history(),
    // The completion's keys (note picker and command menu) run before the chat's (same precedence, earlier first).
    ...(options.completion || options.commands ? inputCompletion({ notes: options.completion, commands: options.commands }) : []),
    Prec.highest(keymap.of(chatInputBindings(options.keys))),
    ...(options.links ? inputNoteLinkExtensions(options.links) : []),
    ...(options.autoPair ? pairingExtensions(options.autoPair) : []),
    keymap.of([...historyKeymap, ...standardKeymap]),
    placeholder(options.placeholder),
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'off', 'aria-label': 'Message' }),
    EditorView.editorAttributes.of({ class: 'copilot-chat-input' }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) options.onEdit();
    }),
  ];
}

/** A state holding `text`, caret at the end, with an empty undo history. */
export function chatInputState(text: string, options: ChatInputOptions): EditorState {
  return EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(text.length),
    extensions: chatInputExtensions(options),
  });
}

/** The caret facts core's `input-keys.ts` decides on (Decision 12). */
export function caretOfState(state: EditorState): InputCaret {
  const main = state.selection.main;
  return caretOf(state.doc.toString(), main.from, main.to);
}

/** Builds the editor inside `parent`; null, with an error line in `parent` and one log line, when it cannot. */
export function mountChatInput(parent: HTMLElement, options: ChatInputOptions): ChatInput | null {
  let view: EditorView;
  try {
    view = new EditorView({ parent, state: chatInputState('', options) });
  } catch (error) {
    options.log.error('Could not create the chat input', { error });
    parent.createDiv({ cls: 'copilot-chat-input-error', text: 'The chat input could not be created. See the log.' });
    return null;
  }
  return {
    get text() { return view.state.doc.toString(); },
    setText(text) { view.setState(chatInputState(text, options)); },
    clear() { view.setState(chatInputState('', options)); },
    caret: () => caretOfState(view.state),
    hasFocus: () => view.hasFocus,
    focus: () => { view.focus(); },
    destroy: () => { view.destroy(); },
  };
}
