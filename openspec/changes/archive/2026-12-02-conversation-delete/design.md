# Design: conversation-delete

## Context

The conversation store (`src/core/conversation-history/store.ts`, ADR 0025) holds the one in-memory copy of the conversations and writes one file per conversation plus `index.json` through a serialised queue. The history is an Obsidian `SuggestModal` (`src/ui/chat/history-modal.ts`). Each chat view has its own `ChatSessionManager`, which opens sessions through the `RuntimeManager` (`src/core/runtime/manager.ts`); a conversation records the ids of the sessions it started (`sessionIds`) and resumes the last one (ADR 0026). The SDK offers `client.deleteSession(id)`. `openStores()` (`open.ts`) moves version 4 conversations out of `data.json` once and keeps `data.json.bak-v4`.

## Goals / Non-Goals

**Goals:** delete a conversation from the history or by command, with its Copilot sessions; never block on Copilot's state; stop adding empty conversations and clear old ones; remove the backup once it is no longer needed.

**Non-Goals:** retention (`conversation-retention`), unreadable files, editor-action sessions, sessions the plugin did not record, undo.

## Decisions

### 1. Sessions are deleted now or at the next start — ADR 0027

See [ADR 0027](../../../docs/adr/0027-a-deleted-conversations-sessions-are-deleted-now-or-at-the-next-start.md). The conversation goes at once; its session ids go into `sessionsToDelete` in `index.json` and a core `SessionCleanup` (`src/core/conversation-history/session-cleanup.ts`) deletes them whenever Copilot is ready, with the CLI's "Session file not found" counted as deleted and at most three attempts.

### 2. `ConversationStore.delete(id)` and the queue

`delete(id)` removes the conversation from `data.threads`, adds its `sessionIds` to the pending list, and queues the file's removal (a new job kind, `remove`, on the same serialised queue, so a waiting write of that file is dropped first and never recreates it) followed by the list write. It resolves false for an unknown id. A conversation saved by a newer version can be deleted too. `currentThreadId` is set by the caller (Decision 4). `ConversationStorage.removeConversation` (until now only for the move's cleanup) becomes the delete path; its comment changes.

`index.json` gets `sessionsToDelete: [{ id, attempts }]`; `parseIndex` reads it (malformed entries dropped), `serializeIndex` writes it. The index format version stays: older versions ignore the field (and drop it when they rewrite the list, ADR 0027).

### 3. Deleting a session through the runtime

The runtime port gets `deleteSession(id): Promise<'deleted' | 'gone'>`; the SDK adapter calls `client.deleteSession` and maps the CLI's "Session file not found for <id>" (CLI 1.0.117, found by the integration test) to `'gone'`. `RuntimeManager.deleteSession` uses the same ready/shutdown/sign-out handling as `createSession` and `resumeSession` (`onReadyRuntime`). `SessionCleanup.run()` takes a snapshot of the pending list, deletes one id at a time, updates the list and saves the index once at the end; `RuntimeNotRunning` ends the run without counting an attempt. A run asked for while one runs runs again after it. main.ts calls `run()` after each delete and on every `RuntimeStateChanged` to ready.

### 4. The delete flow in the chat views

`plugin.deleteConversation(id)` asks every chat view first: a view showing it leaves it like a switch (`leaveCurrent('delete')`: queued messages back into the input, open cards denied, turn cancelled, session closed) and shows the most recently used other conversation with messages (`summaries()` order), or a new empty conversation; a view that only has a session for it closes that session. The plugin waits for those closes, then calls `conversations.delete(id)`, saves the new current id, logs, and runs the cleanup. The confirmation dialog is the settings tab's `confirmDialog` (ADR 0014), reused from `src/ui/settings/confirm-modal.ts`; title "Delete conversation", text naming the title and saying that this cannot be undone, button "Delete".

### 5. The history's delete button

`HistoryModal.renderSuggestion` adds a trash icon button (`aria-label` "Delete conversation") at the row's end, visible on hover and on the selected row. Its click stops the event (the row is not chosen), asks through the host's `delete(id)`, and on a confirmed delete refreshes the modal's list in place; the modal stays open. The command "Delete current conversation" (no default hotkey) asks for the chat view's current conversation; for a conversation without messages it shows the notice "This conversation has no messages to delete".

### 6. Empty conversations

`createNewThread()` keeps a current conversation that has no messages: it shows it again (model selector, status) and the notice, and adds nothing. `ConversationStore.open()` removes, after loading, every conversation without messages that is not the current one and not read-only, through `removeConversation`, and writes the list; it does not do this while the legacy move runs (`options.legacy`), which writes the list itself. Logged at debug with the count.

### 7. The backup

`SettingsStorage` gets `removeBackup(name): Promise<boolean>` (true when a file was removed). `openStores()` calls it with `data.json.bak-v4` when the move finished on an earlier load: `data.json` was read and is at version 5 or later. The load that commits the move keeps the backup for that session, as a safety net; an unreadable `data.json` or a held or failed move keeps it too. A failed removal logs a warn and is tried at the next load.

Placement (ADR 0011): store, format, cleanup and open logic in `src/core/conversation-history/`; the port additions in `src/core/ports/`; the SDK call in `src/adapters/sdk/`; the file removal in `src/adapters/obsidian/`; the button, dialog and view flow in `src/ui/chat/` and `src/chatView.ts`; wiring in `src/main.ts`.

## Log points

All under `conversation-history`; no titles, names or message text.

| Level | Text | Details | Where |
|---|---|---|---|
| info | Conversation deleted | `id`, `sessions` (count) | `ConversationStore.delete` |
| info | Copilot sessions deleted | `deleted`, `gone`, `waiting` | `SessionCleanup.run`, when it did anything |
| warn | Copilot session could not be deleted | `session`, `attempt`, error | `SessionCleanup.run` |
| warn | Gave up deleting a Copilot session | `session`, `attempts` | `SessionCleanup.run`, third failure |
| info | Removed the backup of the plugin data | `file` | `openStores` |
| warn | Could not remove the backup of the plugin data | `file`, error | `openStores` |
| debug | Empty conversations removed | `count` | `ConversationStore.open` |
| error | Could not delete the conversation | `id`, error | `plugin.deleteConversation` (main.ts), when the file or list write fails |

## Risks / Trade-offs

- **The backup holds conversations the move left out** (ids that cannot be file names, invalid entries, legacy copies of unreadable files) → those were never shown since the move and were logged as warnings then; removing the backup drops them. Accepted with pick 6.
- **A delete during a running turn** → the turn is stopped and the session closed before the id is listed (Decision 4), so the CLI never deletes a session in use.
- **Two chat views** → both leave the conversation; the second view's own sessions are closed before the delete.
- **An older version rewrites `index.json`** → the pending ids are lost (ADR 0027).

## Platforms

No platform differences: the file removal goes through Obsidian's adapter, the session delete through the SDK on the existing transport (TCP on Windows, stdio on macOS/Linux).
