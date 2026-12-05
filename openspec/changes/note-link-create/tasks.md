# Tasks: note-link-create

Known gaps (register kept outside this repo):
- Fixes: vault-tools, `note-link-tools` gate V: `vault_create_note` given a link gets the Markdown wording, not "give a path" (also its "no path given" refusal suggests a `[[Folder/Note]]` it could not take).
- Fixes: chat-session, `note-link-replies` D1 / ADR 0033: a missing-note link in reasoning and todo items only says "Note not found", while the same link in a reply creates the note.
- Fixes: chat-session, found at PROPOSE (gate P F1): the tool row of a create given a link shows the link as text until the note exists, and after Deny (the row read the raw argument, not the card's resolved path).
- Found: release: `manifest.json` `minAppVersion` 0.16.3 is older than the API the plugin calls (`vault.getFileByPath` 1.5.7, `fileManager.getNewFileParent` 1.1.13).

Every group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root; no `cd … &&` chains. Christoph accepted every design decision (Q1 to Q6, Decisions 2 to 11) and ADR 0035 at gate P on 2026-12-04 ("All as recommended").

## 1. Tests first

- [x] 1.1 Core tests before any code (design.md, Evidence; Decisions 3, 4, 5, 8, 10), with `newNoteFolder` added to `tests/helpers/fake-vault.cjs` (default `''`, settable) and to `tests-integration/helpers/folder-vault.cjs`:
  - `tests/vault-note-ref.test.cjs`: `placeNewNote` for `[[Ideas]]` (new-note folder `''` and `Inbox`), bare `Ideas`, `[[Some Folder/Scratch]]`, bare `Projects/Ideas`, `[[Ideas|text]]`, `[[Ideas.md]]`, `[[/Ideas]]`, `Projects` when a folder `Projects` exists (note `Projects.md`), `[[Ideas#Goals]]` and `[[Ideas#^b1]]` (refused), `[[]]` (invalid), a path `VT/New.md` (placement `path`), `/Ideas` and `../x.md` (location refusals word for word), a link that resolves to a note in scope, out of scope, and to a non-note.
  - `tests/vault-write-plan.test.cjs`: `planCreate` for each scenario of the vault-tools delta (link without folder, with folder and missing folders, outside "Allowed folders" with the hint text for `Inbox/` and for the vault root, names a note in / out of scope, heading, no path and then the example link accepted); the debug "Placed new note", warn and error lines of Decision 8 with the recording Log fake; no note text, heading or display text in any line; a throwing `newNoteFolder` fails with the Decision 8 text and no plan.
  - `tests/vault-write-tools.test.cjs`: the create description and `path` parameter texts of Decision 10 (no `pattern`, `[[Projects/Ideas]]`, no `.md` example; replace "the create description is unchanged"); `describe('vault_create_note', …)` of Decision 5 (replaces the "create takes paths only" assertion); the info line `placed by …` for a path and a link; the handler writes `plan.path` even if `newNoteFolder` changed after prepare; the edit refusals without "with a path".
  Verify: `npm test` shows only these new failures, each for the missing behaviour.
- [x] 1.2 UI tests before any code (Decisions 5, 7):
  - `tests/permission-diff.test.cjs`: a new note's header "New · new note in VT · 5 lines" and "… · new note at the vault root · n lines"; edits unchanged.
  - `tests/note-links-dom.test.cjs`: `appendPlainWithNoteLinks` sets `data-note-create` on a missing note's element only, never on an existing one; `noteIdentityLinkEl` alone never sets it.
  - `tests/note-actions.test.cjs`: a missing note's element with `data-note-create` reaches `openLinkText` with the link target without `.md` and source `''` (Cmd/Ctrl → new tab); without the mark the notice stays (the existing tests at lines 130, 203 stay green); the test at line 256 changes to the new behaviour.
  Verify: `npm test` shows only these new failures.

## 2. Core and adapter

- [x] 2.1 `VaultPort.newNoteFolder()` in `src/core/ports/vault.ts` and `ObsidianVault.newNoteFolder()` (`fileManager.getNewFileParent('')`, `''` for the root) (Decision 2). Verify: new cases in `tests/obsidian-vault-write.test.cjs` with a fake `fileManager.getNewFileParent` returning the root and a folder; `npm run typecheck`; `npm test`.
- [x] 2.2 `placeNewNote` and `NewNotePlacement` in `src/core/vault-tools/note-ref.ts` (Decisions 3, 4), reusing `parseNoteArg` with the create path test; refusal texts through `refusal()` / `results.ts`. Verify: the 1.1 `vault-note-ref` cases pass.
- [x] 2.3 `planCreate` (`plan.ts`) in the order of Decision 4; `PlannedWrite.placement`; the "Allowed folders" hint for a `new-note location` path; the log lines of Decision 8; the edit refusals' "with a path" removed (Decision 10). Verify: the 1.1 `vault-write-plan` cases pass.
- [x] 2.4 `write-tools.ts`: create description and `path` schema (Decision 10), create `describe()` through `placeNewNote` (Decision 5), the applied info line with `placed by …` (Decision 8). Verify: the 1.1 `vault-write-tools` cases pass; `grep -n "\.md" src/core/vault-tools/write-tools.ts` shows no `.md` example; `npm run lint`; `npm test`; `npm run build:release`.

## 3. UI

- [x] 3.1 `src/ui/chat/renderers/permission.ts` `renderDiff`: a new note's line names its folder or the vault root (Decision 5), for a link and a path. Verify: the 1.2 `permission-diff` cases pass.
- [x] 3.2 `src/ui/chat/note-links.ts` (`appendPlainWithNoteLinks` sets `data-note-create` on missing notes) and `src/ui/chat/note-actions.ts` (`open`: a `note-path` link to a missing note with the mark goes to `openLinkText(<target without .md>, '', newTab)`) (Decision 7). Verify: the 1.2 `note-links-dom` and `note-actions` cases pass; `npm run lint`; `npm test`; `npm run build:release`.

- [x] 3.3 The tool row of a create given a link (design.md Decision 11), tests first: a `tests/transcript-reducer.test.cjs` case that `mainArgNote` from the permission event reaches the `ToolItem` of the same `toolCallId` (card before and after the tool start) and is saved with it; `tests/transcript-view.test.cjs` cases for `[[Ideas]]` and bare `Ideas` with the card's `Inbox/Ideas.md`: before Allow and after Deny the row shows "Ideas" in the unresolved look (no brackets, no `.md`), a click gives "Note not found" and no `openLinkText`; after the note is created it links to it; a link refused before a card shows its note part as plain text; IN shows `[[Ideas]]`. Then `ToolItem.mainArgNote` (`items.ts`, `reducer.ts`) and `ToolBlock.update` (`blocks.ts`). Verify: the new tests fail first, then pass; `npm run lint`; `npm test`; `npm run build:release`.

## 4. Docs and checks

- [x] 4.1 Docs: `docs/architecture.md` (`VaultPort.newNoteFolder`, `placeNewNote` and the create order of checks in core; the `data-note-create` mark); check the ADR lines UPDATE-1 set: ADR 0035 Accepted in the ADR and `docs/adr/README.md`, "Amended by [0035](…)" in ADR 0031 (point 1), ADR 0033 (Consequences) and ADR 0034 (point 3). Verify: links resolve; `npm run lint`.
- [x] 4.2 Integration: add a case to `tests-integration/vault-tools.test.cjs` where the agent is asked to create a note given as `[[Scratch Link Note]]` and the plugin's handler creates it in the folder vault's `newNoteFolder()` (the CLI passes the link through unchanged); then run `npm run test:integration` for `vault-tools`, `tool-permissions` and `note-links`. Record the results below this task. Verify: all pass.
  Result (APPLY-1, 2026-12-05, Copilot CLI at /opt/homebrew/bin/copilot, signed in): the new case "a note given as a link without a folder is created by the plugin in the folder for new notes" passes (the CLI passes `[[Scratch Link Note]]` through unchanged; the card names `Projects/Scratch Link Note.md`; the handler creates it with `newFolder` = `Projects`). `vault-tools`, `tool-permissions` and `note-links`: 28 tests, 25 pass, 1 skipped, 2 failed in the first run ("an edit whose old_text occurs twice…" and "a sub-agent's edit asks inside its block…": the model made no `vault_edit_note` call, unrelated to this change); both pass when run again alone.
- [ ] 4.3 Manual checks in the dev Obsidian (AGENTS.md "Manual checks in Obsidian", UI checks loop; screenshots `.ui-checks/note-link-create-<step>.png`). Note the dev vault's "Default location for new notes" first and restore it at the end.
  1. "Default location for new notes" = "In the folder specified below", `Inbox`: ask the agent to create `[[Scratch Link Note]]`. Expected: the card names "Scratch Link Note" unresolved and "new note in Inbox", and the tool row shows "Scratch Link Note" in the unresolved look, not `[[Scratch Link Note]]`; after Allow once `Inbox/Scratch Link Note.md` exists and the reply and the row link it. Once more with `[[Scratch Deny Note]]` and Deny: the row keeps "Scratch Deny Note" unresolved, and its click says "Note not found" and creates nothing.
  2. Same setting, ask the agent to write `[[Scratch Click Note]]` in a reply and click that unresolved link: expected `Inbox/Scratch Click Note.md` (same folder as check 1). Repeat checks 1 and 2 with "Same folder as current file" (a note open in another folder) and "Vault folder": expected the vault root for both the tool and the click (design.md Decision 2 table).
  3. "Allowed folders" = `Projects`, setting as in check 1: create `[[Scratch Link Note 2]]` → refused before the card, the agent's message names `Inbox/` and suggests a link inside `Projects`.
  4. `[[Some Folder/Scratch Note]]` (no such folder): the card says "new note in Some Folder"; after Allow once the folder and note exist.
  5. Create `[[Scratch Link Note]]` again: refused as already naming `[[Inbox/Scratch Link Note]]`, no card.
  6. Undo on check 1's card: the note goes to the trash; the notice's link says "Note not found" on click and creates nothing.
  7. A todo item or reasoning with a missing `Ideas/Scratch Todo.md`: clicking "Scratch Todo" creates `Ideas/Scratch Todo.md` and opens it.
  8. `browser_console_messages`: no errors. Restore the settings ("Allowed folders", "Default location for new notes") and delete the scratch notes and folders.
  Record what was checked and how below this task.

## Workflow follow-up

- Gate P (2026-12-04 23:30Z, "All as recommended"): Q1 to Q6, Decisions 8 and 10, ADR 0035 accepted; F1 fixed here (task 3.3, Decision 11); F2 scenario reworded. UPDATE-1 wrote these in.
