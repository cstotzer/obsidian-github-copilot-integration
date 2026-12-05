// The chat input's note picker, UI side (note-link-input, design.md Decisions 1,
// 2, 5, 8 and 10): the CodeMirror completion over `NotePicker`, its keys and the
// bracket auto-pairing. No matching logic lives here; `core/notes/note-picker.ts`
// ranks notes and headings, this module turns them into rows and a pick into one
// transaction. `@codemirror/autocomplete` is Obsidian's own instance (an external).

import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  type Completion,
  completionStatus,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  moveCompletionSelection,
  pickedCompletion,
  selectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { Compartment, EditorState, Prec, type Extension } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { EditorView, keymap, type KeyBinding } from '@codemirror/view';
import type { Log } from '../../core/diagnostics/logger';
import { hashAcceptAt, linkQueryAt, type NoteOption, type NotePicker } from '../../core/notes/note-picker';

export type NoteLinkPicker = Pick<NotePicker, 'notes' | 'headings' | 'insertText' | 'hashText' | 'hashChoice'>;

export interface NoteLinkCompletionDeps {
  picker: NoteLinkPicker;
  /** The `chat-session` log. */
  log: Log;
}

/** The class of a row's dimmed folder (`styles.css`). */
export const FOLDER_CLASS = 'copilot-note-picker-folder';

/** Non-breaking spaces per heading level below 1, so a heading row's indent survives HTML whitespace. */
const INDENT = '  ';

/** The dimmed folder of each note row; heading rows have none (Decision 2, R3). */
const folders = new WeakMap<Completion, string>();

/** Each note row with the note text it was built for and its option: what a `#` accepts (Decision 2). */
const noteRows = new WeakMap<Completion, { query: string; option: NoteOption }>();

/** The row's second line: the note's full folder, dimmed, below the label (a block in `styles.css`); nothing for a root note or a heading. */
export function renderFolder(completion: Completion, _state: unknown, view: EditorView): Node | null {
  const folder = folders.get(completion);
  if (!folder) return null;
  const span = view.dom.ownerDocument.createElement('span');
  span.className = FOLDER_CLASS;
  span.textContent = folder;
  return span;
}

/** The completion source: rows for the link being typed at the caret, or null to stay closed. */
export function noteLinkSource({ picker, log }: NoteLinkCompletionDeps): CompletionSource {
  /** One pick: the whole replaced range becomes the link in one transaction (Decision 10). */
  const pick = (kind: 'note' | 'heading', text: string) =>
    (view: EditorView, completion: Completion, from: number, to: number): void => {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
        userEvent: 'input.complete',
        annotations: pickedCompletion.of(completion),
      });
      log.debug('Note link inserted from the picker', { kind });
    };

  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const query = linkQueryAt(line.text, context.pos - line.from);
    if (!query) return null;
    const from = line.from + query.from;
    const to = line.from + query.to;

    if (query.heading === null) {
      const options = picker.notes(query.note).map((note): Completion => {
        const completion: Completion = { label: note.label, displayLabel: note.label, apply: pick('note', picker.insertText(note)) };
        folders.set(completion, note.folder);
        noteRows.set(completion, { query: query.note, option: note });
        return completion;
      });
      return { from, to, options, filter: false };
    }

    const headings = picker.headings(query.note, query.heading);
    if (!headings || headings.length === 0) return null;
    const options = headings.map((heading): Completion => ({
      label: heading.heading,
      displayLabel: INDENT.repeat(Math.max(0, heading.level - 1)) + heading.heading,
      apply: pick('heading', picker.insertText(heading)),
    }));
    return { from, to, options, filter: false };
  };
}

/**
 * The picker's own keys (Decision 5). Each returns false while no picker is
 * open, so every key keeps its meaning then (Tab moves the focus). Enter and Tab
 * never pick during an input-method composition.
 */
export function noteLinkBindings(): KeyBinding[] {
  const accept = (view: EditorView): boolean => (view.composing ? false : acceptCompletion(view));
  return [
    { key: 'Enter', run: accept },
    { key: 'Tab', run: accept },
    { key: 'ArrowDown', run: moveCompletionSelection(true) },
    { key: 'ArrowUp', run: moveCompletionSelection(false) },
    { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
    { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
    { key: 'Escape', run: closeCompletion },
    { key: 'Ctrl-Space', run: startCompletion },
  ];
}

/**
 * The `#` accept (note-link-hash-accept, Decision 2): typed at the end of the
 * name while the picker lists, or is about to list, notes, it makes the
 * highlighted note's full path the target, keeps the text after the caret, and
 * reopens the picker for the note's headings. One undo step. It returns false
 * (the `#` is typed) when anything does not hold; core decides which.
 */
export function hashAccept({ picker }: NoteLinkCompletionDeps): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (text !== '#' || view.composing) return false;
    const { state } = view;
    const range = state.selection.main;
    if (state.selection.ranges.length !== 1 || !range.empty || from !== range.head || to !== range.head) return false;
    const status = completionStatus(state);
    if (status !== 'active' && status !== 'pending') return false;
    const line = state.doc.lineAt(range.head);
    const accept = hashAcceptAt(line.text, range.head - line.from);
    if (!accept) return false;
    const selected = selectedCompletion(state);
    const option = picker.hashChoice(accept.note, (selected && noteRows.get(selected)) ?? null);
    if (!option) return false;
    const insert = picker.hashText(option);
    view.dispatch({
      changes: { from: line.from + accept.from, to: range.head, insert },
      selection: { anchor: line.from + accept.from + insert.length },
      userEvent: 'input.complete',
      annotations: isolateHistory.of('full'),
    });
    startCompletion(view);
    return true;
  });
}

/**
 * The picker's extensions (Decisions 2 and 5): the completion (`[[` rows, no
 * filtering by CodeMirror, no icons, no other source, no default keymap) and
 * its keymap at `Prec.highest`. Put it before the chat's own keymap so its
 * keys run first.
 */
export function noteLinkCompletion(deps: NoteLinkCompletionDeps): Extension[] {
  return [
    autocompletion({
      override: [noteLinkSource(deps)],
      icons: false,
      activateOnTyping: true,
      defaultKeymap: false,
      addToOptions: [{ render: renderFolder, position: 60 }],
    }),
    Prec.highest(keymap.of(noteLinkBindings())),
    Prec.highest(hashAccept(deps)),
  ];
}

// ── Auto pair brackets (Decision 8) ──

/** What `readAutoPairBrackets` needs of Obsidian's app: `vault.getConfig` is not in the public typings. */
export interface AutoPairApp {
  vault: object;
}

/**
 * A reader of Obsidian's "Auto pair brackets" (`vault.getConfig('autoPairBrackets')`)
 * for one chat view: a boolean as is; a missing method, a throw or a non-boolean
 * gives true (Obsidian's default) and one `chat-session` warn per view.
 */
export function readAutoPairBrackets(app: AutoPairApp, log: Log): () => boolean {
  let warned = false;
  return () => {
    let value: unknown;
    let error: unknown;
    try {
      value = (app.vault as { getConfig?: (key: string) => unknown }).getConfig?.('autoPairBrackets');
    } catch (thrown) {
      error = thrown;
    }
    if (typeof value === 'boolean') return value;
    if (!warned) {
      warned = true;
      log.warn('Could not read "Auto pair brackets"; pairing stays on', error === undefined ? undefined : { error });
    }
    return true;
  };
}

/** Pairs `[ ( {` and backticks, never quotes; Backspace between a pair deletes both. */
const PAIRING_ON: Extension = [
  closeBrackets(),
  keymap.of(closeBracketsKeymap),
  EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '`'] } }]),
];
const PAIRING_OFF: Extension = [];

const pairing = new Compartment();

/** The pairing extension for a new state: `on` is the value read now. */
export function autoPairing(on: boolean): Extension {
  return pairing.of(on ? PAIRING_ON : PAIRING_OFF);
}

/** On focus: switches the pairing only when the value changed since the state was built or last synced. */
export function syncAutoPair(view: EditorView, on: boolean): void {
  const wanted = on ? PAIRING_ON : PAIRING_OFF;
  if (pairing.get(view.state) === wanted) return;
  view.dispatch({ effects: pairing.reconfigure(wanted) });
}
