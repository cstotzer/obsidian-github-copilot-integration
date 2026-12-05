# Proposal: turn-review

## Why

A user who works on notes together with the agent wants to look at what the agent changed in the note itself, keep what is good and drop the rest, without clicking through a card per passage and without losing their own edits. Today every applied write has its own Undo on its card line. That Undo only works while the note still holds exactly the agent's text, so one keystroke in the note makes it refuse, and it knows nothing of the note across writes and turns.

A review per note that spans turns fixes this, and it is what the next two changes build on. `write-without-card` drops the per-call card: writes then apply at once, so the review becomes the only place to say no. `change-highlights` marks the review's changes in the editor. This change keeps the approval cards, so it can ship alone.

The plan comes from the draft "agent writes apply at once and are reviewed in the note". Christoph accepted it on 2026-12-05 ("Ok" to the plan and to questions A to C, all as recommended).

## What Changes

- **A review per note per conversation, across turns.** Each note the agent changed has one open review in the conversation that changed it. The review starts with the agent's first write since the last accept or decline. Later agent writes to the same note, in this turn or later ones, add to the same review. Sending the next message is never blocked. Reviews are built from the journal's applied writes and live in memory only.
- **Changed notes block** above the chat input. It lists the conversation's open reviews, each note by its label as a link (ADR 0032), with **Accept** and **Decline** per note (icon buttons, a check and an x, with tooltips) and **Accept all** / **Decline all**. It is hidden when there is no open review. Clicking a note opens it scrolled to its first change, also when the note is not open in an editor.
- **Accept** closes the review and leaves the note as it is.
- **Decline** reverts only the agent's changes the user did not touch. It merges three ways (the text before the agent's write, the agent's text, the current text), and where the user changed a line the agent changed, it keeps the user's text. A line the user only added or removed next to the agent's change does not stop the revert. A notice names the note and says how many changes it kept because the user had edited them. A note the agent created goes to the trash, as Obsidian's "Deleted files" setting says. If the user edited that note, the decline is refused with a notice and the review stays open.
- **The agent is told** which notes were declined, with the conversation's next message. Each declined note gets one line in that turn's additional context, delivered like the link reminder (ADR 0034), so the user's text and the transcript stay as typed. This replaces the undo notes.
- **Leaving a conversation accepts its open reviews**, with a notice that says how many notes were accepted. Switching and a new conversation accept once no other chat view still shows the conversation; deleting it always accepts. Closing the chat view does not accept them (design.md Decision 9).
- **Restart:** open reviews are lost. After a restart or a plugin reload they count as accepted. On the next start, a notice says how many were dropped. Only the count is kept, in Obsidian's per-vault local storage.
- **BREAKING (user-visible):** the per-write **Undo** on the write card's line goes, together with "Undone". The note's Decline replaces it. The command **"Undo last agent edit"** becomes **"Decline agent changes in this note"**: it declines the open review of the note in the active editor. Christoph chose this in the BRIEF thread on 2026-12-05 at 14:09Z, answer "1". The command id stays, so an existing hotkey keeps working, and there is no default hotkey.
- The undo journal stays as the record of applied writes, and reviews are built from it. Its undo operations and `undo-notes.ts` are removed.
- A new library, `node-diff3` 4.0.0 (MIT, no dependencies), runs the line-based three-way merge in core. It adds 3,655 bytes to the minified `dist/main.js`, which goes from 723,078 to 726,733 bytes (design.md, Decision 1).
- The new ADR 0036 "Agent note writes are reviewed per note, after they are written" is **Proposed**. It amends ADR 0034 point 5 so that the prompt hook carries per-turn context. ADR 0022 has no undo sentences and stays unchanged; the undo design it replaces is vault-undo's design.md, Decisions 2 to 7.

## Out of scope

- No card for writes, edits applied to the current text, removing `PendingWrites`/`prepare`, and the bug with parallel edits to one note: `write-without-card`.
- Editor highlights (gutter bar, removal marker, chunks mapped through typing): `change-highlights`.
- Accept or Decline per chunk, reviews that survive a restart, marks in Reading view, a file-explorer dot, Edit/Regenerate declining one turn's part (`rewind-note-edits`; this change only keys each part by its turn), and `vault_edit_note` with a list of edits.
- The user guide and the known-gaps register, which are updated after the merge.

## Settings and log output

- **plugin-settings:** no stored setting is added, renamed or removed, so there is no migration. The restart count is not a setting (ADR 0013): it is a run marker in Obsidian's per-vault local storage (`App.saveLocalStorage`), not in `data.json` (design.md, Decision 10).
- **diagnostics-logging:** new `vault-tools` lines, written where vault results become review outcomes and never with note text:
  - info when a review is accepted or declined;
  - info when a decline keeps changes the user edited;
  - warn when a decline or a trash is refused;
  - error when a decline fails;
  - debug for the change computation.

  The undo info lines and the undo notes' debug lines go. The applied-write info line stays as it is (design.md, Log points).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: these requirements are removed and replaced by review requirements: the card's Undo, Undo and the scope, the command "Undo last agent edit", Undo refused when the note changed, Undo lasts for the run, the agent told about an undo, undo notes once and in order, Undo logging, and Undo notices by label. Added: the review per note, Accept, Decline (three-way, a created note, a refusal), Decline independent of the scope and the setting, the command "Decline agent changes in this note", accepting on leave and on restart, renamed and deleted notes, the declined-notes line for the agent, review logging, and review notices by label.
- `chat-controls`: the Changed notes block with its per-note and all buttons, and opening a note at its first change. "Edit asks before it removes messages" changes one sentence: the agent's note edits from removed turns stay in the notes and in Changed notes.

## Known gaps

From the PM register (`known-gaps.md`):

- **Partly fixes:** "Agent writes go through the vault, not through an open editor: Ctrl+Z in the editor does not undo them … Undo is the Undo button and the "Undo last agent edit" command (`vault-undo`)."
  - Decline per note replaces the button and the command.
  - Decline keeps the user's own edits.
  - Ctrl+Z still does not undo agent writes, and the editor shows no marks until `change-highlights`.
  - New status: partly fixed.
- **Stays:** "Undo lasts only for the current Obsidian run …". Reviews are in memory too. After a restart they count as accepted, and a notice says how many. The row's text changes: Undo becomes Decline, there is no 100-write cap per review, and the notice is new. New status: open, reworded.
- **Not fixed:** "Editing a message does not undo the agent's note edits from the removed turns …". That is `rewind-note-edits`. The review keys each part by its turn, so that change can decline one turn's part.
- **Not fixed here (`write-without-card`):** "Several `vault_edit_note` calls on one note in one turn …" and "One passage per `vault_edit_note` call …".
- **Found:**
  - Closing a chat view keeps its conversation's open reviews until the chat shows that conversation again or Obsidian restarts. The view cannot tell a user's close from Obsidian closing it at quit (Decision 9). Proposed as a new row, status open (by design).

## Impact

- **Core** (`src/core/vault-tools/`):
  - new `review.ts` (`ReviewSet`: reviews per conversation and note, parts keyed by tool call and turn, accept, decline, rename, delete, events, the open count);
  - new `three-way.ts` (`node-diff3`: revert one write onto the current text, count changes, find the first change line);
  - new `review-notices.ts` (notice parts and texts);
  - new `declined-notes.ts` (the agent's lines, replacing `undo-notes.ts`);
  - `journal.ts` loses `undo`/`undoLast` and becomes the record of writes;
  - `service.ts` wires the review set.
- **Core** (`src/core/chat-session/session-manager.ts`): it binds tool calls to the conversation and its turn on `tool-start` and `permission-request`. The declined notes go through a per-turn prompt context instead of before the prompt.
- **Ports:**
  - `VaultPort` gains `transform(path, fn)`, a read-and-write in one `vault.process`;
  - a new `ReviewCountStore` port (`src/core/ports/review-count.ts`);
  - `SessionOptions` gains `promptContext`.
- **Adapters:**
  - `src/adapters/obsidian/vault.ts` (`transform`);
  - new `src/adapters/obsidian/review-count.ts` (local storage);
  - `src/adapters/sdk/prompt-hook.ts` (reminder plus per-turn context);
  - `src/adapters/sdk/copilot-runtime.ts`.
- **UI:**
  - new `src/ui/chat/changed-notes.ts` (the block) and `src/ui/chat/review-host.ts` (replacing `undo-host.ts`);
  - `chat-view.ts`, `conversations.ts`, `chat-views.ts`, `renderers/permission.ts` (the card's Undo goes), `context.ts`, `note-notice.ts`.
- **Wiring** (`src/main.ts`): the command, the vault's `rename`/`delete` events to the review set, the restart notice, and the review set handed to the chat views.
- **Dependencies:** `node-diff3` 4.0.0 (bundled, ESM only; the tests load it through Node's `require(esm)`, Node ≥ 20.19, Decision 1).
- **Docs:** `docs/adr/0036-…` (Proposed), `docs/architecture.md`, `AGENTS.md` (the pitfall for `tests-integration/note-links.test.cjs` also covers the per-turn context).
- **Tests:**
  - new: `tests/review-set.test.cjs`, `tests/review-three-way.test.cjs`, `tests/declined-notes.test.cjs`, `tests/changed-notes.test.cjs`;
  - changed: `tests/vault-undo-*.test.cjs` (replaced), `tests/chat-view-wiring.test.cjs`, `tests/permission-card.test.cjs`;
  - integration: `tests-integration/note-links.test.cjs` (per-turn context).
