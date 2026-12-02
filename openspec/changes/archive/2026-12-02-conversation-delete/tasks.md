# Tasks: conversation-delete

Known gaps (register kept outside this repo):
- Fixed: F14 for delete (retention stays open for `conversation-retention`); F18 chat-session for chat (a deleted conversation's sessions are deleted; kept conversations keep theirs on purpose, ADR 0026); F18 conversation-history; `data.json.bak-v4` kept forever; empty conversations pile up.
- Unchanged: unreadable conversation files removed only by hand; F18 editor-actions; load reads every conversation file.

## 1. Baseline first

- [x] 1.1 Check that the touched baseline requirements have tests against the current code, and add any that are missing before changing code: conversation-history "The user starts a new conversation", "A conversation records the Copilot sessions it started", "The user switches to an earlier conversation" (leaving a conversation stops its turn and closes its session), and the move keeping `data.json.bak-v4` (`tests/conversation-store.test.cjs`, `tests/chat-turns.test.cjs`, `tests/conversation-move.test.cjs`). Verify: `npm test` and `npm run build:release` pass.

## 2. Core: store, index and cleanup

- [x] 2.1 In `tests/conversation-format.test.cjs` and `tests/conversation-store.test.cjs` (red, then green): `index.json` reads and writes `sessionsToDelete` (malformed entries dropped); `ConversationStore.delete(id)` removes the conversation, queues the file removal after any waiting write of it (a waiting write never recreates the file), adds its session ids to the pending list, writes the list, logs info "Conversation deleted" (id, sessions count), and resolves false for an unknown id (design.md Decision 2). Verify: `npm test` and `npm run build:release` pass.
- [x] 2.2 In `tests/conversation-store.test.cjs` (red, then green): `open()` removes conversations without messages that are not current and not read-only, writes the list, logs debug "Empty conversations removed" (count); not with `options.legacy` (Decision 6). Verify: `npm test` and `npm run build:release` pass.
- [x] 2.3 `deleteSession` on the runtime port, the SDK adapter (`'gone'` for "Session not found") and `RuntimeManager` (same waiting and errors as `resumeSession`), with tests in `tests/sdk-copilot-runtime.test.cjs` and `tests/runtime-manager.test.cjs` (red, then green; Decision 3). Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [x] 2.4 New `tests/session-cleanup.test.cjs` (red, then green): `SessionCleanup.run()` deletes the pending ids one at a time; deleted and gone leave the list; another error counts an attempt and warns "Copilot session could not be deleted"; the third failure drops the id and warns "Gave up deleting a Copilot session"; `RuntimeNotRunning` ends the run without an attempt; a run asked for during a run runs again; the list is saved once; info "Copilot sessions deleted" with the counts (Decision 3, log points). Verify: `npm test` and `npm run build:release` pass.

## 3. The backup

- [x] 3.1 `SettingsStorage.removeBackup(name)` in the Obsidian adapter (`tests/obsidian-settings-storage.test.cjs`) and its call in `openStores()` (`tests/conversation-move.test.cjs`): removed after a committed move and on a load at version 5 or later; kept for an unreadable `data.json` and a held or failed move; info "Removed the backup of the plugin data" only when a file was removed; a failure warns (Decision 7). Verify: `npm test` and `npm run build:release` pass.

## 4. Chat views

- [x] 4.1 In `tests/chat-turns.test.cjs` (red, then green): "New conversation" keeps a current conversation without messages and adds none (Decision 6).
- [x] 4.2 In `tests/chat-turns.test.cjs` and a plugin-level test (red, then green): `plugin.deleteConversation(id)` makes every view showing it leave it like a switch (queued messages back, cards denied, turn stopped, session closed) and show the most recently used other conversation with messages, or a new empty one; a view with only a session for it closes it; the delete waits for the closes, then deletes, saves the current id and runs the cleanup; the cleanup also runs when the runtime becomes ready (Decision 4). Verify: `npm test` and `npm run build:release` pass.
- [x] 4.3 In `tests/conversation-list-ui.test.cjs` (red, then green): the history row's delete button asks, does not choose the row, and refreshes the list in place after a confirmed delete; Cancel keeps it; the command "Delete current conversation" asks for the current conversation and shows the notice for one without messages (Decision 5). Styles in `styles.css` (theme variables). Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 5. Integration, docs and checks

- [x] 5.1 In `tests-integration/session-resume.test.cjs` (or a new `session-delete.test.cjs`): `deleteSession` of a session removes it (a resume then rejects), and of an unknown id maps to `'gone'`; record the CLI's message. Run `npm run test:integration` against the installed CLI.
- [x] 5.2 Update `docs/architecture.md` (store, cleanup, port, history modal) and add ADR 0027 to `docs/adr/README.md`. Verify: `npm test` and `npm run build:release` pass.
- [x] 5.3 UI checks in the dev Obsidian (AGENTS.md, Manual checks; screenshots `.ui-checks/conversation-delete-*.png`): (a) the history shows a trash button on hover/selection; deleting a non-current conversation asks, removes it, keeps the modal open; (b) "Delete current conversation" on the conversation on screen shows the previous one; (c) deleting while a reply runs stops it first; (d) the deleted conversation's file is gone from `conversations/` and its session ids from `index.json` once Copilot ran the cleanup (CLI no longer resumes them); (e) "New conversation" twice adds one conversation; (f) after a reload, `data.json.bak-v4` is gone and empty non-current conversations are removed. The look is Christoph's (human).

## Records

- 5.1 (2026-12-02, CLI 1.0.117, protocol 4): `tests-integration/session-delete.test.cjs` 3/3. A deleted session no longer resumes; an unused session is deleted; an unknown id answers "Request session.delete failed with message: Session file not found for <id>", which the first run showed the adapter's pattern ("Session not found") did not match. The pattern is now `/session (file )?not found/i`, with a unit case for the real text.
- 5.3 (2026-12-02, dev Obsidian through `npm run dev:obsidian`, driven over CDP; dev vault `data-engineering-wiki-main`):
  - (f) first load of this build: "Removed the backup of the plugin data" logged, `data.json.bak-v4` gone; 7 empty conversations removed (98 → 91 files with the list), the conversations still show.
  - (e) "New conversation" twice from a conversation with messages: 90 → 91 → 91.
  - (a) the history shows the trash button on the selected row (opacity 1), hidden on the others (`.ui-checks/conversation-delete-a-history.png`); its click opened "Delete conversation" naming "Reply with only: hi" with Cancel and a red Delete (`-a-confirm.png`); after Delete the history stayed open with 89 rows (`-a-after.png`).
  - (d) its file left `conversations/`, `index.json` has no `sessionsToDelete`, the log has "Conversation deleted" (sessions 1) and "Copilot sessions deleted" (deleted 1), and `~/.copilot/session-state` no longer has session `60d4b0c1-…`.
  - (b) "Delete current conversation" on "Say bello": the view then showed the most recently used other conversation ("Remember the word Heron…") and its title (`-b-current.png`).
  - (c) delete while a reply ran: the log shows "Turn ended: cancelled" before "Conversation deleted"; the file was not written again; its session left the CLI's store; Send came back.
  - Not run live: the Copilot-stopped path (ids wait in `index.json` until the next start); covered by `tests/session-cleanup.test.cjs` and the store tests.
  - The look: Christoph (human).

Verify (openspec-verify-change), 2026-12-02: 12/12 tasks. Requirements: 2 MODIFIED ("The user starts a new conversation": `createNewThread` keeps an empty current one; "A conversation records the Copilot sessions it started": deleted only with the conversation, `ConversationStore.delete`) and 5 ADDED, each implemented (`store.ts`, `session-cleanup.ts`, `open.ts`, `history-modal.ts`, `chatView.ts`, `main.ts`) and tested: store/format/cleanup/move/settings-storage/history-UI/chat-turns tests, the integration test and UI checks a–f; the Copilot-stopped scenario by unit tests only (noted above). Design Decisions 1–7 followed; one log-point row named the wrong place (the chat view) and was corrected to `plugin.deleteConversation`. No critical issues, no open warnings.
