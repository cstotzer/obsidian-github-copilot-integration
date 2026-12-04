# Proposal: note-link-display

## Why

The product rule (Christoph, 2026-12-04): users never see `.md`. Every note the plugin itself shows is a clickable link to that note, named by its folder part only when that is needed to tell it apart from another note. Only raw tool input and output stay as they are.

Today the plugin names notes in five different ways:
- the approval card's main line and its answered line show the argument path, `Projects/Plan.md` (`src/ui/chat/renderers/permission.ts` 55, 201);
- the write card header is `Projects/Plan.md · new note · 5 lines` (`permission.ts` 285);
- the undo notices say "Moved Projects/Ideas.md to the trash." (`undoNoticeText`, `src/core/vault-tools/journal.ts` 61);
- a removed tool path gives "File not found: Projects/Plan.md" (`src/ui/chat/note-actions.ts` 83);
- the tool row, the context chips, the restore chip, the queued message's selection and the labels under a sent message show the bare file name, so two notes called `Plan` look the same (`noteNameOf` in `blocks.ts` 290, `context-chips.ts`, `selection-label.ts`, `context-labels.ts`).

This is the first of four changes (`note-link-display`, `note-link-replies`, `note-link-guidance`, `note-link-create`, then `note-link-input`) that give a note one identity everywhere.

## What Changes

- **One note identity in core.** A pure formatter gives every note path its **canonical link**, the full path from the vault root without `.md` (`Tools/File Formats/Pipapo`), and its **label**, the shortest unique name: the file name, with folder parts added from the right only while another note shares the shorter name (`Pipapo`, or `File Formats/Pipapo`). It works for a note that does not exist yet. Labels are case-insensitive as Obsidian's link resolution is, and do not follow Obsidian's "New link format" setting. A name index built from the vault's notes is rebuilt lazily after a note is created, deleted or renamed.
- **One UI element.** Every surface below draws the note as an Obsidian internal link: the label as its text, the canonical link as its target, the unresolved look when the note does not exist, hover preview and Cmd/Ctrl-click as other chat links.
- **Surfaces:**
  - the approval card's main line and its "Allowed once" line, for a vault tool whose main argument names a note (read, edit, create); a vault tool's main argument that names no note in the scope shows as written without `.md`, as plain text;
  - the write card header (`Pipapo · new note · 5 lines`, a new note in the unresolved look; one line reads `1 line`, not `1 lines`);
  - the undo notices ("Undid the agent's edit of Pipapo.") with the note as a link; once it was trashed or is missing, the link shows unresolved, and a click never creates it but says the note was not found;
  - "File not found" for a removed tool path becomes "Note not found: Pipapo" for a note (still no link, still never creates a file); other files keep their path;
  - the tool row's summary (replacing `noteNameOf`); a path to a note that does not exist (a note being created, or a denied create) shows its label as an unresolved link that never creates it, or, when the vault tools' scope refuses the path, the path without `.md` as text;
  - the context chips (the selection chip included), the restore chip (the label as a link, with a separate restore button), the selection of a queued message, and the labels under a sent message.
- **Unchanged:** the tool row's IN (the argument as sent) and OUT (raw output), log lines, and everything sent to the agent.
- **ADR 0032 (Accepted)**, "A note has one canonical link and is shown by its shortest unique label". It amends ADR 0031 point 3 for what the user sees only.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: ADDED "A note the plugin shows is named by its shortest unique label and links to its full path", "A link to a note that does not exist never creates it", "A tool call's path to a note that does not exist shows the note's label", "A tool call's path to a note the vault tools may not use shows without `.md`"; MODIFIED "A tool call's path to a vault file links to it" (row label, "Note not found").
- `tool-permissions`: ADDED "An approval card names a vault tool's note by its label", "An approval card shows a vault tool's other main argument without `.md`" (the brief names the approval card under chat-session; its requirements live in tool-permissions, so the delta goes there).
- `vault-tools`: ADDED "Write cards name the note by its label", "Undo notices name the note by its label"; MODIFIED "Undo is refused when the note changed since the write".
- `vault-context`: ADDED "The labels under a message name each note by its label"; MODIFIED "The chat shows the note it sends as context", "The user removes the active note from the context", "Selected text can be sent to the chat".

New behaviour on long existing requirements (over 500 characters with it) goes into ADDED requirements instead of MODIFIED ones, so `openspec validate --strict` passes and the existing texts stay whole.

## Settings and log output

- No setting is added or changed (`plugin-settings` untouched; no migration).
- Log output (`diagnostics-logging`): one debug line when the name index is rebuilt (`chat-session`, count only), and one error line when a notice with a note link cannot be built (the plain text shows instead). See design.md Decision 7.

## Out of scope

- Paths and note names in replies, reasoning and todo items → `note-link-replies`.
- What the agent sees: tool results, context items, undo notes, the system rule and reminder → `note-link-guidance`. ADR 0031 point 3 stays in force for the agent.
- Creating a note from a link → `note-link-create`.
- `[[` in the chat input → `note-link-input`.
- Log lines (they keep vault paths, ADR 0031 point 4).
- Folders (`vault_list_folder`'s argument) and non-Markdown files: they keep their path.
- Redrawing labels that are already on screen when a note of the same name appears later: intended, Obsidian-like behaviour, accepted by Christoph on 2026-12-04 (Decision 3).

## Known gaps

- **Partly fixed:** chat-session "Note links not covered by note-links: bare paths and note names in prose or inline code (…), links in the chat input while typing, and links in reasoning text, todo items and approval-card headers stay plain text." This change fixes the approval-card part (and the write card header). Still open: prose and inline code, the chat input, reasoning text, todo items. New status: open (partly fixed by note-link-tools and note-link-display).

## Impact

- New: `src/core/notes/note-identity.ts` (formatter and name index), `src/ui/chat/note-notice.ts` (notices with a note link), `docs/adr/0032-…md` (Accepted).
- Changed: `src/core/vault-tools/journal.ts` (notice parts), `src/core/permissions/{types,card}.ts`, `src/core/vault-tools/{service,write-tools}.ts` (`describe()` gives the note), `src/core/chat/transcript/items.ts` and `reducer.ts` (card's note path), `src/ui/chat/note-links.ts`, `renderers/permission.ts`, `renderers/blocks.ts`, `note-actions.ts`, `context-chips.ts`, `chat-context.ts`, `context-labels.ts`, `selection-label.ts`, `queued-messages.ts`, `undo-host.ts`, `context.ts`, `chat-view.ts`, `src/main.ts`, `docs/architecture.md`.
- No library, no SDK or CLI change, no setting.
