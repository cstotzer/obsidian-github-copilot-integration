// The chat input's one completion (chat-commands, slash-menu design.md Decision
// 2): a single `autocompletion()` holding both sources, the `[[` note picker
// and the `/` command menu, and one keymap. A second `autocompletion({ override })`
// would throw "Config merge conflict for field override" (`override` has no merge
// rule), so every source of the chat input is added here. `@codemirror/autocomplete`
// is Obsidian's own instance (an external).

import { acceptCompletion, autocompletion, closeCompletion, moveCompletionSelection, selectedCompletion, startCompletion, type CompletionSource } from '@codemirror/autocomplete';
import { Prec, type Extension } from '@codemirror/state';
import { keymap, type EditorView, type KeyBinding } from '@codemirror/view';
import { commandRowOf, commandRowClass, commandSource, renderCommandDescription, renderCommandHint, renderCommandTag, type CommandMenuDeps } from './command-menu';
import { hashAccept, noteLinkSource, renderFolder, type NoteLinkCompletionDeps } from './note-link-completion';

export interface InputCompletionDeps {
  /** The `[[` note picker. */
  notes?: NoteLinkCompletionDeps;
  /** The `/` command menu. */
  commands?: CommandMenuDeps;
}

/**
 * The completion's keys (note-link-input Decision 5, slash-menu Decision 2). Each
 * returns false while no list is open, so every key keeps its meaning then (Tab moves
 * the focus). Enter and Tab never accept during an input-method composition. Enter on
 * an available command row that takes no input accepts it and sends the input.
 */
export function inputCompletionBindings(commands?: CommandMenuDeps): KeyBinding[] {
  const tab = (view: EditorView): boolean => (view.composing ? false : acceptCompletion(view));
  const enter = (view: EditorView): boolean => {
    if (view.composing) return false;
    const row = commands ? commandRowOf(selectedCompletion(view.state)) : undefined;
    const runsAtOnce = row !== undefined && row.availability.ok && row.command.input === 'none';
    const accepted = acceptCompletion(view);
    if (accepted && runsAtOnce) commands?.submit();
    return accepted;
  };
  return [
    { key: 'Enter', run: enter },
    { key: 'Tab', run: tab },
    { key: 'ArrowDown', run: moveCompletionSelection(true) },
    { key: 'ArrowUp', run: moveCompletionSelection(false) },
    { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
    { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
    { key: 'Escape', run: closeCompletion },
    { key: 'Ctrl-Space', run: startCompletion },
  ];
}

/**
 * The extensions for the sources given: the completion (rows from each source, no
 * filtering by CodeMirror, no icons, no default keymap), its keymap at `Prec.highest`
 * and, with notes, the `#` accept. Put it before the chat's own keymap so its keys run first.
 */
export function inputCompletion({ notes, commands }: InputCompletionDeps): Extension[] {
  const override: CompletionSource[] = [];
  if (commands) override.push(commandSource(commands));
  if (notes) override.push(noteLinkSource(notes));
  return [
    autocompletion({
      override,
      icons: false,
      activateOnTyping: true,
      defaultKeymap: false,
      addToOptions: [
        { render: renderFolder, position: 60 },
        { render: renderCommandDescription, position: 55 },
        { render: renderCommandHint, position: 70 },
        { render: renderCommandTag, position: 90 },
      ],
      optionClass: commandRowClass,
    }),
    Prec.highest(keymap.of(inputCompletionBindings(commands))),
    ...(notes ? [Prec.highest(hashAccept(notes))] : []),
  ];
}
