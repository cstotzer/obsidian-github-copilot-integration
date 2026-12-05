# Proposal: note-link-hash-accept

## Why

Today `#` after a partial name in the chat input (`[[pla#`) lists headings only for a note the typed text names exactly, so to link a heading the user must pick the note first, move the caret back before `|` and type `#`, or type the full name. In Obsidian's own editor the natural move is to keep typing `#`. Christoph asked for it after note-link-input (PR 48): "as soon as i hit # i want the picker to accept the note as choice and display it's headings".

## What Changes

- While the `[[` note picker lists, or is about to list, notes, typing `#` at the end of the typed name accepts the highlighted note: the typed name becomes the note's full path (`[[Folder/Note#`), a `]]` already after the caret stays, the caret sits after `#`, and the note's heading list opens at once. Picking a heading inserts `[[Folder/Note#Heading|Label > Heading]]` as today.
- The highlighted row wins, also over a typed name that would resolve to another note.
- `#` stays plain text, with today's heading rule (exact path, then Obsidian's link resolution), when the picker shows no notes (no results, closed with Escape), for an empty query (`[[#`), in the middle of the typed name, and in the label after `|`.
- A note without headings: the same insert, no list opens.
- One Undo restores the text before the `#`.
- This replaces, for the case where a list of notes is on screen or about to open, note-link-input's design Decision 4 sentence "The first fuzzy match is not used". The highlighted row (or, before the list appears, the first ranked note) is the user's choice.

Out of scope: `@` mentions (`note-mentions`), label pills (`note-link-input-pills`), aliases, block links (`#^`), `[[#` for headings of the active note, `##` to search all headings, any other key accepting a row (such as `|`).

No settings are added or changed (plugin-settings). No log output is added or changed (diagnostics-logging): the `#` accept is not a finished link and writes no line; the heading pick keeps its `chat-session` debug line with kind `heading` (requirement "The note picker is logged without note names").

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "A heading of the note can be linked" gains the `#` accept of the highlighted note and its scenarios.

## Known gaps

- Fixes: none in the register.
- Partly fixes: none.
- Found: none so far.

## Impact

- `src/core/notes/note-picker.ts`: a pure decision for "does `#` accept, and what text replaces which range" (no CodeMirror).
- `src/ui/chat/note-link-completion.ts`: an input handler for `#` at `Prec.highest` in the picker's extensions; it reads the highlighted row, dispatches one transaction and reopens the list.
- `docs/architecture.md`: the note picker entries.
- Tests: `tests/note-picker.test.cjs`, `tests/note-link-completion.test.cjs`, `tests/chat-input.test.cjs`.
- No new library: `@codemirror/autocomplete` and `@codemirror/commands` are already externals. No ADR. No setting, no migration.
