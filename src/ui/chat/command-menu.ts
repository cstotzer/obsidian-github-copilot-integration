// The chat input's `/` menu, UI side (chat-commands, slash-menu design.md
// Decisions 2 and 6): the CodeMirror completion source over the command
// registry, the row renderers and what accepting a row does. Matching and
// parsing live in `core/commands/`; this module turns them into rows.
// `@codemirror/autocomplete` is Obsidian's own instance (an external).

import { pickedCompletion, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { matchCommands, type CommandMatch } from '../../core/commands/match';
import { commandQueryAt } from '../../core/commands/parse';
import { SOURCE_TAGS } from '../../core/commands/plugin-commands';
import type { CommandRegistry, CommandState } from '../../core/commands/registry';

/** What the `/` menu needs of the chat view. */
export interface CommandMenuDeps {
  registry: CommandRegistry;
  /** What decides whether a command can run now; read each time the menu lists. */
  state(): CommandState;
  /** Sends the input through the normal send path (Enter on a command that runs at once). */
  submit(): void;
}

/** The classes of a row (`styles.css`). */
export const COMMAND_ROW_CLASS = 'copilot-command-row';
export const COMMAND_UNAVAILABLE_CLASS = 'is-unavailable';
export const COMMAND_DESCRIPTION_CLASS = 'copilot-command-description';
export const COMMAND_HINT_CLASS = 'copilot-command-hint';
export const COMMAND_TAG_CLASS = 'copilot-command-tag';

/** Each command row's match, so a renderer and the keymap know whose row it is. */
const commandRows = new WeakMap<Completion, CommandMatch>();

/** The match behind a row, or undefined for a row of another source. */
export function commandRowOf(completion: Completion | null | undefined): CommandMatch | undefined {
  return completion ? commandRows.get(completion) : undefined;
}

/** `copilot-command-row`, plus `is-unavailable` for a command that cannot run now; nothing for other rows. */
export function commandRowClass(completion: Completion): string {
  const match = commandRows.get(completion);
  if (!match) return '';
  return match.availability.ok ? COMMAND_ROW_CLASS : `${COMMAND_ROW_CLASS} ${COMMAND_UNAVAILABLE_CLASS}`;
}

function span(view: EditorView, cls: string, text: string): Node {
  const el = view.dom.ownerDocument.createElement('span');
  el.className = cls;
  // A leading space keeps the row's text readable as one line ("/rename Rename this conversation [title]").
  el.textContent = ` ${text}`;
  return el;
}

/** The description, or the reason in its place on a dimmed row. */
export function renderCommandDescription(completion: Completion, _state: unknown, view: EditorView): Node | null {
  const match = commandRows.get(completion);
  if (!match) return null;
  return span(view, COMMAND_DESCRIPTION_CLASS, match.availability.ok ? match.command.description : match.availability.reason);
}

/** The input hint of a command that takes input, e.g. `[title]`. */
export function renderCommandHint(completion: Completion, _state: unknown, view: EditorView): Node | null {
  const match = commandRows.get(completion);
  if (!match?.command.inputHint) return null;
  return span(view, COMMAND_HINT_CLASS, match.command.inputHint);
}

/** The source's tag; none for the plugin's own commands. */
export function renderCommandTag(completion: Completion, _state: unknown, view: EditorView): Node | null {
  const match = commandRows.get(completion);
  const tag = match ? SOURCE_TAGS[match.command.source] : '';
  return tag ? span(view, COMMAND_TAG_CLASS, tag) : null;
}

/**
 * One accept: the command word becomes `/name ` (one space, none doubled when a
 * space follows), the caret after it. Insert only: a row never runs from here.
 */
function accept(name: string) {
  return (view: EditorView, completion: Completion, from: number, to: number): void => {
    const word = `/${name}`;
    const spaceFollows = view.state.doc.sliceString(to, to + 1) === ' ';
    view.dispatch({
      changes: { from, to, insert: spaceFollows ? word : `${word} ` },
      selection: { anchor: from + word.length + 1 },
      userEvent: 'input.complete',
      annotations: pickedCompletion.of(completion),
    });
  };
}

/** The completion source: command rows while the caret is in the first word and it starts with `/`; else null. */
export function commandSource(deps: CommandMenuDeps): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const query = commandQueryAt(context.state.doc.toString(), context.pos);
    if (!query) return null;
    const matches = matchCommands(deps.registry.list(), query.typed, deps.state());
    if (matches.length === 0) return null;
    const options = matches.map((match): Completion => {
      const completion: Completion = { label: `/${match.command.name}`, apply: accept(match.command.name) };
      commandRows.set(completion, match);
      return completion;
    });
    return { from: query.from, to: query.to, options, filter: false };
  };
}
