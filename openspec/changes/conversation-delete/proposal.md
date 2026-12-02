# Proposal: conversation-delete

## Why

Conversations can be created, listed, switched and renamed, but never deleted (F14). Each one keeps its Copilot sessions, with the prompt text, in the CLI's session store for good: since `conversation-resume` that is on purpose, so they can be resumed (ADR 0026), and deleting them was left to this change. `data.json.bak-v4` keeps a copy of the whole history from before conversation-store, so a deleted conversation would survive there. And every "New conversation" adds an empty conversation, also when the current one is still empty, and nothing removes them. Christoph accepted the picks of `drafts/conversation-delete.md` on 2026-12-02.

## What Changes

- **Delete a conversation.** Each row of the history gets a trash button (shown on hover and on the selected row), and the command "Delete current conversation" deletes the one on screen. Every delete asks first in a dialog that names the conversation, with a warning-style Delete button (ADR 0014). There is no undo.
- **Its Copilot sessions go with it.** A delete removes the conversation's file and list entry, and deletes every Copilot session it recorded. A session the CLI no longer has counts as deleted. When Copilot is not running, the conversation is deleted at once and its session ids wait in the conversation list (`index.json`) until the next start. A session delete that fails is logged and tried again at the next start, at most 3 times in all.
- **Deleting the conversation on screen.** Its running turn is stopped and its session closed, and the view shows the most recently used other conversation, or a new empty one when none is left. Another chat view showing it does the same.
- **Empty conversations.** "New conversation" keeps the current conversation when it has no messages, instead of adding another. Empty conversations other than the current one are removed when the plugin loads.
- **The backup.** `data.json.bak-v4` is removed at load once the move to settings version 5 has finished; it is kept while the move has not.
- **Logging** (`conversation-history`): info "Conversation deleted" (id, number of sessions); info "Copilot sessions deleted" (deleted, gone, waiting); warn "Copilot session could not be deleted" (session id, attempt, error); warn "Gave up deleting a Copilot session" after the third attempt; info "Removed the backup of the plugin data"; debug "Empty conversations removed" (count). No titles or message text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conversation-history`: "The user starts a new conversation" (an empty current conversation is kept); "A conversation records the Copilot sessions it started" (the sessions are deleted with the conversation); new requirements "The user deletes a conversation", "A deleted conversation's Copilot sessions are deleted", "Deleting the conversation on screen shows another", "Empty conversations are removed at load", "The backup of the old plugin data is removed after the move".
- `chat-session`: no requirement changes; closing the session before a delete follows "Switching to an earlier conversation ends the running turn".

Settings: none (`plugin-settings` unchanged; the retention limit is the follow-up `conversation-retention`). Log output: the `conversation-history` lines above; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **F14** (conversation-history): fixed for delete; retention stays open for `conversation-retention`.
- **F18** chat-session ("every chat thread stays in the CLI's session store"): fixed for chat; a deleted conversation's sessions are deleted. Sessions of kept conversations stay on purpose (ADR 0026).
- **F18** conversation-history ("neither resumed nor deleted"): fixed.
- **`data.json.bak-v4` kept forever**: fixed.
- **Empty conversations pile up**: fixed.
- Unchanged: an unreadable conversation file can only be removed by hand (left out, pick 7); F18 editor-actions; load reads every conversation file.

## Out of scope

- A retention limit (`conversation-retention`, next).
- Deleting unreadable conversation files from the plugin.
- Editor-action sessions (F18 editor-actions row).
- CLI sessions the plugin did not record (the terminal's, older plugin versions').
- Bulk delete, undo, a trash folder.
- Loading conversations on demand.

## Impact

- **Code:** `src/core/conversation-history/store.ts` (`delete`, empty conversations at load, pending session ids), `format.ts` (index field `sessionsToDelete`), new `session-cleanup.ts`; `src/core/conversation-history/open.ts` and the `SettingsStorage` port (`removeBackup`); `src/core/ports/copilot-runtime.ts`, `src/core/runtime/manager.ts`, `src/adapters/sdk/copilot-runtime.ts` (`deleteSession`); `src/adapters/obsidian/settings-storage.ts`; `src/ui/chat/history-modal.ts` (trash button); `src/chatView.ts` (delete flow, new conversation); `src/main.ts` (command, cleanup wiring); `styles.css`.
- **Tests:** `tests/conversation-store.test.cjs`, new `tests/session-cleanup.test.cjs`, `tests/runtime-manager.test.cjs`, `tests/sdk-copilot-runtime.test.cjs`, `tests/conversation-list-ui.test.cjs`, `tests/chat-turns.test.cjs`, `tests/conversation-move.test.cjs`, `tests/obsidian-settings-storage.test.cjs`; `tests-integration/session-resume.test.cjs` gains the delete cases.
- **Docs:** ADR 0027 (a deleted conversation's sessions are deleted, now or at the next start); `docs/architecture.md`.
- **Dependencies:** none.
