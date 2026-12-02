# 0025. Conversations are stored outside the plugin data file

- Status: Accepted (Christoph, 2026-12-02)
- Date: 2026-12-02
- Capabilities: conversation-history, plugin-settings; later chat-session (resume, F18), chat-controls (edit, rewind) and conversation tabs, which build on the store

## Context

Since the first version, conversations have lived in the plugin data file (`data.json`), under `chatSettings.threads`, next to the settings. ADR 0012 made each save compare and re-serialise the whole chat section. ADR 0013 made each save read, parse and write the whole file. With history that never shrinks (F14) and replies that keep their timeline (ADR 0019), every save, including a settings save, costs as much as all history. The dev vault measured 68 ms of main-thread time and 10.9 MB written per save at 10 MB of history (conversation-store design.md, probe 3).

Obsidian Sync merges a conflicting settings JSON by top-level key, with the remote keys on top. So all history, being one key, comes from one device. Sync's filter syncs only `manifest.json`, `main.js`, `styles.css` and `data.json` in a plugin folder (probe 1, Obsidian 1.15.1). An unreadable `data.json` makes all settings read-only (ADR 0013). F14 (list, switch, delete), conversation tabs and session resume (F18) all need a conversation store, so where conversations live has to be decided once.

## Decision

- **One file per conversation, plus an index, in the plugin folder.** Conversations live in `<plugin folder>/conversations/`, from `manifest.dir`, never a hard-coded `.obsidian`. There is one `<id>.json` per conversation and an `index.json` with the current conversation's id and one summary line per conversation. Settings stay in `data.json`. The folder belongs to this device: Sync does not copy it, and the plugin does not try to sync it.
- **A core port and a core store.** Core reaches the folder only through the `ConversationStorage` port (read and write text by conversation id and for the index; remove only for the move's own cleanup). `ConversationStore` in `src/core/conversation-history/` holds the one in-memory copy that every reader shares, as ADR 0012 does for settings. The adapter is `src/adapters/obsidian/conversation-storage.ts`, on `app.vault.adapter`.
- **A save writes what changed.** A writer names the conversation it changed. The store writes that file and the index through one serialised queue. Each file is replaced through a temporary file, because the desktop adapter's `write` truncates in place (probe 2).
- **Each file has its own format version.** ADR 0013's rule applies per file. A conversation or index with a newer format version is read where possible and never written in that session. A file that cannot be read is skipped and kept, and never makes the settings read-only.
- **The move is the one migration step that writes on load.** Settings version 5 removes `threads` and `currentThreadId` from `chatSettings`. That step is applied, and `data.json` written, only after every conversation has been saved apart from it, read back and compared, with a one-time copy of `data.json` beside it. Until then the settings store writes version 4 and keeps the conversations in `data.json`.

## Alternatives considered

- **Keep conversations in `data.json` and write them less often.** This keeps the size, the Sync merge and the shared failure. It only moves the cost.
- **One file for all conversations, apart from `data.json`.** Settings would be safe, but each save would still write all history. F14's delete and conversation tabs would rewrite everything too.
- **A folder in `<configDir>/copilot-agents/`.** Sync does not copy it either (probe 1), and it would survive uninstalling the plugin. But a plugin's data is expected in its own folder, and uninstalling removes `data.json` today too. A second location adds nothing.
- **A folder in the vault (visible notes or JSON).** It would sync with "Other file types". But chat content would show up in the file explorer and search, and be indexed by other plugins. Sync's per-file merge would produce conflict copies. Saving a conversation as a note is a separate idea (4).
- **IndexedDB (`idb-keyval`, `localforage`, Dexie).** It is per device and per app profile, invisible to the user, never synced, and lost when the cache is cleared.
- **`lowdb` or a similar JSON database.** It rewrites its whole file on every save.

## Consequences

- A save costs as much as one conversation and the index, not all history. Settings saves no longer touch conversations.
- With Sync, each device keeps its own conversations. History no longer follows the plugin settings to other devices. Before, a Sync conflict kept only one device's history anyway, so no device loses conversations it had. Syncing conversations would need its own design.
- Loading reads every conversation file. That is slower than one `data.json` (156 ms against 38 ms at 10 MB). F14 can load the index first and conversations on demand.
- Unknown keys are kept per file as before. A downgrade to a version before 5 reads `data.json` without conversations and shows none, and the conversations stay on disk. The one-time copy `data.json.bak-v4` holds the history as it was at the move. The F14 change deletes it when it ships delete, so a deleted conversation does not survive in the backup.
- ADR 0012's note on serialising the conversations no longer applies.
- `onExternalSettingsChange` is still not handled, now for settings only.
