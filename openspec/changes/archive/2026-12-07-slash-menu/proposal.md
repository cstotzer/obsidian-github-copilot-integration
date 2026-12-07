# Proposal: slash-menu

## Why

The chat has no commands: starting a new conversation, opening the history or renaming one needs the toolbar or the command palette, and typing `/new` sends it to the agent as a prompt. FR-16 asks for a `/` menu of commands. The maintainer decided on 2026-11-29 (open question 4, option B) that the plugin owns every `/`: a `/x` typed into a Copilot session is plain text, not a command, and passing CLI commands through by default could switch the session to allow-all. This change builds that frame, with the plugin's own commands only, so the later changes `slash-cli-commands` and `vault-skills` only add a source.

## What Changes

- **Typing `/` as the first character of the chat input** (leading blank lines ignored) opens a menu of commands, filtered as the user types, worked with the keys and the mouse like the `[[` note picker. A `/` anywhere else stays text (`Notes/2026`, `and/or`). Escape closes the menu and keeps what was typed.
- **Menu rows** show `/name` in bold, the description, the input hint dimmed (`/rename [title]`) and a source tag on the right (none for the plugin's own). Exact prefix matches on a name or alias come first, then other matches; inside each group the plugin's commands, then skills, then Copilot CLI commands. At most 10 rows. A command that cannot run now is dimmed with its reason.
- **Accepting a row** (Enter, Tab or a click) inserts `/name ` with the caret after it. Enter on a command that takes no input runs it at once; Tab only inserts.
- **Sending `/name input`** runs the command instead of sending a message: the input clears and the text can be recalled with Up. An unknown `/x` is **not sent**: a notice says so, how to see the commands, and that starting with a space sends it as text; the text stays in the input. Text that starts with a space, or whose first word cannot be a command name (`/Users/me`, `/2026 plan`), is sent as a message.
- **Four built-in commands**, each running what already exists as a button or Obsidian command: `/new` (new conversation, cancels a running reply as the button does), `/help` (lists the commands available now, by source), `/history` (opens the conversation picker), `/rename [title]` (renames; without a title opens the rename dialog). They work while a reply runs.
- **`/help` writes a command block into the conversation**: a quiet, collapsible block with the command and its result, saved with the conversation, never sent to the model, not editable or regenerable. A conversation's title, prompt recall after a restart, its "empty" state, the history list and its message count, and the retention clock ignore command blocks.
- **One command registry in core** that sources register into in a fixed order (plugin, skills, Copilot CLI). Each command carries name, aliases, description, input hint, whether it takes input, whether it can run now (with a reason), what it does while a reply runs, and how it runs; a run returns a result kind (nothing, a block, or a turn). Only the plugin's source exists in this change.
- **One input completion** holds both the `[[` note picker and the `/` menu; the note picker behaves as today.
- **The capability `chat-commands`** is added to `openspec/config.yaml`'s capability list in this change. The maintainer decided the name in the slash-menu draft, accepted on 2026-12-07 ("Capability `chat-commands` (new spec)").

**Out of scope** (named so nobody builds them by accident):
- the Copilot CLI source and every CLI command (`slash-cli-commands`), including `/compact`, `/context`, `/usage`, `/env`, `/mcp`; any CLI command outside that change's allowlist; CLI `/model`, `/clear`, `/help`;
- queueing a `/` command behind a running reply (the CLI source's need; the registry only declares it, design.md Decision 7);
- skills, prompt files and `skills.provider` (`vault-skills`); `.prompt.md` is never supported (pick S1);
- editor actions in the menu (pick S7, later); agents (`custom-agents`, M2); MCP prompts (`mcp-servers`, M2);
- `/model` (pick S5), `/plan`, `/research` (pick S4);
- `#` as a trigger; `@` mentions (`note-mentions`);
- the SDK's host-registered commands (`interaction.commands`, `kind: client`): the plugin's commands run in the plugin and never reach the CLI;
- the known gap "Escape in the chat input with no picker open … moves focus into the open note".

**Settings (plugin-settings):** none added or changed. **Log output (diagnostics-logging):** new source `chat-commands`: debug when the registry is rebuilt (count per source) and with a run's input (through redaction); info per command run (name, source, result kind, duration; never the input); error when a built-in command throws. Menu filtering and typing are not logged (design.md, Log points).

## Capabilities

### New Capabilities

- `chat-commands`: the `/` menu in the chat input, the command registry and its sources, running a typed command, unknown commands, the built-ins `/new`, `/help`, `/history`, `/rename`, command blocks in the conversation, and command logging.

### Modified Capabilities

- `chat-session`:
  - MODIFIED "The user sends a message from the chat input" (input that starts with `/` and a command name is handled as a command instead; a leading space or a first word that cannot be a command name is sent as usual).
  - "Up and Down recall earlier prompts" is unchanged: a command run is recalled until Obsidian restarts (specified in chat-commands); a command block is not a prompt, so after a restart only sent prompts come back, as today.
- `conversation-history`:
  - MODIFIED "The user starts a new conversation" and "Empty conversations are removed at load" (a conversation that holds only command blocks counts as without messages).
  - MODIFIED "The retention limit measures age from a conversation's last activity" (a command block is not activity).
  - MODIFIED "The user finds an earlier conversation in the history" (a conversation that holds only command blocks is not listed; the message count leaves blocks out) and "Deleting the conversation on screen shows another" (such a conversation is not shown next).
- `chat-controls`:
  - MODIFIED "The last reply offers Regenerate" (command blocks after the last reply do not take Regenerate away; regenerating removes them with the turn).

## Known gaps

- **Fixes:** none. **Partly fixes:** none.
- **Leaves open on purpose:** "Escape in the chat input with no picker open and no turn running moves focus into the open note." The `/` menu's Escape closes only the menu, as the `[[` picker's does.
- **Finds:** a (human) check of a real input method with the `/` menu open (the Enter that confirms a composition must not run a command), to go with the existing IME checks owed for note-link-input; covered by unit tests only.

## Impact

- New `src/core/commands/`: the registry and its types (`registry.ts`), parsing `/name input` and matching (`parse.ts`, `match.ts`), the plugin's built-ins and `/help`'s text (`plugin-commands.ts`).
- `src/core/chat/transcript/items.ts`, `saved.ts`: a `command` item kind; `src/core/chat/types.ts`: a helper for the conversation's own messages (user and assistant); `src/core/conversation-history/` (`format.ts`, `store.ts`, `retention.ts`, `titles.ts`), `src/core/chat/prompt-history.ts`, `src/core/chat-session/message-regenerate.ts` and `session-manager.ts` use it.
- New `src/ui/chat/input-completion.ts` (the one `autocompletion()` with the `[[` and `/` sources and their shared keymap) and `src/ui/chat/command-menu.ts` (the `/` source and rows); `note-link-completion.ts` keeps its source, folder line and `#` accept and hands them over; `chat-input.ts` gains a `commands` option.
- `src/ui/chat/send-flow.ts`: the command check before the trim and the queue; new `src/ui/chat/command-runner.ts` runs a command and writes its block; `message-view.ts` and a renderer in `src/ui/chat/renderers/` show the block; `chat-view.ts` and `src/main.ts` wire the built-ins.
- `styles.css`: menu rows, dimmed rows, source tag, the command block.
- `docs/architecture.md`; `AGENTS.md` (one pitfall line: one `autocompletion()` per chat input); ADR 0039 (Accepted by Christoph on 2026-12-06, gate P): "The plugin owns the `/` menu; sources register commands".
- No new library, no setting, no settings migration, no conversation file format change (design.md Decision 4).
