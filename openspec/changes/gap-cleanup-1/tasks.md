# Tasks: gap-cleanup-1

## Known gaps

From the PM register (`known-gaps.md`); the register is updated after the merge.

- **Fixes (tool-permissions):** "Unreachable note-label code on approval cards … `mainArgNote` on the card data, the reducer's copy to the tool row, the SDK mapping, the row's unresolved link, the read rules' `describe`." Status after merge: fixed (group 2).
- **Fixes (chat-session):** "When the conversation's model is not in the catalog, the picker switches to the first model and starts a new session without telling the user." Status after merge: fixed (group 3).
- **Fixes (editor-actions):** "A completed reply that is empty after trimming changes nothing and shows no notice." Status after merge: fixed (group 3).
- **Fixes (conversation-history):** "A conversation's title is made from the first message as typed, so a message that starts with a picked link gives a title with the raw `[[Folder/Note\|Label]]`." Status after merge: fixed (group 4).
- **Found and fixed (chat-session, F2 at gate P):** the scenario "A missing note on a card still is not created" is about an undo notice; renamed in the spec delta. No task: spec wording only.
- **Found:** `docs/architecture.md` still describes `mainArgNote` and `describe()` (fixed in task 2.4).

Every task group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root; no `cd … &&` chains.

## 1. Tests first for the touched baseline

- [x] 1.1 Against today's code, before anything moves, check the evidence table in design.md and add the tests it lacks: in `tests/chat-turns.test.cjs`, the model fallback (a conversation whose model the catalog does not contain: after `populateModelSelect()` its model is the first model, it is saved and its session is closed; a catalog that contains it leaves model and session alone) and, if missing, a replace-mode action whose diff is kept replaces the selection; in `tests/transcript-view.test.cjs`, a tool row for a create of a missing in-scope path read back from saved items shows the unresolved label (the `missingNote` path); in `tests/conversation-titles.test.cjs`, confirm that the derived title of a message without links is covered (`:12`, `:17`, `:27`). Verify: the new tests pass on today's code; `npm test`, `npm run build:release`.

## 2. Remove the unreachable note-label code (a)

- [x] 2.1 Permissions and SDK mapping (design.md Decision 1): remove `PermissionAsk.mainArgNote`, `ToolRule.describe`, `ToolRuleRegistry.describe`, `PermissionCardData.mainArgNote` and its copy in `toCardData`; remove `RuleDescriber`, the `rules` parameter of `toAsk` and `createPermissionHandler`, and the `custom-tool` `mainArg`/`mainArgNote` from `describe` (keep `reason` and `args`); type `toolRules` in `copilot-runtime.ts` as `ToolRuleLookup`. Re-run the grep from Decision 1 before each removal and note any kept symbol here. Update `tests/sdk-permissions.test.cjs` (a `custom-tool` ask has no `mainArg` from a rule), `tests/permission-card.test.cjs` and the header comments of `types.ts`, `rules.ts`, `card.ts`. Verify: `npm test`, `npm run lint`, `npm run typecheck`.
- [x] 2.2 Vault tools: the three read rules keep `name` and `access` only; remove `describeSearch`, `noteForDisplay`, `notePathForDisplay` and their imports. Remove their cases in `tests/vault-tools-service.test.cjs` (`:54-80`) and `tests/vault-note-ref.test.cjs` (`:197-213`); keep a test that `registerRules` registers five rules with the right access and a second call throws. Update the header comments of `note-ref.ts` and `service.ts`. Verify: `npm test`, `npm run lint`.
- [x] 2.3 Transcript and row (Decisions 1 and 2): remove `ToolItem.mainArgNote`, `PermissionItem.mainArgNote`, `noteOfCardFor` and its uses in `reducer.ts`, and the `mainArgNote` branch in `blocks.ts` (keep `missingNote`, `pathTarget` and the link-create text branch). `readSavedItems` drops `mainArgNote` from tool and permission items with `omit()`. Tests: in `tests/transcript-permission.test.cjs` remove the card-note cases (`:251-257`, `:326-360`) and keep one that a card and its tool row carry no `mainArgNote`; in `tests/transcript-saved.test.cjs` a stored tool item and a stored permission item with `mainArgNote` load without it and the reply still shows; in `tests/transcript-view.test.cjs` rewrite `:716`, `:731`, `:738`, `:759` as the ADDED requirement's link-create scenarios (text while running and after failing, link once the note exists). Verify: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.
- [x] 2.4 `docs/architecture.md`: remove the `mainArgNote` and `describe()` sentences in the `note-links.ts`/`note-notice.ts` entry and the `note-ref.ts` part of the `src/core/vault-tools/` entry; say the vault tool rules carry name and access only, and that `readSavedItems` drops the old field. Verify: `grep -n "mainArgNote\|describe()\|noteForDisplay" docs/architecture.md` finds nothing.

## 3. Notices for a model fallback and an empty reply (b, c)

- [x] 3.1 Model fallback notice (design.md Decision 3, Texts, Log points): in `updateModelSelectValue()` of `src/ui/chat/chat-view.ts`, when the branch changes the model of a conversation with at least one message, show the notice `<old id> is no longer offered. This conversation now uses <new name>.` and log the `chat-session` info line with `from` and `to`. Tests in `tests/chat-turns.test.cjs` (Notice stub, recording log): the notice text with the catalog name of the new model; a second `populateModelSelect()` shows no second notice; switching to the conversation again shows none; a conversation without messages falls back silently; a model still offered shows none; the info line's source, level, text and details hold no message text. Verify: `npm test`, `npm run build:release`.
- [x] 3.2 Empty reply (design.md Decision 4): add `completedReplyText(result)` to `src/core/actions/run.ts` (trimmed text for a completed reply, `''` when that is empty, `null` for any other status) with unit tests in `tests/editor-actions-run.test.cjs`. In `src/ui/editor/editor-actions.ts` insert on a non-empty string; on `''` show `Copilot's reply was empty. Nothing changed.` and log the `editor-actions` info line `{ action, model }`. Tests in `tests/chat-turns.test.cjs`: an append action and a replace action that complete with whitespace only leave the note unchanged, offer no diff and show the notice; a cancelled action and a failed one do not show it; the info line holds no reply or note text. Verify: `npm test`, `npm run lint`, `npm run build:release`.

## 4. Titles show link labels (d)

- [x] 4.1 In `src/core/conversation-history/titles.ts` add `titleText(line)` on `findWikilinks()` and use it in `conversationTitle()` before spaces collapse and the line is cut (design.md Decisions 5 and 6). Replace the test "wikilinks stay as typed" (`tests/conversation-titles.test.cjs:61`) with one case per row of Decision 6's table (`[[A]]`, `[[Folder/A]]`, `[[A|L]]`, `[[A#H]]`, `[[A#H|L]]`, `[[#H]]`, `![[A]]`, `[[A\|L]]`, unbalanced brackets, a code span), plus: a link in the middle and two links (spec scenario "A first message with picked links"); the cut counts the labels, not the link syntax; a given name keeps its links; `serializeIndex` writes the label title. Verify: `npm test`, `npm run lint`, `npm run build:release`.

## 5. Checks

- [x] 5.1 Full run: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`; `openspec validate gap-cleanup-1 --strict`. Counts (APPLY-1): `npm test` 2332 pass, 0 fail (2324 before); `npm run lint` clean; `npm run typecheck` clean; `npm run build:release` ok, `dist/main.js` 715302 bytes (715859 before); `openspec validate gap-cleanup-1 --strict` valid.
- [ ] 5.2 Manual checks in the dev Obsidian (AGENTS.md, Manual checks; `obsidian-ui` MCP; screenshots `.ui-checks/gap-cleanup-1-<step>.png`), recorded here with what was done:
  - chat in which the agent creates `Scratch/gap-cleanup-1.md`: the row shows the unresolved label while it runs, then the link; `browser_console_messages` has no errors (`-create`);
  - an older conversation in the dev vault with an approval card or tool row from before PR 58 opens from the history without errors (`-old-conversation`);
  - a new conversation whose first message starts with a picked link and has a second link: the history lists the labels (`-title`);
  - the fallback notice: only if a conversation's stored model can be made unavailable without changing settings through `eval` (for example a conversation file in the dev vault's plugin folder edited to a made-up model id before a reload); say how, else mark "(human)" (`-fallback`);
  - the empty-reply notice: only if a scratch action whose prompt asks for no output gives an empty reply reliably; else mark "(human)" (`-empty-reply`).

- [x] 5.3 (VERIFY-1 finding) The empty-reply info line names the model the action ran with: `executeAction` keeps the model it passed to `createSession` and the log reads it, instead of reading the default model from the settings again after the run (a settings change while the action runs logged a model it did not use). Test in `tests/chat-turns.test.cjs`: the default model changes while an append action runs; the info line still names the model it started with. Verify: `npm test`, `npm run lint`, `npm run typecheck`. Done (VERIFY-1): the test failed first ("other-model"), passes after the fix; `npm test` 2333 pass, lint and typecheck clean.

## Workflow follow-up

- VERIFY runs `openspec-verify-change` and the checks above; ARCHIVE syncs the delta specs and opens a draft PR into `release/1.5`.
