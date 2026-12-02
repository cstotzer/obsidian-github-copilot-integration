# Tasks: conversation-store

Decisions are in design.md and [ADR 0025](../../../docs/adr/0025-conversations-are-stored-outside-the-plugin-data-file.md). Every group ends with `npm test` and `npm run build:release` passing, and `npm run lint` and `npm run typecheck` clean. The prompt recall tests (`tests/prompt-history.test.cjs`, the prompt-recall cases in `tests/chat-turns.test.cjs`) stay green and are not edited.

## 1. Baseline tests on the current code

- [x] 1.1 Add `tests/conversation-baseline.test.cjs` (green on the current code) for the `conversation-history` requirements this change touches. Use the plugin with a fake `SettingsStorage`, as `tests/settings-baseline.test.cjs` does, and a fresh plugin for each "restart":
  - a completed, a failed and a tool-call reply each survive a restart
  - the chat reopens the current conversation with its messages in order
  - the first open with nothing saved creates, makes current and saves a conversation
  - "New conversation" keeps the previous one saved, and after a restart shows the new one

  Cases that already exist in `settings-baseline.test.cjs` are referenced by name in a comment, not repeated. Verify: the file passes on `release/1.5`'s code, and `npm test` and `npm run build:release` pass.
- [x] 1.2 Check `tests/settings-baseline.test.cjs`, `tests/settings-store.test.cjs` and `tests/plugin-data.test.cjs` against the `plugin-settings` requirements this change modifies:
  - the version written
  - each migration step, including that no step writes
  - the unreadable file
  - the newer version, including a reply completing in that session
  - an invalid chat option
  - options and conversations kept by each other's saves

  Add the missing cases, green on the current code. Verify: each modified requirement has a test named after it, and `npm test` and `npm run build:release` pass.

## 2. Core: formats, port and store

- [x] 2.1 Add `src/core/ports/conversation-storage.ts` (design.md Decision 4) and `tests/helpers/memory-conversation-storage.cjs`, an in-memory port with failure injection per call and per id that records calls.
  - Add `src/core/conversation-history/format.ts` (Decision 3):
    - `CONVERSATION_FORMAT`, `INDEX_FORMAT`
    - `parseConversation` → `{ thread } | { skip: reason }` | `{ thread, newer: true }`
    - `serializeConversation`, `parseIndex`, `serializeIndex`, `isFileId`
  - Move `isChatThread`, `isChatMessage`, `readMessage` and `stopRunning` from `src/core/chat/settings.ts` into it. Re-export them from `src/core/chat/settings.ts` until group 5.
  - Tests first in `tests/conversation-format.test.cjs` (red, then green):
    - round trip with unknown keys at every level
    - each skip reason
    - `sessionIds` validation
    - newer format
    - a missing `formatVersion` read as 1
    - an id mismatch

  Verify: the new tests and `tests/chat-data.test.cjs` pass, and `npm test` and `npm run build:release` pass.
- [x] 2.2 Implement `ConversationStore.open` (Decisions 5 and 6). Tests first in `tests/conversation-store.test.cjs` on the in-memory port, one case per `conversation-history` scenario that needs no view:
  - a broken file is skipped, kept, never written, and counted in the report
  - a newer conversation is shown and never written
  - a malformed message is dropped
  - a missing or bad index is rebuilt and written
  - G1: a missing current gives the most recently updated one; with none, the current id is null
  - the settings store's `issue` stays null

  Add the log-point cases with the recording `Log` fake for "Conversations loaded", "Conversation skipped" (no file text, no parser message), the list-rebuilt warn and debug lines, and "Current conversation not found…". Verify: the cases pass, and `npm test` and `npm run build:release` pass.
- [x] 2.3 Implement `save(id)`, `saveIndex()`, `whenIdle()` and `recordSession()` (Decisions 4 and 8). Tests first:
  - a save writes exactly that conversation and the index, and no other id
  - the text is taken at request time
  - coalescing of a waiting write
  - the queue order
  - a failing write rejects only its caller and the next one runs
  - a newer conversation is never written
  - `recordSession` appends without duplicates and saves
  - the debug lines "Conversation written", "Conversation list written" and "Session recorded"

  Verify: the cases pass, and `npm test` and `npm run build:release` pass.

## 3. Migration (settings version 5)

- [x] 3.1 In `src/core/settings/`:
  - `SETTINGS_VERSION = 5`
  - `MIGRATIONS[4]`, which removes `threads` and `currentThreadId` from `chatSettings`
  - `migrate(data, from, to?)`
  - the `SettingsStore` option `writeVersion` (migrate and write up to that version)
  - `commitMove(movedIds)`: re-read, hold if an unseen conversation is found, else write version 5
  - `SettingsStorage.backup(name)`, which keeps an existing backup
  - `chatSection` reduced to `autoIncludeContext` plus unknown keys

  Tests first in `tests/settings-migrations.test.cjs` and `tests/settings-store.test.cjs`:
  - the 4 → 5 step is pure and keeps the other keys
  - `writeVersion: 4` keeps `threads` across option saves
  - each `commitMove` path, including ADR 0013's read-only cases

  Update the cases from group 1 whose expected version is now 5 (the delta spec's scenarios). Verify: `npm test` and `npm run build:release` pass.

  **Moved to 5.2 (apply, 2026-12-02):** the `chatSection` reduction, and updating the plugin-level cases from group 1 to version 5. Reducing the section before the wiring would leave `main.ts` and `chatView.ts` without conversations (and typecheck red) for groups 3 and 4. Until 5.2, `main.ts` opens the settings with `writeVersion: 4`, so the plugin behaves as before. The pure version tests (`settings-migrations`, `settings-sections`, the newer-version case in `settings-plugin`) moved to 5 and 6 here.
- [x] 3.2 Implement `src/core/conversation-history/move.ts` and `open.ts` (`openStores`, Decision 7). Tests first in `tests/conversation-move.test.cjs`, one per path:
  - success
  - nothing to move
  - the backup fails
  - a write fails
  - the verify fails, removing only this run's files
  - the commit finds an unseen conversation
  - a retry with a newer folder copy, which is kept
  - an id that cannot be a file name
  - an unreadable `data.json`
  - a newer `data.json`

  Each failure path checks:
  - `data.json` is unchanged
  - the store shows the union
  - an option save keeps the threads
  - the next open finishes the move

  Add the log cases: "Conversation move started", "Conversation move finished", "Conversation move failed…" with `{ step }`, and "Conversation left out of the move". Verify: the cases pass, and `npm test` and `npm run build:release` pass.

## 4. Obsidian adapter

- [x] 4.1 Implement `src/adapters/obsidian/conversation-storage.ts` on `app.vault.adapter` with `manifest.dir` (Decisions 2 and 4):
  - the temp-file replace
  - the recovery on read, with the warn line "Interrupted conversation write resolved"
  - `mkdir` on the first write
  - one retry of `remove` and `rename`

  Also implement `ObsidianSettingsStorage.backup`. Test in `tests/obsidian-conversation-storage.test.cjs` with a `DataAdapter` fake over `node:fs` in a temp folder from `fs.mkdtemp`. The fake mirrors probe 2: a non-atomic `write`, and a `rename` that throws on an existing target. Cases:
  - a round trip
  - each crash point of the replace, simulated by leaving `T.tmp` with or without `T`, read back
  - a missing folder lists `[]`
  - the backup is kept on a second call

  Verify: the test and `npm run lint` pass (adapter rules), and `npm test` and `npm run build:release` pass.

## 5. Session ids and wiring

- [x] 5.1 Session ids (Decision 8):
  - `CopilotSession.id`
  - `SdkSession.id` from `sdk.sessionId` (`SdkSessionLike` picks `sessionId`)
  - fake sessions get ids
  - `ChatSessionManagerOptions.onSessionCreated`

  Tests first in `tests/sdk-session.test.cjs` and `tests/chat-session-manager.test.cjs`: the id passes through, and the callback fires once per new session, including after a model change and after a dropped session. Verify: `npm test` and `npm run build:release` pass.
- [x] 5.2 Wire it up (Decisions 1 and 11):
  - `main.ts`:
    - `loadSettings()` calls `openStores()`
    - it builds `plugin.conversations` and the shared `plugin.chatData` (accessors onto both stores)
    - the skipped and newer notices
    - `reportConversationSaveFailure()`: one notice for the first failed conversation save in a run, later failures only logged (design.md Decision 11)
    - `conversationExists` on the store
    - `whenIdle()` on unload, not awaited by Obsidian
    - remove the interim `writeVersion: 4` (from 3.1)
  - `chatSection` reduced to `autoIncludeContext` plus unknown keys (moved from 3.1), and the plugin-level cases from group 1 updated to version 5
  - `chatView.ts`:
    - `loadSettings()` takes `plugin.chatData`
    - `saveSettings()` becomes `saveConversation(threadId)` at each call site
    - `onClose` saves the current thread and the turn's thread
    - it passes `onSessionCreated`
  - Test (in `tests/plugin-data.test.cjs`, with the in-memory port failing every write): two failed saves in one run, from two chat views, show exactly one notice, and both log "Could not save the conversation". After a new plugin load, a failure shows the notice again (spec scenario "A save that fails is reported once per run").
  - Remove the re-exports from 2.1, and list any new imports in the `mocks` of the tests that load `main.ts` or `chatView.ts` (AGENTS.md).

  Verify:
  - the group 1 baseline tests pass on the new code, with only the version numbers changed in 3.1
  - the prompt recall tests pass unedited
  - `grep -rn "get('chat').threads" src` finds nothing
  - `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass

  **Done (apply, 2026-12-02):**
  - Tests load the plugin with `loadSettings({ settingsStorage, conversationStorage })` through `tests/helpers/plugin-disk.cjs` (data.json with backups, and the conversation folder). Without it a test plugin has no plugin folder: the backup fails and the move rolls back.
  - Prompt recall: `tests/prompt-history.test.cjs` and the prompt-recall cases are unedited. Their shared helper `openChat` in `tests/chat-turns.test.cjs` changed one line: it gives the view `plugin.chatData` instead of stubbing `settingsStore.get('chat')`, since the view now reads `plugin.chatData` (Decision 1).
  - Group 1: `tests/conversation-baseline.test.cjs` passes with only its harness changed. In `tests/settings-baseline.test.cjs` the harness changed, conversation assertions read the folder, and the cases the delta spec changes moved to version 5; a version 2 or 3 load with conversations now writes once (the move).
  - `tests/plugin-data.test.cjs` was rewritten for separate stores (one store per file is now the point), including "A save that fails is reported once per run".

## 6. Docs

- [x] 6.1 Update the docs:
  - `docs/architecture.md`:
    - `src/core/conversation-history/`, the `ConversationStorage` port row (Built)
    - the module row of `conversation-history`
    - `main.ts` (`openStores`, `chatData`), the chat view (saves by conversation)
    - the `SettingsStorage` row (`backup`)
  - `AGENTS.md`, Pitfalls: conversations live in `<plugin folder>/conversations/` behind `ConversationStorage`, never in `data.json`; tests use `tests/helpers/memory-conversation-storage.cjs`.
  - `docs/adr/0025-…`: set Accepted once the human agrees, and its row in `docs/adr/README.md`.
  - The Purpose of `openspec/specs/conversation-history/spec.md` ("Saves chat conversations with the plugin data…" → apart from the plugin data) at archive.
  - Re-check `docs/known-gaps.md` against what was built.

  Verify: `grep -n "conversation-history/" docs/architecture.md` and `grep -n "conversations/" AGENTS.md` find the entries, and `npm test` and `npm run build:release` pass.

  **Done (apply, 2026-12-02):** architecture.md, AGENTS.md and the moved reference in known-gaps.md updated; the known-gaps rows from the proposal match what was built. Still open: ADR 0025 stays Proposed until the human agrees (then Accepted here and in `docs/adr/README.md`), and the Purpose of `openspec/specs/conversation-history/spec.md` changes at archive.
  **Done (2026-12-02):** ADR 0025 Accepted (Christoph) in the ADR and `docs/adr/README.md`. The new Purpose is in the delta spec `specs/conversation-history/spec.md` (`## Purpose`, as earlier changes did); check at archive that it reached `openspec/specs/conversation-history/spec.md`.

## 7. Manual checks (Obsidian CLI, dev vault)

Before the checks:
- `obsidian eval code="app.vault.getName()"` must name the dev vault that `copy-to-obsidian.sh` copies into. Stop and ask otherwise.
- Copy the dev vault's `.obsidian/plugins/copilot-agents/data.json` to the scratchpad. Restore it after the checks, and delete `conversations/` and `data.json.bak-v4` then, so the vault ends as it started.
- Each "restart" is `obsidian plugin:reload id=copilot-agents`. After each step, `obsidian dev:errors` must be empty, apart from the errors a step expects.

Record each check in this file: what was run, and the result.

- [x] 7.1 Migration and the normal path:
  1. Install the current release's build: check out `release/1.5` in a worktree (`git worktree add`), run `npm run build:release` there, and copy its `dist/main.js` into the dev vault's plugin folder. Chat until the history holds at least one reply with tool blocks (a vault read) and one cancelled reply, then note the thread count and current id from `data.json`.
  2. Build this branch (`npm run build`) and reload. Expected:
     - `conversations/` holds one file per thread plus `index.json`
     - `data.json` has `settingsVersion` 5 and no `threads`
     - `data.json.bak-v4` equals the copy
     - the chat shows the same current conversation with its tool blocks (DOM query on `.copilot-chat-message`)
     - the log has "Conversation move finished" with the counts
  3. Reload: same conversation, no move lines.
  4. Click "New conversation", send a message, reload: the new one is current and the old file is unchanged (compare its `mtime` before and after through `app.vault.adapter.stat`).
  5. Repeat the save probe (design.md, probe 3) against the real store through the plugin: time `plugin.conversations.save(id)` and `whenIdle()`, and record the numbers next to the design's table.
  6. Prompt recall after the reload: Up in the empty input recalls the newest prompt.
  7. Two chat views: open a second view (`app.workspace.getRightLeaf(false).setViewState({type:'copilot-chat'})`), start a new conversation in one, complete a reply in the other, reload. Both conversations are saved, and the first view's new one is current.
  **Record 7.1 (2026-12-02, Obsidian 1.15.1, macOS, dev vault `data-engineering-wiki-main`, confirmed with `app.vault.getName()`; `data.json` and `main.js` copied to the scratchpad first):**
  1. `release/1.5` built in a worktree and copied in. A new conversation with a `vault_read_note` reply (tool block `succeeded`) and a cancelled reply (`handleAbort()` after 4 s). `data.json`: version 4, 89 conversations, current `1796226987461`. Copied as the pre-move state.
  2. This branch (`npm run build`), reload. "Conversation move started" `{conversations: 89, bytes: 722675}`, "Conversation move finished" `{written: 89, kept: 0, durationMs: 112}`. `conversations/` holds 89 files plus `index.json` (current `1796226987461`). `data.json` is version 5, `chatSettings: {autoIncludeContext: true}`, 925 KB → 3.3 KB. `cmp data.json.bak-v4` with the copy: equal. The chat shows the current conversation's 4 messages with the tool block (`.copilot-transcript-tool`). The task's selector `.copilot-chat-message` is outdated: messages are `.copilot-message`. `dev:errors` empty.
  3. Reload: same conversation, the cancelled notice is shown, no move lines, `data.json` mtime unchanged. "Conversations loaded" `{conversations: 89, durationMs: 38}`. The closing view's `onClose` writes its conversation and the list before the next load (expected).
  4. New conversation, one reply, reload: the new one (`1796227054823`) is current; the old file's mtime (`adapter.stat`) is unchanged (1796227042539 before and after).
  5. Save probe on the real store (5 runs, median, `save(id)` + `whenIdle()`): current conversation 871 B: wall 1.3 ms, synchronous part 0.0 ms; largest conversation 129,461 B: wall 3.4 ms, synchronous 0.3 ms; list 14,721 B for 90 conversations. Recorded in design.md, probe 3.
  6. Up in the empty input recalls "Reply with the single word: ok" (the newest prompt).
  7. Second view through `getRightLeaf(false)`: a new conversation in the first (`1796227090571`), a completed reply in the second (`1796227054823`), reload. Both saved; `index.json` current is the first view's new one. The second conversation's file holds two `sessionIds` (a session before and one after a reload).
  After the checks: plugin disabled (`app.plugins.disablePlugin`), then `main.js` and `data.json` restored from the copies (checksums equal), and `conversations/` and `data.json.bak-v4` removed from the shell while Obsidian ran. **Obsidian crashed** on the following `app.plugins.enablePlugin` (the `eval` never returned; no log line until the human restarted it at 17:01:22; no crash report). After the restart the folder was checked again and is as it started. Next time: restore with Obsidian closed, or with the plugin's files swapped and then `obsidian plugin:reload`, never by swapping files under a disabled plugin and re-enabling it through `eval`. Steps 7.2.2–7.2.5 also toggled the plugin through `eval`, outside the AGENTS.md loop; ask before doing that again.

- [x] 7.2 Broken files (dev vault, with `eval` writing only inside `conversations/`):
  1. Overwrite one non-current conversation file with `{oops`, then reload. Expected:
     - one notice says one conversation could not be read
     - the warn line "Conversation skipped" has the reason `not-json` and no file text
     - after a reply and an option change, the file still reads `{oops` and `data.json` has the option
  2. Delete `index.json`, then reload. Expected: the most recently updated conversation is current, `index.json` exists again, and the warn line "Conversation list … rebuilt" is logged.
  3. Set `currentId` in `index.json` to `missing`, then reload. Expected: the most recently updated conversation is shown, and the warn line "Current conversation not found…" is logged.
  4. Leave a `<id>.json.tmp` beside a removed `<id>.json`, then reload. Expected: the conversation loads, and the warn line "Interrupted conversation write resolved" says `kept: 'new'`.
  5. Write `formatVersion: 2` into one file, then reload. Expected: the newer-version notice, and the file is unchanged after a reply in it.

  **Record 7.2 (same session):**
  1. `1795896667601.json` overwritten with `{oops`, reload. One notice, "Copilot Agents could not read 1 saved conversation. It was left as it is; see the log." The warn line is "Conversation skipped" `{"id":"1795896667601","reason":"not-json","bytes":5}`, with no text. After a completed reply the file still reads `{oops`. **Not run:** the option change. Changing a setting through `eval` was refused (AGENTS.md: `eval` never changes settings). It is covered by `tests/settings-plugin.test.cjs` and `tests/plugin-data.test.cjs`; left for the human to check in the settings tab.
  1. (repeated 2026-12-02, 17:18–17:21, with the human) The move was run again on the restored vault: 88 conversations in 89 ms. `1795896667601.json` (not current) was overwritten with `{oops` and the plugin reloaded with `plugin:reload` (no `eval` writes, no enable/disable). The warn line is "Conversation skipped" `{"id":"1795896667601","reason":"not-json","bytes":5}` and "Conversations loaded" shows `{conversations: 87, skipped: 1}`. The notice could not be read from the DOM: the window had no focus, and a test notice did not appear there either. The human checked the notice by eye after a reload and did step 3: a reply completed in the current conversation (`1796223183461` written, 46,242 B), and "Default chat model" was changed in the settings tab. Step 4: `1795896667601.json` still reads `{oops`, and `data.json` has `defaultChatModel` `claude-haiku-5.5` (before: `gpt-6-luna`), version 5, no conversations. `dev:errors` empty. Restore afterwards: with Obsidian closed, from `~/data.json.before-7.2.1` (human).
  2. `index.json` deleted. A plain reload does not test this: the closing view's save rewrites the list first. So the plugin was disabled (`app.plugins.disablePlugin`, not saved), the file removed, and the plugin enabled. The most recently updated conversation (`1796227090571`) is current, `index.json` exists again, and the log has warn "Conversation list missing or unreadable; rebuilt" `{"reason":"missing"}`.
  3. `currentId` set to `missing` (same disable and enable). `1796227090571` is shown, and the log has warn "Current conversation not found; using the most recently updated" `{"missing":"missing","current":"1796227090571"}`.
  4. `1795899561629.json` moved to `.json.tmp` (same). The conversation loads, the `.tmp` is gone, and the log has warn "Interrupted conversation write resolved" `{… "kept":"new"}`.
  5. `formatVersion: 2` written into the current conversation (same). Notice "1 conversation was saved by a newer version of Copilot Agents. Changes to it will not be saved until you update." After a completed reply in it, the file's checksum is unchanged. `dev:errors` was empty after every step.
- [x] 7.3 (human) Sync, two devices, "Installed community plugins" on in Sync settings on both, this build on both:
  1. Chat on device A and on device B, then let Sync run on both.
  2. On device B: the `conversations/` folder holds only B's files, B's chat shows B's conversations, and an option changed on A (for example "Log level") has reached B.
  3. Record the Obsidian versions and the result here.

  **Record 7.3 (2026-12-02):** accepted by Christoph without a second device, on the probe evidence (design.md, Probes, 1. Sync; Obsidian 1.15.1). Sync's file filter copies only `manifest.json`, `main.js`, `styles.css` and `data.json` of a plugin folder, and only with "Installed community plugins" on. So `conversations/` and `data.json.bak-v4` never sync, and options in `data.json` sync as before. The two-device check was not run. The known-gaps row "Conversations stay on the device where they were held" stays open.

## Workflow follow-up

- Run `openspec-verify-change`, and again after every fix. Archive only when it reports no critical issues and every warning is fixed or accepted by the human (recorded here).
- Before archiving, check the capability table in `docs/product-spec.md` and `docs/known-gaps.md`.

**Verify 1 (2026-12-02): 0 critical, 4 warnings, 3 suggestions. Christoph's answers, all fixed:**
- W1: intended. A malformed conversation in `data.json` is left out of the move, not shown, and kept in the backup. Now specified by the scenario "A malformed conversation is left out of the move" (`plugin-settings` delta) and in design.md Decision 7; the test at `tests/settings-plugin.test.cjs` carries the scenario's name; the known-gaps backup row says such conversations are lost once F14 removes the backup.
- W2: the missing log lines are in design.md Decision 10.
- W3: design.md Decision 6 says when a missing list warns.
- W4: design.md Decision 7 covers `file-unreadable`, and that the store opens before the backup.
- S1: Decision 1's signature now matches the code.
- S2: the "chat data that is not an object" test has a conversation in the folder and asserts that it is unchanged.
- S3: chat-view tests for "The current conversation is gone" and "No conversation can be read" in `tests/conversation-baseline.test.cjs`.

