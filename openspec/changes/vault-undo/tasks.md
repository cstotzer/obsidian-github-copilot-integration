# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`. Tests use the `node:test` harness, `loadSource`, the fake `VaultPort` and the recording `Log` fake. Requires `vault-write-tools` merged into `feat/vault-tools`.

## 1. Baseline tests

- [x] 1.1 Before any code change, add tests against the current code for what this change touches, and record them here with `file:line`:
  - the one-line form of an `allowed-once` card (its text, no buttons);
  - the `applied` result of the write handlers;
  - the command list in `main.ts`.

  List what already covers them first.

  Verify: `npm test` green on the unchanged code; the list recorded below this task.

  Already covered:
  - the line's text: `tests/permission-card.test.cjs:181` (every state), `:207` (open → line), `:266` (sub-agent);
  - `applied` of an applied edit and create: `tests/vault-write-tools.test.cjs:43`, `:61`;
  - some command ids: `tests/plugin-load.test.cjs:76` (present, not the exact list).

  Added (green on the unchanged code):
  - `tests/permission-card.test.cjs:295`: an `allowed-once` vault write's line has its text and no buttons;
  - `tests/vault-write-tools.test.cjs:176`: a "note changed", a failed write and a call without a plan carry no `applied`;
  - `tests/plugin-load.test.cjs:95`: the exact fixed command ids (besides one per action), none with a default hotkey.

## 2. Journal and trash in core and the adapter

- [x] 2.1 Add `trashIfUnchanged` to `VaultPort`, the fake vault and `ObsidianVault` (Decision 3). Verify: adapter tests with the Obsidian stub. `trashed` calls `fileManager.trashFile` once; `changed` and `missing` call it never.
- [x] 2.2 Add `UndoJournal` (`journal.ts`, Decision 2) with its log lines (Decision 6). Verify: tests against the fake vault:
  - undo an edit (restored), and a create (trashed);
  - refused when the note changed, and when it is missing; the entry stays `applied`;
  - already undone;
  - unknown id;
  - a throwing vault gives `failed` with an error line;
  - `undoLast` takes the newest `applied` entry and does not skip a refused one;
  - the 100-entry cap;
  - `changed` events after record and undo;
  - no note text in any log line;
  - undo works with vault tools off and outside the allowed folders.
- [x] 2.3 Record applied writes: the write handlers call `journal.record` after `written`/`created`, never after a failure; `VaultTools.journal`. Verify: handler tests. An applied edit and create each add one entry with path, before (or null) and after. A "note changed" failure adds none.

## 3. UI and command; the agent's note and the trigger

Tasks 3.3–3.6 come from the amendment after the first dev-vault try (proposal.md, Decisions; design.md Decisions 2, 5, 6 and 7). They run before the manual checks in 4.2.

- [x] 3.1 Add the undo host to `RenderContext` and the Undo button / "Undone" text on the one line (Decision 4). `PermissionView` subscribes through the undo host for its `toolCallId`, re-renders its line on a change and unsubscribes in `destroy()`; the chat view passes `plugin.vaultTools.journal` as `undo` in `renderContext()`. Add the notices helper. Verify: renderer tests with a fake undo host:
  - no entry → no button;
  - `applied` → a button with the tooltip "Available until Obsidian restarts";
  - a click calls `undo` and shows the notice text;
  - `undone` → "Undone" and no button;
  - a denied card has no button;
  - a journal event re-renders only the line of that entry's card, also for a card inside a sub-agent block;
  - `destroy()` unsubscribes.

  Done: `tests/vault-undo-card.test.cjs`. Deviations from design.md, Decision 4, as first written (design.md now describes them, after verify):
  - The notices helper is `undoNoticeText` in `src/core/vault-tools/journal.ts` (pure text, shared by the button and the command), not in `main.ts`; the renderer never imports Obsidian, so `UndoHost` has `notify(text)` and the chat view implements it with `Notice`.
  - The button's `aria-label` is the whole tooltip, "Undo this edit. Available until Obsidian restarts.": Obsidian shows `aria-label` as the tooltip (as for Copy and Insert), so a separate shorter accessible name would hide the "until restart" hint.
  - A double click while an undo runs returns the running undo's outcome (the journal keeps one undo per entry in flight).
- [x] 3.2 Add the command "Undo last agent edit" (`undo-last-agent-edit`, Decision 5), using `undoLast` and the notices. Verify: a `main.ts` test with the Obsidian stub:
  - the command is registered without a hotkey;
  - with no entry, the notice is "No agent edit to undo in this Obsidian session.";
  - with two entries, two runs undo the newer first.

  Done: `tests/plugin-load.test.cjs` (the command list test now includes `undo-last-agent-edit`, and the command's own test).
- [x] 3.3 Tests first, against the code before 3.4 and 3.5 (they fail until then):
  - journal (`tests/vault-undo-journal.test.cjs`): `undo(id, 'button')` and `undoLast('command')` log the trigger in the applied and the refused line (and the error line); `onUndone` is called once per applied undo with the undone entry, never for a refused or failed one;
  - undo notes (`tests/vault-undo-notes.test.cjs`, recording `Log`): a bound write's undo is queued for its conversation; two undos give one block with two lines in undo order; `take` returns the block once and clears it; an edit's and a create's line have the exact wording of Decision 7; no binding, or a conversation that is gone, drops the note with the debug line; queued and sent debug lines carry the conversation id, the path or the count, and no note text; the bindings keep the last 1,000;
  - send path (`tests/chat-session-manager.test.cjs`, fake session): a `permission-request` with a `toolCallId` binds it to the thread; the next `sendMessage` sends the block before the prompt, once; the message after that has none; a thread with no notes sends the prompt unchanged; a note for another thread is not sent here; a note queued while a turn runs is not in that turn's prompt and goes with the next `sendMessage`;
  - the button and the command pass their trigger: the card's undo host (chat view) and the command (`tests/plugin-load.test.cjs`, log lines with `button` and `command`).

  Verify: the new tests fail on the current code for the missing behaviour only; the rest of `npm test` stays green.
- [x] 3.4 The trigger (Decisions 2, 5 and 6): `undo(id, trigger)`, `undoLast(trigger)`, the log lines of Decision 6; the chat view's undo host passes `button`, the command `command`. Verify: the 3.3 trigger tests pass.
- [x] 3.5 Tell the agent (Decision 7): `src/core/vault-tools/undo-notes.ts` (`UndoNotes`, `undoNoteText`), the journal's `onUndone`, `VaultTools.undoNotes` with `conversationExists` from `main.ts` (the chat data's threads); `ChatSessionManager` option `undoNotes` (`ConversationNotes`), binding on `permission-request` and the block before the prompt; the chat view passes `plugin.vaultTools.undoNotes`. Verify: the 3.3 undo-note and send-path tests pass; `npm run lint` (core imports only core).
- [x] 3.6 Docs: `docs/architecture.md` (`src/core/vault-tools/` with `undo-notes.ts`, the session manager's `undoNotes`, the trigger), `docs/known-gaps.md` (the two gaps from the dev-vault try as rows fixed by `vault-undo`). Verify: the agent reads the diff.

  Done (3.3–3.6): tests `tests/vault-undo-journal.test.cjs` (trigger, `onUndone`), `tests/vault-undo-notes.test.cjs` (new), `tests/chat-session-manager.test.cjs` (send path), `tests/vault-undo-card.test.cjs` (`undoHostFor` passes `button`), `tests/plugin-load.test.cjs` (command logs `command`). Deviation for the verify step: the chat view's undo host moved into `src/ui/chat/undo-host.ts` (`undoHostFor`) so its trigger can be tested without loading the chat view; the chat view passes `undoNotes` as a lazy wrapper that reads `plugin.vaultTools` when used, like its `tools` provider.

## 4. Docs and manual checks

- [x] 4.1 Update the docs:
  - `docs/architecture.md`: the `vault-tools` row (undo journal built), and Source files;
  - `docs/known-gaps.md`: the undo rows `vault-write-tools` already added (proposal.md, Known gaps) still match what is built; add a row only for a new gap;
  - check the `vault-tools` row of `docs/product-spec.md` (FR-11 now complete for the first slice).

  Verify: the agent reads the diff of these files.

  Done: `docs/architecture.md` (main.ts, chatView.ts, `src/ui/chat/`, `VaultPort`, `src/core/vault-tools/`, `ObsidianVault`, and the `VaultPort` and `vault-tools` rows); `docs/product-spec.md` `vault-tools` row (undo built, FR-11 complete for the first slice; "First slice in progress" is left for the M3 gate check after archiving). `docs/known-gaps.md`: the three undo rows (in memory and cap 100, trash per "Deleted files" and folders stay, no editor Ctrl+Z) match what is built; no new gap.
- [x] 4.2 Manual checks through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks). First confirm the vault with `obsidian eval code="app.vault.getName()"`, then `npm run build` → `obsidian plugin:reload id=copilot-agents`. For each check, take `obsidian dev:screenshot path=…` and run `obsidian dev:errors`:
  1. Edit `VT/Plan.md` through the agent, then Allow once: the one line shows Undo. Click it (DOM): the note holds the old text (`eval` reads it), and the line says "Undone".
  2. Create `VT/New.md`, then Allow once, then Undo: the note is gone from the vault. With "Deleted files" set to `.trash`, it is in `.trash` (`obsidian eval` lists it).
  3. Edit `VT/Plan.md`, then Allow, then change the note by `eval`, then Undo: the notice "changed since the agent's edit", and the note keeps the `eval` change.
  4. Two edits (`VT/Plan.md`, `VT/Other.md`), then run the command "Undo last agent edit" twice (`obsidian command id=copilot-agents:undo-last-agent-edit` or `eval` of `app.commands.executeCommandById`): `VT/Other.md` is restored first, then `VT/Plan.md`. A third run shows "No agent edit to undo in this Obsidian session."
  5. `obsidian plugin:reload id=copilot-agents`: the earlier card lines show no Undo button.
  6. The log file: info lines "Undo applied" and "Undo refused (note changed)"; no note text.

  7. After 3.3–3.6: edit `VT/Plan.md` through the agent (Allow once), click Undo, then send "What did you change in VT/Plan.md?" in the same conversation: the agent's answer says the edit was undone (or reads the note again and reports "Status: draft"), and the user's message in the chat shows only the question. Log: `DEBUG [vault-tools] Undo note queued` and `Undo notes sent` with the conversation id and count 1.
  8. After 3.3–3.6: one undo by the button and one by "Undo last agent edit": the log has `Undo applied by button: …` and `Undo applied by command: …`; a refused one `Undo refused by button (note changed): …`.

  The button's look and tooltip (human). Verify: results and screenshot paths recorded here.

  Results (2026-12-01, agent, dev vault `data-engineering-wiki-main`, real Copilot turns sent through the chat view's input; cards answered by clicking "Allow once" in the DOM; notices read from `.notice` elements; screenshots in the session scratchpad, not kept in the repo). `obsidian dev:errors`: no errors after every check.
  1. Passed. Line "Allowed once: vault_edit_note VT/Plan.md" with the Undo button (`aria-label` "Undo this edit. Available until Obsidian restarts."); the click restored "Status: draft", the notice "Undid the agent's edit of VT/Plan.md.", the line "… · Undone". (`check1-applied.png`, `check1-undone.png`)
  2. Passed, in part. Undo of the created `VT/New.md`: notice "Moved VT/New.md to the trash.", gone from the vault (`getFileByPath` null, `adapter.exists` false), line "Undone". "Deleted files" is "system" in the dev vault; the `.trash` variant was not checked, because AGENTS.md forbids changing settings through `eval`. (`check2-trashed.png`)
  3. Passed. After the edit, a line appended by `eval`, then Undo: notice "VT/Plan.md changed since the agent's edit; not undone.", the note kept the appended line, the Undo button stayed. (`check3-refused.png`)
  4. Passed. After a reload (to empty the journal of check 3's refused entry), two edits in one turn (Plan, then Other); `executeCommandById('copilot-agents:undo-last-agent-edit')` three times: Other restored first, then Plan, then "No agent edit to undo in this Obsidian session."; both lines "Undone". (`check4-command.png`)
  5. Passed. After `obsidian plugin:reload id=copilot-agents` the earlier card lines show neither Undo nor "Undone". (`check5-reload.png`)
  6. Passed. Log file `~/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`: `INFO [vault-tools] Undo applied: VT/Plan.md (restored)`, `… VT/New.md (moved to trash)`, `INFO [vault-tools] Undo refused (note changed): VT/Plan.md`, `DEBUG [vault-tools] Journal: recorded …`. No note text in this session's lines (the one match for "Status:" is an older `tool-permissions` line from 17:54, from a build before sub-agent prompts were logged as lengths).

  Results of checks 7 and 8 (2026-12-01, agent, build of `2d90044`, dev vault `data-engineering-wiki-main`, a new conversation, real Copilot turns; `obsidian dev:errors`: no errors). Checks 1–6 ran on the build of `43ecac7`; 3.3–3.6 changed only the log text and the send path, which checks 7 and 8 cover.
  7. Passed. Edit of `VT/Plan.md` allowed, Undo clicked (note back to "Status: draft"), then "What did you change in VT/Plan.md?": the agent answered "I changed `Status: draft` to `Status: final` in [[VT/Plan]]. The plugin says that edit was later undone." The chat and the saved conversation show only the question. Log: `Undo applied by button: VT/Plan.md (restored)`, `Undo note queued {"conversation":"1796160190095","path":"VT/Plan.md"}`, and with the next turn `Undo notes sent {"conversation":"1796160190095","count":1}`. (`check7-told.png`)
  8. Passed. Edits of `VT/Plan.md` and `VT/Other.md` in one turn; a line appended to Plan by `eval`; the command undid Other (`Undo applied by command: VT/Other.md (restored)`); Undo on Plan's line was refused (`Undo refused by button (note changed): VT/Plan.md`, the notice "VT/Plan.md changed since the agent's edit; not undone."). The next message carried one note (`Undo notes sent … "count":1`): the refused undo sent nothing; the agent answered that Plan keeps the change and Other is back to "Status: draft". No log line since 22:22 holds note text or the note's wording. (`check8-trigger.png`)

  Human (Christoph, 2026-12-01): the button's look and tooltip in the line passed; check 2 with "Deleted files" set to `.trash` passed (the undone created note is in `.trash`).

## Workflow follow-up

- Run `openspec-verify-change` before archiving. After the three changes are archived, check the M3 gate wording in `docs/product-spec.md` for the first slice.
