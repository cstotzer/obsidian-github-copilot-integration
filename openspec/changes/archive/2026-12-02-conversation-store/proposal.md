# Proposal: conversation-store

## Why

Conversations are stored in the plugin data file (`data.json`) under one key, `chatSettings.threads`, next to the settings. That made sense while history was small. It now costs on every save and puts the settings at risk:

- **Every save pays for all history.** A chat save turns the whole chat section into text to find what changed (ADR 0012), reads and parses the whole `data.json` again, and writes it whole (`SettingsStore.save`, ADR 0013). History grows without bound (F14), and since chat-transcript one saved reply can reach about 1.4 MB (`openspec/changes/archive/2026-12-01-chat-transcript/design.md`, section 7). So every save gets more expensive as history grows, even one that changes a single setting. Measured in the dev vault (design.md, probe 3): 68 ms of main-thread time and 10.9 MB written per save at 10 MB of history.
- **Sync keeps one device's history.** On a conflict, Obsidian Sync merges a settings JSON file by top-level key: the remote file's keys replace the local ones (probe 1). All history is one key, so when two devices have both chatted, only one device's conversations survive. The Sync Standard plan syncs files of up to 5 MB only. Past that, the plugin's settings stop syncing too.
- **History puts settings at risk.** An unreadable `data.json` makes all settings read-only (ADR 0013). The large, often-written history shares a file with the small settings that rarely change.
- **Chat content ends up in a settings file.** Prompts, note context and tool output end up in a file people treat as settings: it syncs with plugin settings, gets committed with `.obsidian`, and is shared in bug reports.
- **Already planned.** ADR 0012 names this move: "Moving the conversations into their own storage (conversation-history) removes the cost". Other Obsidian AI plugins (Copilot for Obsidian, Gemini Helper, Claudian, Smart Connections) keep chat history out of `data.json`.
- **Why now.** It goes before F14 (list, switch, rename, delete) and conversation tabs, so those build on the new store, and the migration stays small while history is young.

## What Changes

- **Conversations get their own storage.** Each conversation is saved on its own, with a small list of all conversations, in a folder the plugin owns on this device (the plugin folder). Settings stay in `data.json`. A save writes only the conversation that changed and the list, never the settings.
- **What the user sees stays the same.** Conversations survive restarts and reopen as today. Chat views and prompt recall read the same in-memory conversations as today.
- **An interrupted save loses at most that save.** A crash during a write leaves the conversation as last saved, or as newly saved, never empty.
- **A broken conversation stays on its own.** A conversation that cannot be read is skipped and kept on disk, and the plugin says so once. The other conversations and the settings are unaffected. A conversation saved by a newer plugin version is shown but not overwritten. When the list is missing or broken, it is rebuilt from the conversations.
- **A missing current conversation no longer leaves the chat empty (fixes a known gap).** If the saved current conversation cannot be found, the most recently updated one becomes current. If there is none, the chat starts a new conversation as on first open.
- **A failed save is reported once.** The first conversation save that fails in a run shows one notice. Later failures in the same run are only logged.
- **Session ids are recorded.** When a Copilot session starts for a conversation, its id is saved with the conversation, so a later change can resume or delete it (F18). Nothing resumes or deletes sessions yet.
- **Migration (settings version 5).** On the first load after the update, the plugin copies `data.json` once as a backup, moves each conversation into the new storage, reads them all back and compares them. Only then does it remove the conversations from `data.json`. If any step fails, `data.json` stays as it was, the chat uses the conversations from it for this run, and the next load tries again.
- **With Sync, conversations stay on each device.** Since the plugin folder's extra files are not synced (probe 1), each device keeps its own conversations. Today the history in `data.json` follows Sync, and with it the conflicts above. **BREAKING** for Sync users who saw one device's history on the other: after the update, each device shows the conversations it had when it migrated.
- **An unreadable or newer `data.json` no longer hides the conversations.** Its conversations are no longer inside it, so they load and are saved as usual.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conversation-history`:
  - Modified: "A conversation is saved when a reply ends" (saved apart from the plugin options, with its sessions).
  - New:
    - "Saving a conversation leaves the others and the plugin options untouched"
    - "Conversations stay on this device"
    - "An interrupted save does not lose a conversation"
    - "A conversation that cannot be read is skipped and kept"
    - "A conversation saved by a newer version is not overwritten"
    - "A malformed saved message is dropped on its own"
    - "The list of conversations is rebuilt when it is lost"
    - "A missing current conversation is replaced"
    - "A conversation records its Copilot sessions"
- `plugin-settings`:
  - New: "Migration step 4 → 5 moves the conversations out of the plugin data" and "A failed move keeps the conversations in the plugin data".
  - Modified:
    - "Saving plugin options keeps saved conversations"
    - "Saved data carries a settings version" (writes 5)
    - "Older saved data is migrated when it loads" (step 4 → 5 is the one step that writes on load)
    - "Data from a newer plugin version is not overwritten"
    - "Saved data that cannot be read is not overwritten" (conversations still load)
    - "An invalid saved chat option falls back on its own" (the current conversation is no longer a chat option)
    - "Migration step 3 → 4 keeps the vault tools setting as the note-changes setting" (the next save writes 5)
  - Removed: "A malformed saved conversation or message is dropped on its own" (moves to `conversation-history`).

**Settings (`plugin-settings`):** no new option. The stored shape changes: `chatSettings` keeps only `autoIncludeContext`, and `threads` and `currentThreadId` leave `data.json`. This needs migration step 4 → 5 and `SETTINGS_VERSION` 5 (ADR 0013).

**Log output (`diagnostics-logging`):** new log points with the source `conversation-history` at debug, info, warn and error (design.md, Log points). They never contain message text, prompts or tool output. The `diagnostics-logging` spec is unchanged.

**Known gaps (`docs/known-gaps.md`):**
- Fixed: "When the saved current conversation does not match any saved conversation".
- Partly fixed: F14 (the save cost; list, switch, rename and delete stay open).
- Unchanged, with a note that session ids are now recorded: both F18 rows.
- Note updated: the saved-reply limits row.
- Added:
  - `onExternalSettingsChange` is not handled
  - conversations no longer follow Sync
  - loading reads every conversation
  - the backup keeps the old history (removed by F14)
  - Obsidian swallows `data.json` write errors

## Out of scope

- List, switch, rename, delete, a retention limit and a toolbar: the F14 change in `conversation-history`, next.
- Conversations as tabs (feature idea 1): after F14.
- Resuming or deleting CLI sessions (F18): `conversation-history` with `chat-session`, once the product question on session retention is decided.
- Loading conversations lazily (only the list at start): with F14.
- Saving queued messages; raising the saved-reply limits: later, if asked for.
- A setting for the storage folder, syncing conversations, encryption, "Save conversation as note" (idea 4): later.
- Reloading settings when `data.json` changes on disk (`onExternalSettingsChange`): a known-gaps row, a later change.
- Showing another chat view's new messages live (F2 rest): unchanged.

## Impact

- **ADR:** new [ADR 0025](../../../docs/adr/0025-conversations-are-stored-outside-the-plugin-data-file.md) (Proposed), "Conversations are stored outside the plugin data file", covering `conversation-history` and `plugin-settings`. ADR 0012 gets a note that its serialising cost is gone for conversations.
- **Code:**
  - New `src/core/ports/conversation-storage.ts`, `src/core/conversation-history/` (store, file formats, the move, opening both stores) and `src/adapters/obsidian/conversation-storage.ts`.
  - Changed:
    - `src/core/settings/` (version 5, step 4 → 5, holding at version 4 until the move is verified, the commit write)
    - `src/core/chat/settings.ts` and `types.ts` (the chat section keeps `autoIncludeContext`; conversation reading moves)
    - `src/core/ports/settings-storage.ts` and its adapter (a one-time backup)
    - `src/core/ports/copilot-session.ts` and `src/adapters/sdk/session.ts` (the session id)
    - `src/core/chat-session/session-manager.ts` (reports a new session's id)
    - `src/chatView.ts` (reads the conversations from the new store; saves name the conversation)
    - `src/main.ts` (opens both stores; notices)
- **Tests:**
  - New: baseline tests for the touched requirements before the move, store tests on an in-memory storage, one adapter test on a temp folder, and migration tests (one per path).
  - Unchanged: the existing prompt-recall tests stay green without changes.
- **Docs:** `docs/architecture.md`, `docs/known-gaps.md`, `AGENTS.md` (pitfall: where conversations live), `docs/adr/README.md`.
- **Dependencies:** none (design.md, Libraries).
