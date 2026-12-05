# Tasks: turn-review

## Known gaps

From the PM register. Update this list if APPLY or VERIFY finds more.

- **Partly fixes:** "Agent writes go through the vault, not through an open editor …". Decline per note replaces the Undo button and the command, and it keeps the user's edits. The editor still shows no marks and Ctrl+Z still does not undo agent writes.
- **Stays, reworded:** "Undo lasts only for the current Obsidian run …". Reviews are in memory too. After a restart they count as accepted, and a notice gives the count.
- **Not fixed:**
  - "Editing a message does not undo the agent's note edits from the removed turns". That is `rewind-note-edits`; review parts are keyed by turn for it.
  - "Several `vault_edit_note` calls on one note in one turn …" and "One passage per `vault_edit_note` call …". Those are `write-without-card`.
- **Found:** closing a chat view keeps its conversation's open reviews until the conversation is shown again or Obsidian restarts (design.md, Decision 9). Status: open, by design.

Every task group ends with `npm test` and `npm run build:release` passing. No version bumps.

## 1. Tests first for the touched baseline

- [x] 1.1 Check the evidence table in design.md against today's code, and add the tests it lacks before anything moves:
  - `tests/prompt-hook.test.cjs` for `createLinkReminderHook`: a root prompt gets `{ additionalContext: text }`; a sub-agent prompt (`agentId`) gets nothing; a throwing log or input ends in no context and no throw;
  - a case in `tests/permission-card.test.cjs` that an applied write's line holds the outcome text.

  Verify: the existing undo tests (`tests/vault-undo-*.test.cjs`, `tests/chat-session-manager.test.cjs:643,658`, `tests/chat-turns.test.cjs:1837`, `tests/plugin-load.test.cjs:355`) and the new ones pass unchanged; `npm test` and `npm run build:release` pass.

## 2. Core: the review set

- [x] 2.1 Add `node-diff3` 4.0.0 as a dependency and `src/core/vault-tools/three-way.ts` (Decision 1): `revertWrite`, `changeCount`, `firstChangeLine`, split on `\n` only.
  - Tests in `tests/review-three-way.test.cjs`:
    - an agent line reverted while a user line elsewhere stays;
    - a user edit on the agent's line kept and counted;
    - F1: a user line inserted directly above the agent's changed line, one inserted directly below it, and a user line deleted directly next to it: each time the agent's line is reverted, the user's change stays and nothing counts as kept;
    - F1: an agent deletion at the same place as a user insertion counts as kept;
    - two writes reverted newest first, with a user edit between them kept (Decision 6);
    - CRLF text round-trips byte for byte;
    - a missing final newline kept;
    - the first change line found in the current text after the user inserted lines above it.
  - Confirm `require('node-diff3')` loads under the test harness (`require(esm)`); if not, stop and report (Decision 1).
  - Measure `dist/main.js` with `npm run build:release` and record the size here; it must add under 20 KB to 723,078 bytes.
  - Measured 2026-12-05 after the whole change (core, session, block, command): `dist/main.js` is 736,388 bytes, 13,310 more than 723,078; under the 20 KB limit.
  - `require('node-diff3')` loads under the test harness on Node 26.13 (`require(esm)`); CI's Node 20 is checked by its run. Implementation note: `three-way.ts` uses `diffIndices` (hunks of the agent's write and of the user's edit, both against the agent's text) instead of `diff3Merge`, so the F1 split of a conflict region needs no second pass; the behaviour of Decision 1 is the same and `tsconfig.json` maps the module to its type file because `moduleResolution` does not read the `exports` map.
- [x] 2.2 Add `src/core/vault-tools/review.ts` `ReviewSet` (Decision 2): `bind(toolCallId, conversationId, turn)` with the 1,000 cap; `add(entry)` through the journal's new `onRecorded`, waiting for an unbound call (at most 20); one review per `(conversation, path)` spanning turns; a new review after a close; `accept`, `acceptAll`; `renamed` (a file and a folder prefix); `deleted`; `subscribe`; `openCount`; the debug and info lines of the Log points.
  - Tests in `tests/review-set.test.cjs` with `tests/helpers/recording-log.cjs`:
    - two turns give one review with two parts keyed by turn;
    - two conversations give two reviews;
    - a write after a decline opens a new review with the new baseline;
    - rename and delete;
    - an unbound entry attached by a later `bind`;
    - event per change;
    - no note text in any log line.
- [x] 2.3 Add `VaultPort.transform` (port, `src/adapters/obsidian/vault.ts` with `vault.process`, `tests/helpers/fake-vault.cjs`) and `ReviewSet.decline` / `declineAll` (Decisions 3 and 4), and `src/core/vault-tools/review-notices.ts` with every notice of the Texts table (`NoticePart[]`; `NoticePart` moves here from `journal.ts`).
  - Tests:
    - a decline that keeps the user's edit;
    - a decline that keeps 2 user-edited changes, with notice and info line;
    - a created note trashed;
    - a created note edited, then refused (warn, review open);
    - a created note the user edited between two agent writes, refused;
    - a missing note: refused, review closed;
    - a throwing vault: error line, review open;
    - two calls share one promise;
    - Decline independent of "Allowed folders" and "Agents can change notes";
    - a `tests/obsidian-vault-write.test.cjs` case for `transform` (written, unchanged, missing).
- [x] 2.4 Add `src/core/vault-tools/declined-notes.ts` `DeclinedNotes` (Decision 7, the block of the Texts section) and wire it and the `ReviewSet` in `service.ts` (`vaultTools.reviews`, `vaultTools.declinedNotes`). Remove `undo-notes.ts` and the journal's `undo`, `undoLast`, `onUndone` and `undoNoticeParts`.
  - Replace `tests/vault-undo-notes.test.cjs` and `tests/vault-undo-journal.test.cjs` with `tests/declined-notes.test.cjs` and the journal cases that stay (record, cap, events). The declined-notes cases:
    - one line per declined note, in order, once;
    - the three line forms with `[[link]]` and no `.md`;
    - a refused decline queues nothing;
    - a deleted conversation drops with a debug line.
- [x] 2.5 Add the port `src/core/ports/review-count.ts`, the adapter `src/adapters/obsidian/review-count.ts` (local storage key `copilot-agents-open-reviews`), `ReviewSet` writing `openCount` when it changes, and the restart notice in `main.ts` `startVaultTools()` (Decision 10).
  - Tests: the count is written on open and close and not on an unchanged count; a start with a stored count of 3 shows the restart notice with 3, logs "Reviews accepted by restart: 3" and writes 0; a start with 0 shows nothing (`tests/plugin-load.test.cjs` with a fake local storage).

## 3. Session and SDK: the per-turn prompt context

- [x] 3.1 In `src/core/chat-session/session-manager.ts` replace `undoNotes` with `turnNotes` (Decision 7):
  - `bind` on `tool-start` and `permission-request` with the turn key (the `user-turn` event id, else `local-<n>`);
  - the block staged before `runTurn` and taken by `promptContext`, never prepended to the prompt;
  - a block not taken goes back to the queue with the warn line.

  Verify: in `tests/chat-session-manager.test.cjs` and `tests/chat-turns.test.cjs`, replacing the undo-note cases:
  - the prompt sent is the user's text only;
  - the session options carry `promptContext`;
  - a block is taken once;
  - a decline during a running turn waits for the next one;
  - an untaken block comes back;
  - `tool-start` binds with the turn key.
- [x] 3.2 Add `SessionOptions.promptContext` (`src/core/ports/copilot-runtime.ts`), `createPromptContextHook` in `src/adapters/sdk/prompt-hook.ts` (reminder plus per-turn block; nothing and no `perTurn` call for a sub-agent; warn and no context on a throw; the debug line with lengths only), and its wiring in `src/adapters/sdk/copilot-runtime.ts` when either is set.
  - Tests: `tests/prompt-hook.test.cjs` (from 1.1, rewritten) and `tests/sdk-copilot-runtime.test.cjs`:
    - the hook is present with only a reminder, with only `promptContext`, and with both;
    - absent with neither;
    - the context text never in a log line.
- [x] 3.3 Add the integration case "hook: a per-turn block reaches the model once and stays out of the transcript" to `tests-integration/note-links.test.cjs` (Decision 7): two turns; `user.message` and `history.listRewindPoints()` hold the typed text only; the second turn gets no block; a sub-agent in turn one does not consume it. Verify: `npm run test:integration -- tests-integration/note-links.test.cjs` passes against the installed CLI (`copilot login`). Record the CLI version here.
  - Done 2026-12-05: `node --test tests-integration/note-links.test.cjs` against Copilot CLI 1.0.117 (protocol 4): the new case passes (the model repeated the code word in turn one, `user.message` and the rewind points held the typed text, the sub-agent in turn one did not take the block, two hook lines for two root prompts).

## 4. UI: the Changed notes block, leaving, the card and the command

- [x] 4.1 Add `src/ui/chat/review-host.ts` (replacing `undo-host.ts`) and `src/ui/chat/changed-notes.ts` (`ChangedNotesView`) between the status line and the input in `chat-view.ts` (Decision 8):
  - rows by label link with Accept and Decline as icon buttons (`setIcon` from the view's context: `check`, `x`; aria-label as tooltip, Decision 8, G1);
  - Accept all, and Decline all through `confirmDialog`;
  - hidden when empty;
  - re-rendered on review events for the view's conversation and on `shown`;
  - a click opens at the first change with `eState.line` (a created note at the top, a missing note "Note not found", never created);
  - button styles per Decision 12;
  - `ChatViewHost.vaultTools()`'s `Pick` updated;
  - `tests/helpers/fake-chat-host.cjs` stubs.

  Verify in `tests/changed-notes.test.cjs` and `tests/chat-view-wiring.test.cjs`:
  - rows and labels;
  - Decline without a dialog;
  - Decline all with a dialog, and Cancel changes nothing;
  - one summary notice;
  - a refused row stays;
  - two views of one conversation both update;
  - the open call with its line;
  - each row button has its aria-label ("Accept the agent's changes in <label>", "Decline the agent's changes in <label>") and its icon (`check`, `x`);
  - Decline and Decline all use the warning style.
- [x] 4.2 Accept on leave (Decision 9):
  - `Conversations.leave('switch' | 'new-conversation')` accepts only when `ChatViewHost.conversationShownElsewhere(id)` is false (new, in `ChatViews`);
  - `deleting(id)` always accepts, with trigger `delete`, also through retention's `leaveConversations` and while another view shows the conversation;
  - `onClose` does not accept;
  - the leave notice once, only for N > 0.

  Verify with tests in `tests/chat-view-wiring.test.cjs` or the conversations tests: switch with one view, switch with a second view showing it, new conversation, delete, delete while a second view shows it (accepted, notice), close.
- [x] 4.3 Remove the card's Undo:
  - in `renderers/permission.ts`: `renderUndo`, the subscription and `UNDO_LABEL`;
  - `UndoHost` in `context.ts`.

  Then replace the command in `main.ts`: same id `undo-last-agent-edit`, name "Decline agent changes in this note", no hotkey, `declineActiveNote()` per Decision 11. Wire the vault's `rename` and `delete` events into the existing loop at `main.ts:251` to `reviews.renamed` / `reviews.deleted`. Set the Edit dialog sentence in `message-edit.ts:97` to the new text.

  Verify:
  - `tests/vault-undo-card.test.cjs` is removed, and its "no button" cases move to `tests/permission-card.test.cjs` (an applied write's line has no Undo and no "Undone");
  - `tests/plugin-load.test.cjs` covers the command's name and id without a hotkey, no active note, no review, a decline, and two conversations picking the active view's;
  - rename and delete reach the review set;
  - `tests/message-edit.test.cjs:101` has the new text;
  - `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` pass.

## 5. Docs and manual checks

- [x] 5.1 Update `docs/architecture.md`:
  - `src/core/vault-tools/` (review, three-way, notices, declined notes, journal as record);
  - `session-manager.ts` (turn notes, prompt context);
  - `VaultPort` (`transform`) and the new `ReviewCountStore`;
  - `prompt-hook.ts`;
  - `src/ui/chat/` (block, review host; card without Undo);
  - `main.ts` (command, events, restart notice);
  - the ports and capabilities tables.

  Add to `AGENTS.md` Pitfalls that `tests-integration/note-links.test.cjs` also covers the per-turn block, and that `node-diff3` is ESM-only (tests rely on `require(esm)`). Link ADR 0036 from design.md (done) and from architecture.md.

  Verify: each new module is named once in architecture.md; `npm test` and `npm run build:release` pass.
- [x] 5.2 Manual checks, run in VERIFY. Use the dev Obsidian and the `obsidian-ui` MCP (AGENTS.md "Manual checks in Obsidian"), with "Agents can change notes" on, and scratch notes in the dev vault that are deleted afterwards. Take screenshots as `.ui-checks/turn-review-<step>.png`. Record the steps and results here:
  - (a) two turns that edit the same note: one entry in the block;
  - (b) Accept: the entry goes, the note stays; the row's Accept and Decline show the check and x icons with their tooltips;
  - (c) Decline after the user edited another line: the agent's change goes, the user's edit stays, and the notice says so;
  - (d) Decline where the user edited the agent's own line: that change stays, and the notice says how many;
  - (e) Decline of a created note: in the trash; created and then edited: refused, with a notice, and the row stays;
  - (f) Accept all; Decline all with its dialog, and Cancel;
  - (g) clicking a note that is not open: it opens at its first change;
  - (h) switching conversation: notice, reviews accepted; with a second view on the same conversation: not accepted;
  - (i) the next message after a Decline: the reply shows the agent knows, and the transcript does not show the note;
  - (j) the command "Decline agent changes in this note", on a note with and without a review;
  - (k) plugin reload (`npm run dev:obsidian -- reload`) with 2 open reviews: notice with 2;
  - (l) the write card has no Undo;
  - (m) `browser_console_messages` shows no errors;
  - (n) typing during a decline: in an open note with an open review, type a line and click Decline within a second; the typed line stays. If it is lost, stop and report: the plan comes back through UPDATE (design.md, Risks).

  Restarting Obsidian itself is "(human)" if the dev instance cannot do it.

  Done 2026-12-05 in VERIFY-1 with the dev Obsidian (1.15.1, `npm run dev:obsidian -- start`), the `obsidian-ui` MCP and Copilot CLI 1.0.117 (Claude Haiku 5.5), "Agents can change notes" on, scratch notes in `UI-check-turn-review/` (Plan, Sloths, Long with 150 filler lines, and the created Ideas, Ideas2) and a scratch conversation; both deleted afterwards. Agent writes were made by prompts naming the exact edits, each card allowed once. Screenshots in `.ui-checks/`:
  - (a) two turns edited Plan: one row, the review held two parts with the two `user.message` ids as turn keys (`turn-review-a-block.png`, unstyled, see 6.1; `turn-review-a-block-styled.png` after the fix).
  - (b) Accept on Sloths: the row went, the note kept "Beta: 2". Hovering the row's buttons shows Obsidian's tooltip with the aria-label ("Accept the agent's changes in Long"); icons `check` and `x` (`turn-review-b-tooltip.png`).
  - (c) and (n) Plan open, "Reviewer: Kim" typed on a new line and Decline clicked about 0.6 s later (the line not yet saved): the note holds "Status: draft" and "Reviewer: Kim", in the editor and on disk; notice "Declined the agent's changes in UI-check-turn-review/Plan." (`turn-review-c-n-decline-keeps-typing.png`).
  - (d) Long: the agent's line edited to "Marker: after (checked)", Decline: the line stays, notice "…; kept 1 change you had edited." (`turn-review-d-kept.png`).
  - (e) Ideas: Decline moved it to `.trash/` (the vault's "Deleted files" is local), notice "Moved Ideas to the trash." with an unresolved link. Ideas2 edited in the editor, then Decline: refused, notice "Ideas2 was created by the agent and you edited it; not moved to the trash.", row stays, warn line in the log (`turn-review-e-created-edited-refused.png`).
  - (f) Decline all with three rows (Ideas2 refused): the dialog says 3 notes; Cancel changed nothing; confirm reverted Sloths and Plan (Plan kept "Reviewer: Kim"), notice "Declined the agent's changes in 2 notes. 1 note was not declined; see Changed notes."; Accept all then closed Ideas2 and the block hid (`turn-review-f-decline-all-dialog.png`, `turn-review-f-accept-all-hidden.png`).
  - (g) Long (not open) clicked in the block: it opened with the cursor on line 152 ("Marker: after") and lines 138 to 153 in view (`turn-review-g-open-at-change.png`).
  - (h) A second chat view on the same conversation: Accept in one view updated both; "New conversation" in the second view kept the review open (no notice); "New conversation" in the first view accepted it with "Accepted the agent's changes in UI-check-turn-review/Plan." (`turn-review-h-leave-accepts.png`).
  - (i) After declining Plan, Long (1 kept) and Ideas, the next message ("did I decline any of your changes?", no tools) got a reply naming all three correctly, with the kept change and the trash; the transcript and the saved conversation hold no "plugin note" text (`turn-review-i-agent-told.png`).
  - (j) The command (name "Copilot Agents: Decline agent changes in this note", no hotkey) on Sloths with a review declined it; on Ideas2 (created, edited) it showed the refusal; on Sloths without a review: "UI-check-turn-review/Sloths has no agent changes to decline." (`turn-review-j-command.png`).
  - (k) `npm run dev:obsidian -- reload` with 1 open review, then with 2: notices "…in 1 note…" and "…in 2 notes from the last session were kept…", no review open after it (`turn-review-k-restart-1.png`, `turn-review-k-restart-2.png`).
  - (l) The write cards show "Allowed once: vault_edit_note <note>" with no Undo and no "Undone" (in every screenshot above).
  - (m) `browser_console_messages` level error over the whole session: 0 errors (warnings only from other plugins and the plugin's own warn lines).
  - Light and dark theme of the block, with the hover on Decline (`turn-review-theme-light-hover.png`, `turn-review-theme-dark.png`; dark by swapping the body class, no setting changed).
  - Restarting Obsidian itself: (human), not done; the plugin reload covers the same start path.

## 6. VERIFY fixes

- [x] 6.1 The Changed notes block had no styles: the header ran together ("Changed notes1"), each icon button sat on its own line, and `is-hidden` did not hide the block (found in 5.2 (a)). Add the block's rules to `styles.css` (header, rows in a line with the label cut by ellipsis, icon buttons at `--icon-xs`, Decline's `x` in the error colour without a filled background, also on hover, footer right-aligned, `is-hidden` → `display: none`) and a case in `tests/chat-styles.test.cjs` (fails without the rules). Verify: screenshots in 5.2, `npm test`, `npm run lint`, `npm run build`.
- [x] 6.2 `docs/architecture.md` still named the undo host and the undo notes in two places (the chat view's entry and `service.ts`): replace them with the review set, `turnNotes` and `declinedNotes`. Verify: `grep -n "undoNotes\|undo-host\|RenderContext.undo" docs/architecture.md` finds only "which replaced `undo-host.ts`".
