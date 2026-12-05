# Proposal: note-link-create

## Why

Since `note-link-guidance` the agent reads every note as its full-folder link (`[[Folder/Note]]`, ADR 0034), but `vault_create_note` still takes a vault path only. Given a link, it refuses with the "Markdown notes (`.md`) only" wording, and its "no path given" refusal even suggests a link it would then refuse. That is the `note-link-tools` VERIFY-1 finding Christoph sent to this line of work at gate V (2026-12-04 18:31Z). Christoph decided (BRIEF (rework) thread, 2026-12-04 19:40Z, picks 9 to 11) that the create tool accepts a link and creates the note where Obsidian creates it for an unresolved link.

A second loose end of the same line: in a reply a click on a link to a missing note creates the note, as reading view does, but in reasoning text and todo items the same link only says "Note not found" (`note-link-replies`, gate P round 2, D1: "`note-link-create` makes both the same"; ADR 0033 Consequences).

This is change 4 of 4 (`note-link-display` → `note-link-replies` → `note-link-guidance` → **`note-link-create`**).

## What Changes

- **`vault_create_note` takes a note link as well as a path.** The note goes where Obsidian creates it when a link to a missing note is followed from no note (Obsidian's `createNewMarkdownFileFromLinktext`, read in Obsidian 1.15.1):
  - a link without a folder (`[[Ideas]]`, or bare `Ideas`) goes to the folder of "Default location for new notes" (`fileManager.getNewFileParent('')`), the place a click on that link in the chat creates it;
  - a link with a folder part (`[[Projects/Ideas]]`) creates the note at that path from the vault root, with missing folders.
  - "Allowed folders" and the other scope rules are checked on the resulting path. A link that already names a note (Obsidian would open it, not create one) is refused as "exists", as a path where a note exists is today.
  - A link with a heading or block part is refused with a clear reason; display text is ignored, as for the other note tools.
  - A path (ending in `.md`) works as before.
- **What the agent reads.** The create tool's description and its path parameter give a full-folder link as example (`[[Projects/Ideas]]`), say what a link without a folder does, and that a path works too; no `.md` example is left in any tool description (ends ADR 0034's exception for the create tool). Its result names the created note by its full-folder link, as today. The edit tool's "missing note" refusals stop telling the agent to create "with a path".
- **The approval card shows where the note will go.** The write card's line for a new note names the folder it will be created in ("Ideas · new note in Inbox · 5 lines", or "at the vault root"), for a link and a path alike. The card's note link is the resolved path, as for every write (ADR 0031 point 4).
- **The tool row of a create given a link shows the note's label.** Before Allow, after Deny or a refusal, the row shows the note the card names in the unresolved look ("Ideas", not `[[Ideas]]`), as a path does today; a click says "Note not found" and creates nothing. A link refused before a card shows its note name as text.
- **A click on a missing note in reasoning or a todo item creates it, as in a reply** (Obsidian's reading view behaviour). Cards, undo notices, the tool row, chips and labels keep saying "Note not found" and never create a note (ADR 0032).
- **Log.** The info line of an applied create says which rule placed the note (`path`, `link folder`, `new-note location`).
- **ADR 0035 (Accepted by Christoph, 2026-12-04, gate P)** amends ADR 0031 point 1 (create accepts a link), ADR 0034 point 3 (the create exception ends) and settles ADR 0033's open click question.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: the create tool accepts a note link and places the note as Obsidian does; its description; the write card names a new note's folder; the create's info log line names the placement rule.
- `chat-session`: a click on a missing-note link in reasoning or a todo item creates the note, as in a reply; the tool row of a create given a link shows the note's label before the note exists.

## Settings and log output

- No settings are added or changed (plugin-settings untouched); no migration. The change reads Obsidian's own "Default location for new notes" through `fileManager.getNewFileParent`; it never stores or changes it.
- Log output (diagnostics-logging): the `vault-tools` info line of an applied create gains its placement (`placed by new-note location`); one new `vault-tools` debug line when a create link is placed (link note part, resulting path, rule). Refusals log at warn as today, with two new reasons ("link names a note", "link with heading"). No note text in any line.

## Out of scope

- Any other tool (read, edit, list, search keep their arguments); move and rename.
- The chat input (`note-link-input`).
- What else the user or agent sees (`note-link-display`, `note-link-replies`, `note-link-guidance`, merged), apart from the card's new-note line and the reasoning/todo click above.
- Obsidian's "Same folder as current file" from the active note: the chat has no source note, so Obsidian itself uses the vault root (design.md Q1).

## Known gaps

- **Fixed:** vault-tools, `note-link-tools` gate V: "`vault_create_note` given a link gets the Markdown wording, not 'give a path'". The create tool accepts the link (and the "no path given" refusal's `[[Folder/Note]]` example now works). New status: fixed (note-link-create).
- **Fixed:** chat-session, `note-link-replies` D1 / ADR 0033 Consequences: a missing-note link in reasoning and todo items only says "Note not found", while the same link in a reply creates the note. New status: fixed (note-link-create).
- **Fixed:** chat-session, found at PROPOSE (gate P F1): the tool row of `vault_create_note` given a link (`[[Ideas]]`) shows the link as text until the note exists, and after Deny; with a path it shows the unresolved label (`note-link-display` Decision 5). The row now takes the note from the card's resolved path (design.md Decision 11). New status: fixed (note-link-create).
- **Found:** plugin-settings / release: `manifest.json` declares `minAppVersion` 0.16.3, while the plugin calls API from Obsidian 1.5.7 (`vault.getFileByPath`) and now 1.1.13 (`fileManager.getNewFileParent`). A release-side fix (raise `minAppVersion`), not done in a change.
- APPLY and VERIFY add any further gaps they find in `tasks.md`.

## Impact

- Code: `src/core/ports/vault.ts` (`newNoteFolder()`), `src/adapters/obsidian/vault.ts`; `src/core/vault-tools/note-ref.ts` (new `placeNewNote`), `plan.ts` (`planCreate`, `PlannedWrite.placement`, edit refusal texts), `write-tools.ts` (description, schema, `describe`, info line), `results.ts` if a new refusal helper is needed; `src/ui/chat/renderers/permission.ts` (new-note line); `src/ui/chat/note-links.ts` and `note-actions.ts` (missing-note click in reasoning and todos); `src/core/chat/transcript/items.ts` and `reducer.ts` (`ToolItem.mainArgNote`), `src/ui/chat/renderers/blocks.ts` (the tool row).
- Tests: `tests/vault-write-plan.test.cjs`, `tests/vault-write-tools.test.cjs`, `tests/vault-note-ref.test.cjs`, `tests/obsidian-vault-write.test.cjs`, `tests/permission-diff.test.cjs`, `tests/note-actions.test.cjs`, `tests/note-links-dom.test.cjs`, the transcript reducer and tool row tests; helpers `tests/helpers/fake-vault.cjs` and `tests-integration/helpers/folder-vault.cjs` gain `newNoteFolder`.
- Docs: `docs/adr/0035-…` (Accepted), `docs/adr/README.md`, ADR 0031/0033/0034 headers (set in UPDATE-1), `docs/architecture.md` (the new port method and where placement happens).
- No dependencies, no SDK or CLI version change, no build patch change.
