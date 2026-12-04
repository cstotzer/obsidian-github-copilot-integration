# 0032. A note has one canonical link and is shown by its shortest unique label

- Status: Accepted (by Christoph on 2026-12-04, "all as recommended", gate P of note-link-display)
- Date: 2026-12-04
- Capabilities: chat-session, tool-permissions, vault-tools, vault-context; constrains semantic-context and every later change that shows a note to the user

## Context

The plugin names notes to the user in several forms: vault paths with `.md` (approval card, write card, undo notices, "File not found"), and the bare file name (tool row, context chips, labels under a message), which makes two notes of the same name look the same. Christoph's product rule (2026-12-04): users never see `.md`, every note the plugin shows is a clickable link, with folder parts only when needed to be unique; raw tool input and output stay as they are; consistency is key. Obsidian's own `fileToLinktext` follows the user's "New link format" setting and the source note, so it gives different text in different vaults and cannot name a note that does not exist yet. A shortest link such as `[[Plan]]` also changes meaning when a second `Plan.md` appears, while a full path does not (research 2026-12-04, Smart plugins).

## Decision

Decided by Christoph (BRIEF (rework) thread, 2026-12-04 19:40Z: "pick 2 as full-folder link with shortest-unique label"):

1. **Canonical link.** A note's link target is its full path from the vault root without `.md`: `[[Tools/File Formats/Pipapo]]`. It is exact whatever notes are added later.
2. **Label.** The user sees the note by its shortest unique label: the file name without `.md`, with folder parts added from the right only while another note ends with the same name, compared ignoring case: `[[Tools/File Formats/Pipapo|Pipapo]]`, or `[[Tools/File Formats/Pipapo|File Formats/Pipapo]]` next to `Archive/Pipapo.md`. It does not follow Obsidian's "New link format". A heading link shows `Note > Heading`.
3. **One function.** One core function (`src/core/notes/note-identity.ts`) computes both, also for a note that does not exist yet; every surface the plugin draws uses it through one UI element. No surface builds a note name on its own.
4. **What stays raw.** Tool arguments as sent (IN), tool output (OUT) and log lines keep vault paths.
5. **ADR 0031 point 3 is amended for the user only.** What the agent sees (tool results, context items) stays as ADR 0031 says until `note-link-guidance` decides it.

## Alternatives considered

- Obsidian's shortest link text (`fileToLinktext`) as the label — follows a user setting and the source note, so the same note reads differently across vaults and surfaces; cannot label a note that does not exist.
- File name only — two notes of the same name look the same.
- Full path as the label — correct but long, and shows folders the user rarely needs.
- Shortest link as the link target — changes meaning when a same-named note is created later.

## Consequences

- `note-link-replies`, `note-link-guidance`, `note-link-create` and `note-link-input` use this function and this element for every note they show.
- Labels depend on the whole vault: they come from a name index rebuilt after notes are created, deleted or renamed. A label already on screen keeps its text until that surface is drawn again; its link stays exact.
- A note at the vault root may share its label with the name another note ends with (`Plan` and `Archive/Plan`); the labels still differ and the links are exact.
- A link to a note that no longer exists (a notice after an undo, a tool row) shows unresolved and never creates the note: a click says the note was not found.
