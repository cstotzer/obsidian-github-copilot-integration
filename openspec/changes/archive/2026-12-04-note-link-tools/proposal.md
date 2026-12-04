# Proposal: note-link-tools

## Why

The agent writes note paths in backticks (`` `Projects/Plan.md` ``) where it should write `[[Plan]]`, which the chat renders as a working Obsidian link. A look at 264 saved replies in the dev vault found 97 replies with `[[`, 33 with a note path in backticks, and some notes named only in bold. The cause is that everything the agent reads names notes by path: `vault_search_notes`, `vault_list_folder` and the `vault_read_note` header return bare paths, the tool descriptions use `` `Projects/Plan.md` `` as their example, and context items read `"Name" (Folder/Name.md)`. Rewriting paths into links in the renderer was rejected (it breaks the product rule "no home-made link detection", gives false links on note names in prose, and Copy/Insert would keep plain paths). So the tools teach the link form instead: they accept it, and they show it next to every path they return. Paths stay accepted, because other plugins, MCP servers, frontmatter, Dataview output, older conversations and sub-agents use them (Christoph, 2026-12-03).

This is the first of three changes (Christoph, BRIEF thread 2026-12-04, pick 1): `note-link-tools` (this one), then `note-link-guidance` (the system-message rule becomes unconditional), then `note-link-input` (`[[` in the chat input).

## What Changes

- `vault_read_note` and `vault_edit_note` take a vault path **or** an Obsidian note link: `[[Note]]`, `[[Folder/Note]]`, `[[Note#Heading]]`, `[[Note|text]]` (the display text is ignored), and the bare link text without brackets when it is not a path. A link is resolved like Obsidian resolves it from the vault root, then goes through the same scope check as a path; a note Obsidian picks outside the allowed folders, or a file that is not Markdown, is refused, with no fallback to another note of the same name. The refusal does not name the refused note's path, but names the notes of the same name inside the allowed folders, so the agent can call again with a path.
- A link that fits more than one note: the result says which note was read or changed, and names the other notes inside the scope.
- A link that resolves to nothing fails with "No note found for [[X]]", like a missing path.
- `[[Note#Heading]]` makes `vault_read_note` read only that heading's section. Line numbers stay the note's own. A missing heading fails and lists the note's headings (bounded). A block link (`#^id`) fails with a short reason.
- Read, search and list results name each note as `Folder/Note.md · [[Note]]`, with Obsidian's shortest link text. Tool descriptions show both forms.
- Context items in the prompt read `[[Note]] (Folder/Note.md)` in place of `"Note" (Folder/Note.md)`.
- The approval card, the write card, the undo journal and the log hold the resolved path; the approval card shows a link as written when its note lies outside the allowed folders.
- A tool row whose main argument names a Markdown note in the vault, as a path or as a link, shows the note's name without `.md`, linked to the note (`Plan`, not `[[Plan]]` or `Projects/Plan.md`). This changes rows of path arguments too: `vault_read_note Projects/Plan.md` now reads `Plan`. The expanded arguments keep the argument as written.
- Sub-agents (the Notes Explorer) get the same tools and so accept links too.
- ADR 0031, **Accepted** (Christoph, 2026-12-04): every tool argument that names one existing note takes a vault path or a note link, and results name notes by both.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: MODIFIED "Chat agents read notes inside the scope without asking" (result names path and link; read by link), "Chat agents list a folder inside the scope" and "Search results are short and bounded" (notes named by path and link), "A refused or failed vault tool call tells the agent why" (a link that resolves to nothing), "Vault tool calls are logged without note content" (link lines), "The agent edits a note by replacing one exact passage" (edit by link, card names the path). ADDED "Note tools take a vault path or a note link", "A note link is checked on the note it resolves to", "A link that fits more than one note says which note was used", "A heading link reads only that section".
- `vault-context`: MODIFIED "Note content is marked as content the user shared" and "An item over the budget is sent as a reference" (a context item names its note by link and path).
- `chat-session`: MODIFIED "A tool call's path to a vault file links to it" (a note, by path or link, shows in the row as its name without `.md`; a link resolves from the vault root).

## Settings and log output

- No settings are added or changed (plugin-settings untouched).
- Log output (diagnostics-logging): new `vault-tools` debug lines for a resolved link and a link that resolves to nothing; the existing warn line for a refused path also names the link. No note text, heading text or display text is logged (design.md, Decision 8). No new `vault-context` lines.

## Out of scope

- The system-message rule, the per-turn reminder and the link-counting test (`note-link-guidance`).
- `[[` in the chat input and bracket auto-pairing (`note-link-input`).
- Detecting or rewriting paths in replies (rejected; product rule).
- Aliases as link targets (`getLinkSuggestions` is not public API).
- Reading a block (`#^id`).
- `vault_create_note` taking a link; `vault_list_folder` and the search folder filter taking a link.

## Known gaps

- **Partly fixed:** chat-session "Note links not covered by note-links: bare paths and note names in prose or inline code (…), links in the chat input while typing, and links in reasoning text, todo items and approval-card headers stay plain text." New status: partly fixed (the agent sees and may use links; no link detection is added). Still open: links in the chat input (`note-link-input`), reasoning text, todo items, approval-card headers.
- **Found:** none yet; APPLY and VERIFY add any they find in `tasks.md`.

## Impact

- Code: `src/core/ports/vault.ts` and `src/adapters/obsidian/vault.ts` (link resolution, link text, heading section, headings); new `src/core/vault-tools/note-ref.ts` (parsing and resolution); `read-tools.ts`, `search.ts`, `plan.ts`, `write-tools.ts`, `results.ts`, `service.ts`; `src/core/vault-context/prompt.ts` and `context.ts`; `src/ui/chat/chat-context.ts`; `src/core/chat/transcript/summary.ts` and `src/ui/chat/renderers/blocks.ts`; `main.ts` wiring.
- Tests: `tests/helpers/fake-vault.cjs` and the vault-tools, vault-context, obsidian-vault and transcript tests.
- Docs: `docs/architecture.md` (port methods, `note-ref.ts`), `docs/adr/0031-…` (Accepted), `docs/adr/README.md`.
- No dependencies, no SDK or CLI change, no settings migration.
