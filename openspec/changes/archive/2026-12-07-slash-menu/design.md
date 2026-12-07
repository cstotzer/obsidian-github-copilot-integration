# Design: slash-menu

## Context

See proposal.md for why. What the code has today (`release/1.5` at `edff863`):

- The chat input is a CodeMirror 6 editor on Obsidian's instances (ADR 0030, `src/ui/chat/chat-input.ts`). The `[[` note picker is the only completion: `noteLinkCompletion()` (`src/ui/chat/note-link-completion.ts:159`) adds `autocompletion({ override: [noteLinkSource] })`, its keymap at `Prec.highest` and the `#` accept input handler. The chat's own keys (`chatInputBindings`, `chat-input.ts:56`) do nothing while `completionStatus` is `active`.
- `@codemirror/autocomplete` 6.20.4 merges every `autocompletion()` config of one editor with `combineConfig` (`node_modules/@codemirror/autocomplete/dist/index.js:376`). `override` has no merge function, so two `autocompletion({ override })` with different source lists throw "Config merge conflict for field override" (`@codemirror/state` `combineConfig`, `dist/index.js:3006`). Checked in the installed code.
- Sending: `SendFlow.sendInput()` (`src/ui/chat/send-flow.ts:89`) trims the text at line 93, takes the selection chip, clears the input and queues the text while a turn runs (`sendOrQueue`, :125), else runs a turn. Every sent prompt is recorded for recall in `runTurnBody` (:215).
- Recall: `PromptHistory.fromThreads()` (`src/core/chat/prompt-history.ts:23`) reads user messages of every saved conversation; `record()` (:44) adds a prompt for this session.
- `MessageRole` already allows `'system'` (`src/core/chat/types.ts:8`), and the conversation file reader accepts it (`src/core/conversation-history/format.ts:45`), but the plugin never writes one. `MessageView` renders any non-assistant message as a user prompt (`src/ui/chat/message-view.ts:54`); Edit is offered only on `user` (:178).
- Nothing in the plugin replays saved messages into a prompt: Copilot remembers a conversation through its resumed session (ADR 0026). So anything kept only in the conversation file is never sent to the model.
- The actions the built-ins need exist: `Conversations.createNew()` (`src/ui/chat/conversations.ts:69`, which leaves the current conversation and so cancels its turn), `openHistory()` (:205), `openRename()` (:218) and `rename(id, name)` (:224).

## Goals / Non-Goals

**Goals:** one `/` menu frame that the CLI and skills sources (changes 2 and 3) join without changing the registry's shape; the plugin's four built-ins; a command block saved with the conversation and invisible to the model; the `[[` picker unchanged.

**Non-Goals:** any CLI call (nothing in this change touches the SDK or the `CopilotSession` port); queueing a command behind a running turn (declared, not built: Decision 7); fuzzy matching; a command palette outside the chat input.

## Decisions

### Accepted picks (Christoph, slash-menu draft 2026-12-07)

All quoted from the draft `drafts/slash-menu.md`, section 4, "decided 2026-12-07 00:00 Zurich (Christoph): all recommended picks S1 to S7 accepted" ("ok").

- **S1, Accepted.** Reusable prompts are skills only (P1); no `.prompt.md`. Affects this change only as an out-of-scope line.
- **S2, Accepted.** `/` opens the menu only at the start of the input, leading blank lines ignored.
- **S3, Accepted.** An unknown `/x` on Enter is blocked with a notice and the text kept.
- **S4, Accepted.** The CLI allowlist's first cut is change 2's; `/plan` and `/research` later.
- **S5, Accepted.** The plugin's built-ins are `/new`, `/help`, `/history`, `/rename`; no `/model`.
- **S6, Accepted.** A command's result is a transcript block, saved, not sent to the model.
- **S7, Accepted.** Editor actions in the menu later.

### Decision 1 (Q1, accepted by Christoph on 2026-12-06 (gate P)). Core holds the registry, parsing and matching; UI holds the menu, keys and the block

`src/core/commands/` (new folder; the `src/core/**/*.ts` lint block in `eslint.config.mjs:70` covers it, confirmed):

- `registry.ts`: the types and `CommandRegistry`.
  ```ts
  type CommandSourceId = 'plugin' | 'skills' | 'cli';           // fixed order
  type CommandInput = 'none' | 'optional' | 'required';
  type WhileBusy = 'run' | 'queue' | 'unavailable';
  interface CommandState { busy: boolean; hasConversation: boolean }
  type Availability = { ok: true } | { ok: false; reason: string };
  interface Command {
    name: string; aliases: readonly string[]; description: string;
    inputHint?: string; input: CommandInput; source: CommandSourceId;
    whileBusy: WhileBusy;
    available(state: CommandState): Availability;
    run(input: string, ctx: CommandContext): Promise<CommandResult>;
  }
  type CommandResult =
    | { kind: 'none' }                                        // it acted (new, history, rename)
    | { kind: 'block'; markdown: string }                     // a command block (help; CLI `text`)
    | { kind: 'turn'; prompt: string; display: string };      // sent as a turn (skills; CLI `agent-prompt`)
  interface CommandSource { id: CommandSourceId; commands(): readonly Command[]; onChange?(listener: () => void): () => void }
  ```
  `CommandRegistry` holds the sources, keeps them in the fixed order (plugin, skills, cli) whatever order they register in, rebuilds its list when a source reports a change (debug log, Decision 9), and answers `find(name)` (name or alias, case-insensitive) and `list()`. The first registered command wins a name clash, so a CLI command can never shadow a built-in; the loser is logged at warn by the later change that can cause it (none can here).
- `parse.ts`: `parseCommandLine(raw)` → `null` (not a command: send as text) or `{ name, input, nameFrom, nameTo }`; and `commandQueryAt(doc, caret)` for the menu (Decision 2). Rules in Decision 3.
- `match.ts`: `matchCommands(list, typed, state, limit = 10)` → rows in menu order: exact prefix of the name or an alias first, then names, aliases or descriptions containing the typed text; inside each group by source order, then by name. Each row carries the availability for `state`.
- `plugin-commands.ts`: the plugin's source, built from a `PluginCommandActions` port (`newConversation()`, `openHistory()`, `renameTo(title)`, `openRename()`), and `helpMarkdown(registry, state)` for `/help`.

**The `[[` picker's ordering is not reused.** Its "prefix, then contains" lives inside `NotePicker.ranked()` (`src/core/notes/note-picker.ts:146`), private, over note entries, and its second tier is fuzzy through Obsidian's `prepareFuzzySearch` (a port). Commands are a list of tens, matched on name, alias and description; a 20-line plain matcher in `match.ts` is clearer than lifting a note-specific method. Nothing moves out of `note-picker.ts`.

`src/ui/chat/`:
- `command-menu.ts`: the `/` completion source over `matchCommands`, the row renderers (`addToOptions`), the dimmed class (`optionClass`), and what accepting a row does.
- `input-completion.ts`: the one `autocompletion()` with both sources and the shared keymap (Decision 2).
- `command-runner.ts`: runs a parsed command (availability, timing, logging, error notice) and turns its result into a command block or nothing; the chat view gives it the actions.
- `renderers/command-block.ts`: the block's look (Decision 4).

Wiring in `main.ts` and `chat-view.ts`: one `CommandRegistry` per chat view (sources of later changes depend on the view's session), with the plugin source built from the view's `Conversations`.

Alternative considered: a registry on the plugin, shared by all views. Rejected because the CLI source's list depends on the session of the conversation a view shows.

### Decision 2 (Q2, accepted by Christoph on 2026-12-06 (gate P)). One completion, two sources, one keymap

`inputCompletion({ notes?, commands? })` in `src/ui/chat/input-completion.ts` returns:

```ts
autocompletion({
  override: [commandSource(commands), noteLinkSource(notes)],   // each returns null off its trigger
  icons: false, activateOnTyping: true, defaultKeymap: false,
  addToOptions: [ {render: renderFolder, position: 60},          // `[[` rows (unchanged)
                  {render: renderCommandDescription, position: 55},  // `/` rows: description
                  {render: renderCommandHint, position: 70},         // `/` rows: hint
                  {render: renderCommandTag, position: 90} ],   // each renders null for the other source's rows
  optionClass: (c) => commandRowClass(c),                        // `copilot-command-row` (+ `is-unavailable`) or ''
}),
Prec.highest(keymap.of(inputCompletionBindings(commands))),
Prec.highest(hashAccept(notes)),                                 // only with `notes`
```

- **Which source is active.** The `/` source answers only when `commandQueryAt` finds the caret inside the first word of the first non-blank line and that word starts with `/` at column 0. The `[[` source answers only inside a `[[…` query (`linkQueryAt`, unchanged). The caret cannot be in both, so at most one returns rows. Both return `filter: false` (CodeMirror keeps a `filter: false` result in the source's order, `sortOptions` at `dist/index.js:786`), so the order is `matchCommands`'s. Each row is tagged in a module `WeakMap` (as `folders` and `noteRows` are today) so a renderer and the keymap know whose row it is.
- **Keymap.** `noteLinkBindings()` becomes `inputCompletionBindings(commands)` (moved to `input-completion.ts`, same keys, same order). Only Enter changes: when the selected row is a command row that takes no input and is available, Enter accepts it and then calls `commands.submit()`, which sends the input through the normal send path (Decision 3). For every other row Enter is `acceptCompletion` as today. Tab is always `acceptCompletion` (insert only). Up, Down, PageUp, PageDown, Escape and Ctrl-Space are unchanged. All of them still decline during a composition and while no list is open.
- **What moves.** `note-link-completion.ts` keeps `noteLinkSource`, `renderFolder`, `FOLDER_CLASS`, `hashAccept`, the auto-pairing helpers and `NoteLinkCompletionDeps`; `noteLinkCompletion()` and `noteLinkBindings()` go (replaced by `inputCompletion` and `inputCompletionBindings`). `chat-input.ts` keeps `completion?: NoteLinkCompletionDeps` as it is and adds `commands?: CommandMenuDeps`; with either present it adds `inputCompletion(...)` where `noteLinkCompletion(...)` was. So the `[[` tests (`tests/note-link-completion.test.cjs`, `tests/chat-input.test.cjs`) stay green **unchanged**: they import `noteLinkSource`, `renderFolder`, `hashAccept`-backed behaviour and `chatInputState` with `completion: pickerDeps()`, and the keymap layer test (`chat-input.test.cjs:141`: picker layer first with Tab and Ctrl-Space, one input handler) still holds. No `[[` test imports `noteLinkCompletion` or `noteLinkBindings` (grep: only `chat-input.ts` uses them).
- **Accepting a `/` row** applies one transaction: the first word becomes `/name ` (one space, no doubled space if one follows), caret after it, `pickedCompletion` annotation. A click is the same apply (insert only).
- **CodeMirror quirks found (6.20.4).** (1) The `override` merge conflict above: hence one `autocompletion()`. (2) `interactionDelay: 75`: for 75 ms after the list opens, `acceptCompletion` declines, so Enter falls to the chat's keymap, which swallows it while the list is `active` (today's behaviour, `chat-input.ts:58`): a fast `/new` + Enter does nothing instead of sending `/new` as text. Kept: it is safe, and a second Enter works. (3) `maxRenderedOptions` is one value for both sources (100); the 10-row limit is applied by `matchCommands`, not by CodeMirror. (4) A completion has no per-option attributes other than the class from `optionClass`; the row's accessible name comes from its text content (Decision 6).

Alternative considered: two `autocompletion()` extensions in separate compartments. Rejected: the facet merges across compartments too, so it conflicts the same way.

### Decision 3 (Q3, accepted by Christoph on 2026-12-06 (gate P)). The send path checks for a command first

- **Where.** `SendFlow.sendInput()` reads `input.text` raw and calls `parseCommandLine(raw)` **before** the trim and before the "no active conversation" check and the queue. A parsed command goes to `CommandRunner.run(parsed)`; `null` continues to today's path unchanged.
- **The rules of `parseCommandLine`.** Skip leading lines that are empty or whitespace only. If the first other line starts with `/` at column 0, its first word (up to whitespace or the end) is the command word; the rest of the text after one separating space (later lines included) is the input, with surrounding whitespace removed. The word is a command form only if it matches `/[A-Za-z][A-Za-z0-9_-]*`. A first line that starts with a space or tab is not a command (the escape S3 promises). A word holding a further `/` or other characters (`/Users/me`, `/2026`, `//`) is not a command form and is sent as text (Decision 8). A command form whose name `find()` does not know is **unknown**.
- **Unknown.** The "unknown" notice (Texts, below; the draft's text). The text stays; nothing else happens. Debug log with the name (Decision 9).
- **Known, not available now.** The "can't run now" notice (Texts). The text stays.
- **Known and available.** The input is cleared, the prompt walk ends, the raw text (trimmed) is recorded for recall with `PromptInput.record()`, the command runs. **The selection chip and the context chips are not taken**: they stay for the next message (a command is not a message; the chip would otherwise vanish without being sent anywhere). `/new` then leaves the conversation as the button does, which handles the chip as today.
- **A run that throws** (or returns a result this change cannot handle): error log (Decision 9) and the "failed" notice (Texts); the input stays cleared.
- **While a turn runs.** `whileBusy: 'run'` runs at once (every built-in). `'unavailable'` is the not-available case above. `'queue'` is declared for change 2 (Decision 7).
- **Recall.** `record()` keeps a command for this Obsidian session, as for any sent prompt. After a restart `fromThreads()` reads only user messages, so commands are gone, and a command block (role `system`) is never a prompt. This keeps the conversation file free of the command text for `/rename` and `/history` (they leave no block) and needs no change to the recall requirement.

### Decision 4 (Q4, accepted by Christoph on 2026-12-06 (gate P); extended by gate-P finding F4). A command block is a `system` message holding one `command` item

- **Transcript item (ADR 0019).** A new kind in `TranscriptItem`: `CommandItem { kind: 'command'; id; name; source; typed: string; markdown: string; at; truncated?: number }`. ADR 0019's consequence "every capability that adds to a reply adds a kind" and its context line "chat-commands: command results" are followed; a renderer `renderers/command-block.ts` draws it.
- **Message.** The block lives in `thread.messages` as `{ role: 'system', id, content: markdown, timestamp, items: [commandItem] }`, appended at the end of the conversation when the command finishes (after a streaming reply too, if one runs). `content` holds the result's Markdown so a version without the kind still shows something readable.
- **Look.** Like a quiet tool block: a header row with the command as typed (`/help`) and a chevron, the result below rendered as Markdown, expanded when added and after reopening; a click on the header collapses it (not saved). No Copy, Insert, Edit or Regenerate; the time in the footer as on every message.
- **Saved form.** As live; `markdown` cut at `SAVED_OUTPUT_MAX` (2,000) with `truncated` holding the dropped count. `isSavedItem` learns `command` (`typeof markdown === 'string' && typeof name === 'string'`); a malformed one is dropped on its own, and a `system` message whose only item was dropped is dropped too (chat-commands, "A block that cannot be read").
- **Format version stays 1.** An older plugin (1.5.0-dev.x) reads the file: `ROLES` already accepts `system`; `isSavedItem` keeps the unknown kind `command` (shown as nothing); `MessageView` shows the `system` message like a user prompt with its `content`, without Edit; `regenerableReplyId` then offers no Regenerate on a reply followed by a block; recall and title ignore it. It saves the message back unchanged (unknown keys kept). Nothing is lost or misread, so raising `CONVERSATION_FORMAT` (which would make every conversation with a `/help` read-only in older versions, "A conversation saved by a newer version is not overwritten") is not worth it.
- **Never sent, no rewind point (ADR 0028).** Nothing replays messages into a prompt (Context), so the block never reaches the model. It has no `cli` record, so it is never a rewind target; `planEdit` only plans for `user` messages.
- **Edit and Regenerate step over it.** Edit removes the edited message and everything after it, blocks included (`dropFrom`, unchanged). `regenerableReplyId` looks at the last message **that is not `system`**: a reply followed only by blocks still offers Regenerate, and regenerating drops from its user message on, blocks included (same rule as Edit).
- **Conversation's own messages.** A helper `ownMessages(thread)` (user and assistant only) in `src/core/chat/types.ts` is used where "messages" means the conversation's content: `Conversations.createNew()` ("is the current one empty"), the store's empty-at-load removal (`store.ts:183`), `lastActivity()` (retention: a block is not activity; `thread.updated` is not changed by a block either), the "earlier turns" divider count (`session-manager.ts:217`), and `ConversationStore.summaries()` (`src/core/conversation-history/store.ts:332`), which feeds the history list (`src/ui/chat/conversations.ts:208`, `history-modal.ts:45`) and the conversation shown after a delete (`conversations.ts:108`): a help-only conversation is not listed in the history and is never "the other conversation that has messages" (gate-P finding F4). Title (`titles.ts:30`) and recall already read only `user`. Delete keeps working on every conversation (a help-only conversation that is current can still be deleted from its toolbar).
- **Message count (gate-P finding F4, the review's pick, accepted by Christoph on 2026-12-06 (gate P)).** The history's message count counts only the conversation's own messages: `summarize()` (`src/core/conversation-history/titles.ts:71`) and the index's `messageCount` (`serializeIndex`, `src/core/conversation-history/format.ts:199`) use `ownMessages(thread).length`, so the number matches what "messages" means everywhere else. The index is rebuilt from the conversations whenever it is written, so no migration is needed; an older plugin reading the index only shows the number.

### Decision 5 (Q5, accepted by Christoph on 2026-12-06 (gate P)). Only `/help` leaves a block

`/new`, `/history` and `/rename` change something the user sees at once (a new empty conversation, the picker, the toolbar title); a block saying so would be noise, and in `/new`'s case would land in the conversation just left. `/help`'s result is information with nowhere else to go. Change 2's `text` results also become blocks.

### Decision 6 (Q6 and Q7, accepted by Christoph on 2026-12-06 (gate P)). Dimmed rows, keyboard, input methods and screen readers

- **Dimmed row.** `optionClass` adds `is-unavailable`: the name and description at `--text-faint`, and the reason in place of the description, in italics ("after the reply"). It stays selectable (so the user can read it with the keyboard). Enter or Tab on it only inserts `/name ` (never runs, even for a no-input command); sending it then shows the "can't run now" notice. Rationale: a notice from the menu itself would fire on every Enter while the user only meant to pick.
- **Input methods.** Every accept key declines while `view.composing` (as the `[[` keys do today), and the chat's Enter does too (`chat-input.ts:58`), so the Enter that confirms a composition neither accepts a row nor runs a command. A (human) check with a real IME joins the existing ones (proposal, Known gaps).
- **Screen readers.** CodeMirror's list is a `listbox` of `option`s with `aria-selected`; the option's accessible name is its text: "/rename Rename this conversation [title]" (plus "Skill" or "Copilot CLI" later, plus the reason on a dimmed row). The tag is text, not an icon. The command block's header is a `button` with `aria-expanded`.

### Decision 7 (accepted by Christoph on 2026-12-06 (gate P)). How later sources plug in

- **CLI (change 2).** A `CommandSource` with `id: 'cli'` built over the `CopilotSession` port; each allowlisted command maps `allowDuringAgentExecution: false` to `whileBusy: 'queue'`, `availableAtSessionStart: false` to `available: { ok: false, reason: 'needs a conversation' }` before the first message; `run` returns `block` for `text` (ANSI stripped with the existing `stripAnsi`, `src/core/chat/transcript/ansi.ts`) and `turn` for `agent-prompt`. It reports `commands.changed` through `onChange`.
- **Queueing (`whileBusy: 'queue'`).** Change 2 adds it: `sendInput` queues the raw text as today's queue does, and the queue's dequeue path (`SendFlow.sendText`) calls the same `parseCommandLine` + runner before running a turn. This change's runner treats `'queue'` as not available ("after the reply"), so nothing can queue a command by accident.
- **Turn results (`kind: 'turn'`).** Changes 2 and 3 add the handling: the runner sends `prompt` through `sendOrQueue` with the user message showing `display`. This change's runner logs a `turn` result at error ("not supported yet") and shows the failure notice; no built-in returns one.
- **Skills (change 3).** A source with `id: 'skills'`, rows tagged "Skill", `run` returning `turn`.
- The registry's types above do not change for either.

### Decision 8 (Q8, accepted by Christoph on 2026-12-06 (gate P)). A first word that cannot be a command name is text

S3 blocks an unknown `/x`. Without this rule a message that starts with a path or a number (`/Users/me/notes is empty`, `/2026 plan`) would be blocked as an unknown command, though no command can have that name. A command name starts with a letter and holds only letters, digits, `-` and `_` (`[A-Za-z][A-Za-z0-9_-]*`; the CLI's names fit: `compact`, `list-dirs`). A first word outside that shape (`/Users/me`, `/2026`, `//`, `/help?`) is sent as text; only a first word in that shape that no command registers is unknown. The leading-space escape still works for everything else. The chat-commands requirement "An unknown command is not sent" states this as behaviour (gate-P finding F2).

### Decision 9 (Q9, accepted by Christoph on 2026-12-06 (gate P)). Logging, and dotted sub-sources

Source `chat-commands` (ADR 0015). **ADR 0015's naming rule does not allow a dotted sub-source as written**: a source is "the capability name from `openspec/config.yaml` … or the module name for code without one", and no source today has a dot. Pick: changes 2 and 3 log under `chat-commands` too and say which source in a detail (`{ source: 'cli' }`), as every line here already does. That keeps ADR 0015 unchanged and needs no decision in those changes. (Alternative: amend ADR 0015 to allow `<capability>.<part>`; only worth it if the log level ever becomes per source.)

### Texts

The exact strings the specs describe (gate-P finding F3: specs describe them, this table holds them). The `/rename` description and hint, the source tags and the three notices come from the plan as reviewed; the descriptions of `/new`, `/help` and `/history` are new in UPDATE-1 (worded after the toolbar buttons and Obsidian commands) and were accepted by Christoph at gate P (2026-12-06).

| Where | Text |
| --- | --- |
| `/new` description | Start a new conversation |
| `/help` description | Show the commands |
| `/history` description | Open the conversation history |
| `/rename` description, hint | Rename this conversation · `[title]` |
| `/help` block heading for the plugin's commands | Plugin |
| Source tags (changes 2 and 3) | Skill · Copilot CLI |
| Notice, unknown command (Decision 3, the draft's text) | Unknown command /x. Type / to see the commands; start with a space to send it as text. |
| Notice, cannot run now (Decision 3) | /name can't run now: <reason>. |
| Notice, failed (Decision 3) | /name failed. See the log. |

Design note (after archive, 2026-12-07): items 1 and 2 are wording fixes from VERIFY-1's suggestions; no behaviour changed, no re-verify (Christoph's rule).

### ADR

[ADR 0039](../../../docs/adr/0039-the-plugin-owns-the-slash-menu-and-sources-register-commands.md) (Accepted by Christoph on 2026-12-06, gate P): the plugin interprets every `/`; nothing passes to the CLI by default; a CLI command is reachable only through an allowlisted source; sources register into one core registry in a fixed order. It records option B's boundary for changes 2 and 3 and every later source.

### Architecture (ADR 0011)

- `src/core/commands/` (new): registry, parse, match, plugin commands. No imports from Obsidian, the SDK, CodeMirror or Node. Port: `PluginCommandActions` (implemented in `src/ui/chat/`).
- `src/core/chat/transcript/items.ts`, `saved.ts`: the `command` kind. `src/core/chat/types.ts`: `ownMessages`.
- `src/ui/chat/`: `input-completion.ts`, `command-menu.ts`, `command-runner.ts`, `renderers/command-block.ts`; `send-flow.ts`, `chat-input.ts`, `message-view.ts`, `chat-view.ts` changed.
- `src/main.ts`: nothing new beyond what the chat view needs (the registry is built per view in `chat-view.ts` from its `Conversations`); if `main.ts` must pass anything, it is the logger source.
- No adapter. Nothing calls the SDK.

### Platforms

No platform difference: the change runs entirely in the renderer. Keys: CodeMirror maps Enter, Tab and Escape the same on Windows, macOS and Linux.

## Libraries considered

- **`@codemirror/autocomplete`** (Obsidian's instance, already an external, 6.20.4): one shared `autocompletion()` with two sources. No new dependency. Chosen.
- **Filtering:** a plain prefix-then-contains matcher in `match.ts`; the `[[` picker's ranking is note-specific (Decision 1). Obsidian's `prepareFuzzySearch` only if fuzzy matching turns out to be wanted. **fuse.js** rejected (a dependency for a list of tens).
- **ANSI:** `stripAnsi` already in `src/core/chat/transcript/ansi.ts`, for change 2. **`strip-ansi`** rejected (ESM-only, one function).
- **No argument parser:** a command gets one raw input string (the CLI's `invoke` takes one too). `string-argv`, `shell-quote` not needed.
- **Obsidian `EditorSuggest`** rejected: it is for the note editor, not a CodeMirror instance in a view. **`FuzzySuggestModal`** rejected: a modal, not an inline menu. **`AbstractInputSuggest`** rejected: a second popup beside CodeMirror's own would fight it for keys.
- **SDK `interaction.commands`** (host-registered `kind: client` commands) rejected for the built-ins: they would make the CLI list and route the plugin's own commands, and nothing here should reach the CLI.

Nothing new is added.

## Log points

| Source | Level | What | Redaction |
| --- | --- | --- | --- |
| `chat-commands` | debug | "Command registry rebuilt" `{ plugin: 4 }` (count per source; at view start and on a source's change) | none needed (counts) |
| `chat-commands` | debug | "Command input" `{ name, input }` before a run | input passed as a detail, so the logger's structural and pattern redaction sees it; debug only |
| `chat-commands` | debug | "Unknown command" `{ name }` | the typed word only, never the rest |
| `chat-commands` | info | "Command run" `{ name, source, result, durationMs }` (`result`: none, block, turn, unavailable) | never the input |
| `chat-commands` | error | "Command failed" `{ name, source }` + the error as a detail | the error through redaction |
| — | — | Menu opening, filtering, typing, row selection | not logged |

Each gets a test with the recording `Log` fake (tasks.md).

## Evidence: requirements this change touches, tests first

| Requirement (spec) | Today | Planned | Test (today's, kept green; new ones in tasks 1.1) |
| --- | --- | --- | --- |
| Typing [[ … offers notes (chat-session) | `note-link-completion.ts:60` | same function, wired by `input-completion.ts` | `tests/note-link-completion.test.cjs:39`–`:129` |
| Keys act on the note picker (chat-session) | `note-link-completion.ts:106`, `chat-input.ts:56` | `input-completion.ts` `inputCompletionBindings`, `chat-input.ts:56` | `tests/chat-input.test.cjs:141`, `:313`–`:350` |
| `#` accept (chat-session, note-link-hash-accept) | `note-link-completion.ts:127` | unchanged, added by `inputCompletion` | `tests/note-link-completion.test.cjs:291`–`:353` |
| Auto-pairs brackets (chat-session) | `note-link-completion.ts:215` | unchanged | `tests/note-link-completion.test.cjs:159`–`:214` |
| The user sends a message (chat-session) | `send-flow.ts:89`–`:117` | `send-flow.ts` `sendInput`, command check first | `tests/send-flow.test.cjs`; new 1.1: `/x` and ` /x` are sent as text today |
| Messages typed while a turn runs wait in a queue (chat-session) | `send-flow.ts:125` | unchanged for text | `tests/chat-queue.test.cjs` |
| Up and Down recall earlier prompts (chat-session) | `prompt-history.ts:23`, `:44` | unchanged (+ `record` of commands) | `tests/prompt-history.test.cjs`, `tests/prompt-input.test.cjs`; new 1.1: a saved `system` message is not recalled |
| A conversation is saved / reopened (conversation-history) | `format.ts:111`, `:143` | `format.ts` + `saved.ts` `command` kind | `tests/conversation-format.test.cjs`, `tests/transcript-saved.test.cjs`; new 1.1: a `system` message with an unknown item kind round-trips unchanged today |
| A malformed saved message is dropped (conversation-history) | `format.ts:51` | unchanged | `tests/conversation-format.test.cjs` |
| The user starts a new conversation (conversation-history) | `conversations.ts:69` | `ownMessages` | `tests/conversations.test.cjs` |
| Empty conversations are removed at load | `store.ts:183` | `ownMessages` | `tests/conversation-store.test.cjs` |
| Retention last activity | `retention.ts:34` | `ownMessages` | `tests/conversation-retention.test.cjs` |
| The user finds an earlier conversation in the history (conversation-history) | `store.ts:332` (`summaries`), `titles.ts:71` (`summarize`), `format.ts:199` (index count) | `ownMessages` for the filter and the count | `tests/conversation-store.test.cjs`, `tests/conversation-titles.test.cjs` |
| Deleting the conversation on screen shows another (conversation-history) | `conversations.ts:108` | unchanged (reads `summaries()`) | `tests/conversations.test.cjs` |
| The last reply offers Regenerate (chat-controls) | `message-regenerate.ts:13` | skips trailing `system` | `tests/message-regenerate.test.cjs`; new 1.1: today a trailing `system` message takes Regenerate away (pins what 3.x changes) |
| Edit removes the message and the ones after it (chat-controls) | `src/core/chat-session/message-edit.ts:29` (`planEdit`), `:74` | unchanged | `tests/message-edit.test.cjs` |
| Enter that confirms a composition does not send (chat-session) | `chat-input.ts:58` | unchanged | `tests/chat-input.test.cjs:107`, `:333` |

Tests run on the real CodeMirror libraries where the chat input tests already do (`@codemirror/state`, `view`, `commands`, `autocomplete` from `node_modules`).

## Risks / Trade-offs

- [A fast `/new` + Enter within 75 ms of the menu opening does nothing] → kept (Decision 2, quirk 2); a second Enter works. Same as the `[[` picker today.
- [Commands run during a turn append their block after the streaming reply] → acceptable: the block shows when it was run; Regenerate skips it.
- [An older plugin shows a `/help` block as a user-styled bubble] → readable, not editable, nothing lost (Decision 4). Release notes mention it for downgrades.
- [`/` at the start of a message the user meant as text now needs a leading space] → the notice says so; paths are sent as text (Decision 8).
- [The registry's shape is designed before its second source exists] → Decision 7 maps every field the CLI's `SlashCommandInfo` and the skills provider need, from the research findings; change 2 re-checks against the running CLI.

## Migration Plan

No settings, no settings version, no conversation format change. Rollback: a downgrade keeps `/help` blocks readable (Decision 4).

## Open Questions

None. Decisions 1 to 9 and ADR 0039 were accepted by Christoph on 2026-12-06 (gate P), with findings F1 to F5 folded in by UPDATE-1.
