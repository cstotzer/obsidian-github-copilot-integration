# Proposal: note-link-replies

## Why

Christoph's product rule (2026-12-04): agent replies never show paths. Every note mentioned anywhere is a clickable link, with folder parts only when needed to be unique. MCP servers and other plugins return paths, and the agent passes them on: in 264 saved replies in the dev vault, 97 had `[[` and 33 had a note path in backticks. A prompt rule alone does not stop that, so the chat needs a safety net at display time. `note-link-guidance` (after this change) will give the agent full-folder links only (`[[Tools/File Formats/Pipapo]]`); without this change those show as the whole path.

This is the second of four changes (`note-link-display` (merged), `note-link-replies`, `note-link-guidance`, `note-link-create`, then `note-link-input`). It reuses `note-link-display`'s formatter (`src/core/notes/note-identity.ts`) and [ADR 0032](../../../docs/adr/0032-a-note-has-one-canonical-link-and-is-shown-by-its-shortest-unique-label.md). It reverses the 2026-12-01 decision "no home-made link detection" for vault paths of notes in agent text only (new ADR 0033, accepted by Christoph on 2026-12-04).

## What Changes

- **A converter in core.** One pure function rewrites a reply's Markdown before it is rendered. Vault paths of **notes** become note links in the canonical form with the shortest unique label as alias: `see Tools/File Formats/Pipapo.md` → `see [[Tools/File Formats/Pipapo|Pipapo]]`.
  - Converted: vault-relative paths ending in `.md` in prose; a path without `.md` in prose that has no spaces, contains a `/` and is exactly an existing note (`see Projects/Plan for details`); an inline code span that holds nothing but a note path (with or without `.md`); absolute paths inside the vault folder (as some MCP servers return them), on Windows with `\` and without regard to case; a note path followed by `#heading` or `#^block`, as a heading or block link (`Plan > Goals`); a path in another case than the file when exactly one note matches without case.
  - A `.md` path to a note that does not exist, inside the vault, shows as an unresolved link with its short label (never `.md`) where the path is unambiguous: a code span holding only that path, or a prose token without spaces.
  - Left alone: fenced and indented code blocks, math, HTML, URLs, Markdown links with a label of their own, embeds, attachments (PDF, images), a missing-note path with spaces in prose and bare note names (no guessing).
- **Labels for the agent's own links.** A wikilink without its own label whose note exists shows the note's shortest unique label: `[[Tools/File Formats/Pipapo]]` shows "Pipapo"; a heading link shows `Pipapo > Goals`. A link with its own label keeps it; embeds are left alone. A Markdown link labelled with its own path (`[Projects/Plan.md](Projects/Plan.md)`) shows the note's label too.
- **Where.** Replies (live while streaming and when final, and reopened), the expanded reasoning text and the todo list. Reasoning and todo items stay plain text with the converted notes as links.
- **Copy and Insert into note** give the converted text, so a pasted reply carries `[[Folder/Note|Label]]`.
- **What is saved does not change.** The saved conversation, prompt history and what the agent gets keep the text exactly as the agent wrote it.
- **ADR 0033 (Accepted**, Christoph, 2026-12-04, gate P round 2), "Replies show vault paths as note links".

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: ADDED "Vault paths in a reply show as note links" (replies, reasoning, todo items; saved text unchanged) and "Paths to missing notes in a reply show as unresolved links"; MODIFIED "Links to notes in the chat behave as in Obsidian" (an agent's link without its own label, or labelled with its own path, shows the note's label).
- `chat-controls`: MODIFIED "Copy and Insert use only the reply's own text" (the text with vault paths as note links). The brief names Copy and Insert under chat-session; their requirements live in `chat-controls`, so the delta goes there.

## Settings and log output

- No setting is added or changed (`plugin-settings` untouched; no migration).
- Log output (`diagnostics-logging`): `chat-session` debug, once per finished reply, the number of paths converted and links labelled (counts only); `chat-session` warn, once per text item, when the converter fails, and the text then shows unchanged. No path and no reply text in any line. See design.md Decision 9.

## Out of scope

- What the agent sees, the link rule and the per-turn reminder → `note-link-guidance`.
- Plugin-made surfaces (cards, chips, tool row, notices) → `note-link-display` (done).
- Creating notes from links → `note-link-create`.
- The chat input and the user's own message → `note-link-input`.
- The tool row's IN and OUT stay raw.
- Bare note names in prose ("see Meeting notes"): never guessed.
- Paths of attachments (PDF, images, other non-Markdown files): stay paths (new known gap).
- Paths of notes that do not exist, written in prose with spaces (`see Ideas/New idea.md`), or without `.md`: stay as written (new known gap for the spaced `.md` form). What a click on a missing note finally does is `note-link-create`'s.

## Known gaps

- **Partly fixes** "chat-session · Note links not covered by note-links: bare paths and note names in prose or inline code ("see `Projects/Plan.md`", "see Meeting notes"), links in the chat input while typing, and links in reasoning text, todo items and approval-card headers stay plain text. … · open": paths of existing notes in replies, reasoning and todo items now show as links; bare note names stay plain text (no guessing), the chat input stays with `note-link-input`. New status: partly fixed (paths in replies, reasoning, todos).
- **Finds (new)** "chat-session · Paths of attachments (PDF, images, other non-Markdown files) in replies, reasoning and todo items stay paths, with their extension · open".
- **Finds (new)** "chat-session · A path to a note that does not exist, written in prose with spaces (`see Ideas/New idea.md`), stays as written in replies, reasoning and todo items (its end is not decidable) · open".
