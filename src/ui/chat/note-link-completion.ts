// The chat input's note picker, UI side (note-link-input, design.md Decisions 1,
// 2, 5, 8 and 10): the CodeMirror completion over `NotePicker`, its keys and the
// bracket auto-pairing. No matching logic lives here; `core/notes/note-picker.ts`
// ranks notes and headings, this module turns them into rows and a pick into one
// transaction. `@codemirror/autocomplete` is Obsidian's own instance (an external).

import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
  moveCompletionSelection,
  pickedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { Prec, type Extension } from '@codemirror/state';
import { keymap, type EditorView, type KeyBinding } from '@codemirror/view';
import type { Log } from '../../core/diagnostics/logger';
import { linkQueryAt, type NotePicker } from '../../core/notes/note-picker';

export type NoteLinkPicker = Pick<NotePicker, 'notes' | 'headings' | 'insertText'>;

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

/** The row's second span: the note's full folder, dimmed; nothing for a root note or a heading. */
function renderFolder(completion: Completion, _state: unknown, view: EditorView): Node | null {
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
  ];
}
