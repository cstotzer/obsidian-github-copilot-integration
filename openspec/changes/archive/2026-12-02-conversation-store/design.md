# Design: conversation-store

The decision itself is [ADR 0025](../../../docs/adr/0025-conversations-are-stored-outside-the-plugin-data-file.md). This document covers the probes, the formats, the write path, the move, and how readers and the session manager are wired.

## Context

Today (see proposal.md, Why):
- `SettingsStore` (`src/core/settings/store.ts`) holds one live value per section. The `chat` section (`chatSection`, `src/core/chat/settings.ts`) owns the top-level key `chatSettings`: `threads`, `currentThreadId`, `autoIncludeContext`, and unknown keys kept through `...stored`.
- `save('chat')` does four things:
  - It serialises every field of the section to find `changed`: `snapshot()` runs `JSON.stringify` per field, so all history.
  - It re-reads and parses `data.json` (`ObsidianSettingsStorage.load`).
  - It migrates.
  - It writes through `Plugin.saveData()`. That calls `vault.writeJson`, which pretty-prints with 2 spaces and **swallows write errors** (`catch{}`, probe 2).
- Readers of `chat.threads`:
  - `src/chatView.ts`: `this.settings` is the shared `ChatData`, used for `getCurrentThread`, `createNewThread`, `renderMessages` and `PromptHistory.fromThreads`.
  - `src/main.ts`: `conversationExists` for vault-tools' undo notes.
  - `src/core/settings/migrations.ts`: step 2 → 3.
- `chat-turns` tests set `chat.settings = { threads, currentThreadId, autoIncludeContext }` on the view directly. Prompt recall's tests use that shape.
- `ChatSessionManager.getOrCreateSession` creates one session per thread. `CopilotSession` (port) has no id. The SDK session has `sessionId` (`node_modules/@microsoft/copilot-sdk/dist/session.d.ts`), and `SdkSessionLike` does not pick it.

## Probes

Obsidian 1.15.1 (installer 1.12.4), macOS (Darwin 27.2), dev vault `data-engineering-wiki-main` with Obsidian Sync connected. Run on 2026-12-02 through `obsidian eval`.

### 1. Sync

**What was done:** read the Sync plugin's filter `app.internalPlugins.plugins.sync.instance.filter._allowSyncFile` and its merge code in `_sync`. The probe used no second device. The code settles the question, so the two-device check is a confirming manual check, marked (human) in tasks.md.

**Result:**
- Inside the config folder, a file is a sync candidate only when it matches one of these categories:
  - `app.json`, `types.json`, `appearance.json`, `hotkeys.json`, `core-plugins*.json`, `community-plugins.json`
  - themes and snippets
  - a top-level `*.json` (core plugin data)
  - `plugins/<id>/<name>` with `<name>` one of `manifest.json`, `main.js`, `styles.css`, `data.json` (`isPluginFile`), and only with "Installed community plugins" on
- Paths with a segment starting with `.` or named `node_modules` never sync. Everything else in the config folder never syncs.
- So `<plugin folder>/conversations/<id>.json` (4 segments) and `<configDir>/copilot-agents/<id>.json` (2 segments, not a top-level file) are **never synced**. Nor is `data.json.bak-v4` (not a plugin file).
- **Merge:** when a config `*.json` conflicts, Sync parses the local file `M` and the server file `I` and runs `for (L in I) M[L] = I[L]`. The **remote keys replace the local ones** at the top level. The brief said the opposite. Either way, `chatSettings` comes whole from one device.
- In this vault, `allowSpecialFiles` is empty ("Installed community plugins" off), so no plugin file is synced here at all.

**Consequence:** the default folder is `<plugin folder>/conversations/` (Decision 2). Conversations are per device.

### 2. Atomic writes

**What was done:** read the desktop adapter's methods (`app.vault.adapter.write/process/rename.toString()`).

**Result:**
- **`write` is not atomic.** It runs `fsPromises.writeFile(full, data, "utf8")` inside the adapter's queue. `writeFile` opens with truncation, so a crash mid-write leaves a short file.
- `process` reads with `readFile`, which throws when the file is missing, then writes the same way. It is not atomic either, and is serialised only by the adapter queue.
- **`rename` throws "Destination file already exists!"** when the target exists, except for a case-only rename on a case-insensitive disk. It cannot replace a file.
- `Plugin.saveData` → `vault.writeJson` → `adapter.write`, with `catch{}`. A failed `data.json` write is silent today.
- `uninstallPlugin` removes the plugin folder recursively. `installPlugin` (update) only writes the plugin's files, so `conversations/` survives updates and is removed on uninstall, like `data.json`.

The probe did not kill Obsidian mid-write: the code is unambiguous (`writeFile` with truncation).

**Consequence:** each file is replaced through a temporary file (Decision 4). `process()` is not used.

### 3. Cost

**What was done:** `probe3.js` (scratchpad, not committed) ran inside Obsidian on probe files in `<plugin folder>/_probe-conversation-store/`, deleted afterwards. The dev vault's `data.json` was not touched.
- History was seeded by cloning the vault's 88 real conversations to 2 MB and 10 MB of pretty-printed JSON.
- **Old path:** exactly the work of `SettingsStore.save('chat')`: per-field `JSON.stringify` snapshot, `adapter.read` + `JSON.parse`, `JSON.stringify(…, 2)` and `adapter.write`.
- **New path:** one conversation and the index serialised and replaced through temp-file, remove and rename.
- Median of 5 runs. "Main thread" is the synchronous serialise and parse time, "wall" includes the I/O.

| History | Conversations | Old save: main thread / wall / bytes written | New save: main thread / wall / bytes written (conversation + index) |
|---|---|---|---|
| 2 MB | 223 | 15.3 ms / 24.6 ms / 2,182,649 B | 0.1 ms / 1.3 ms / 35,259 B (1,861 + 33,398) |
| 10 MB | 1,100 | 68.0 ms / 110.8 ms / 10,925,986 B | 0.3 ms / 1.8 ms / 175,586 B (10,776 + 164,810) |

| History | Load: old (`data.json` read + parse) | Load: new (list + read all files + parse) |
|---|---|---|
| 2 MB | 8 ms | 37 ms (224 files; parse 4 ms) |
| 10 MB | 38 ms | 156 ms (1,101 files; parse 19 ms) |

- **Saves:** the new save does not grow with history, apart from the index (about 150 B per conversation). A save in a conversation that holds a 1.4 MB reply still writes that conversation, which is inherent.
- **Load:** it is 4 to 5 times slower, because it reads one file per conversation. It runs once per plugin load, off the save path. Lazy loading belongs to F14 (Risks).
- A second measurement after implementation (tasks.md 7.1, step 5) repeats the save probe against the real store. **Measured 2026-12-02** (dev vault, 90 real conversations, about 0.7 MB of history; median of 5, `save(id)` and `whenIdle()`): a 871 B conversation took 1.3 ms wall time; the largest, 129,461 B, took 3.4 ms wall time and 0.3 ms synchronous; the list was 14,721 B. The move of 89 conversations (722,675 B) took 112 ms, and a later load 38 ms.

## Goals / Non-Goals

**Goals:** saves that write only what changed; settings and conversations that fail independently; a move that cannot lose history; readers unchanged; session ids recorded.

**Non-Goals:** lazy loading, an index-only list UI, syncing conversations, compressing or encrypting files, change events for conversations (no reader needs them yet), live updates between chat views (F2 rest).

## Decisions

### 1. A `ConversationStore` in core; the chat section keeps only real settings (confirms the brief's pick)

New folder `src/core/conversation-history/`, covered by the existing `src/core/` lint block:
- `store.ts`: `ConversationStore`, the one in-memory copy.
- `format.ts`: file formats, validation and serialisation. `isChatThread`, `isChatMessage`, `readMessage` and `stopRunning` move here from `src/core/chat/settings.ts`.
- `move.ts`: the 4 → 5 move.
- `open.ts`: `openStores()`, which opens settings and conversations in the right order.

The live value is `ConversationData = { threads: ChatThread[]; currentThreadId: string | null }`. `ChatThread` and `ChatMessage` are unchanged except for the optional `sessionIds?: string[]`. The `chat` settings section becomes `ChatOptions = { autoIncludeContext }` plus unknown keys, and `ChatData = ConversationData & ChatOptions` stays as the chat view's type.

API (core, no Obsidian import):
- `ConversationStore.open(storage, log, { legacy, preferCurrent })` → `{ store, report, details }`. Both options are optional: `legacy` holds the move's conversations from `data.json`, `preferCurrent` the current id to use if it names a loaded conversation. `report` lists the skipped and newer conversations, for `main.ts`'s notices. `details.skippedIds` names the skipped files, for the move (Decision 7).
- `data: ConversationData`: the live value. Writers change it in place, as today.
- `save(id)`: writes conversation `id` and the index. `saveIndex()` writes only the index, for a change of the current id without a conversation change.
- `recordSession(id, sessionId)`: Decision 8.
- `whenIdle()`: resolves when the queue is empty (tests, unload).

**Challenge considered:** let the `chat` settings section keep `threads` and fill them from the store, so no type changes. Rejected. `snapshot()` would still serialise all history on every `save('chat')`, and the store's change events would fire for conversation edits. Settings and conversations would be one value again in memory, which is the coupling this change removes.

**Readers keep their shape.** The chat view's `settings` field keeps the type `ChatData`. `main.ts` builds one shared `chatData` object for all views. Its `threads` and `currentThreadId` are accessors onto `conversations.data`, and `autoIncludeContext` is an accessor onto `settingsStore.get('chat')`. `loadSettings()` takes that object, and nothing else in the view reads differently. Prompt recall's `PromptHistory.fromThreads(this.settings.threads)` is unchanged. The `chat-turns` tests that set a plain `settings` object keep working without edits.
- The one change in the view: `saveSettings()` becomes `saveConversation(threadId)` at each call site. Each call site already knows its thread:
  - the turn end: the turn's thread
  - a model change and the context attach: the current thread
  - a new conversation: the new thread; it also writes the index with the new current id
  - `onClose`: the view's current thread and, while a turn runs, the turn's thread
- `main.ts`'s `conversationExists` reads `conversations.data.threads`.

### 2. Folder: `<plugin folder>/conversations/`

The path is `${manifest.dir}/conversations`, and the adapter gets `manifest.dir`.
- The folder is created on the first write (`mkdir` when `exists` is false), never at load.
- With no `manifest.dir` (never on desktop), the store runs in memory only and logs one error.
- Probe 1: Sync never copies it, and `<configDir>/copilot-agents/` would not sync either. The plugin folder wins because it holds the plugin's other data, and uninstall removes it like `data.json` (ADR 0025, Alternatives).
- Platform differences:
  - Paths are vault-relative with `/` on every OS (the adapter normalises).
  - macOS and Windows disks are case-insensitive. Ids are digits, so there are no case clashes.
  - On Windows, an antivirus or the indexer can briefly lock a just-written file, so `remove` or `rename` can fail with `EPERM`/`EBUSY`. The adapter retries `remove` and `rename` once after 50 ms. A failure after that is a failed write (Decision 4).

### 3. File formats

`<id>.json`, one conversation, pretty-printed with 2 spaces, like `data.json`:

```json
{
  "formatVersion": 1,
  "id": "1764670000000",
  "model": "auto",
  "created": 1764670000000,
  "updated": 1764670300000,
  "contextFile": "Note",
  "sessionIds": ["4f0c…", "9a21…"],
  "messages": [ { "id": "…", "role": "user", "content": "…", "timestamp": 0 },
                { "id": "…", "role": "assistant", "content": "…", "timestamp": 0, "items": [], "turn": { "status": "completed" } } ]
}
```

- `messages` are chat-transcript's saved items, unchanged (`SavedItem`, limits in `src/core/chat/transcript/saved.ts`). Unknown keys are kept at every level, as `readMessage` does today.
- `contextFile` and `sessionIds` are optional. `sessionIds` is a list of strings; invalid entries are dropped on read.
- The file name is the id. An id that is not `^[A-Za-z0-9_-]{1,100}$` cannot be a file name: such a conversation is left out of the move (warn), stays in `data.json.bak-v4`, and is not shown after the move. Every id the plugin creates is `Date.now().toString()`.
- An `id` inside the file that differs from the file name makes the file unreadable (Decision 6).

`index.json`, same folder:

```json
{
  "formatVersion": 1,
  "currentId": "1764670000000",
  "conversations": [
    { "id": "1764670000000", "model": "auto", "created": 1764670000000, "updated": 1764670300000, "messageCount": 4 }
  ]
}
```

- The index is derived data. The conversation files are the truth for which conversations exist, and the index is the truth only for `currentId`. It exists so F14 can list conversations without reading them all.
- `CONVERSATION_FORMAT = 1` and `INDEX_FORMAT = 1` live in `format.ts`. They are independent of `SETTINGS_VERSION`.

### 4. Write path

Port `src/core/ports/conversation-storage.ts`:

```ts
export interface ConversationStorage {
  /** The text of index.json, or null when there is none. Rejects when it cannot be read. */
  readIndex(): Promise<string | null>;
  /** Ids that have a conversation file (index.json and temporary files excluded). [] when the folder is missing. */
  listConversations(): Promise<string[]>;
  /** The text of one conversation, or null when it has no file. Rejects when it cannot be read. */
  readConversation(id: string): Promise<string | null>;
  /** Replaces one conversation's file (creates the folder). The old file stays whole until the new one is complete. */
  writeConversation(id: string, text: string): Promise<void>;
  writeIndex(text: string): Promise<void>;
  /** Only for the move's own cleanup (Decision 7); never offered to the user. */
  removeConversation(id: string): Promise<void>;
}
```

- Core owns the formats: it serialises and parses, and the port moves text. Parsing stays in core, so validation and the newer-version rule are tested without Obsidian.
- **Store queue.** One serialised queue for all of the store's writes, like `SettingsStore.enqueue`. `save(id)` serialises the conversation at request time, so the text is what the user saw when the save was asked for, as ADR 0012 sends events at request time. It then queues the write.
  - A queued write of the same file that has not started is replaced by the newer text (coalescing), so a burst of saves writes once.
  - The index is serialised when its write starts, so it reflects every conversation saved before it.
  - A failed write rejects only its caller. The chat view logs it, as `saveSettings()` does today, and later writes still run.
- **Adapter replace** (`src/adapters/obsidian/conversation-storage.ts`, on `app.vault.adapter`), for target `T` and temporary `T.tmp`:
  1. `write(T.tmp, text)`
  2. `remove(T)` if `exists(T)`
  3. `rename(T.tmp, T)`
- **Crash at any point:**
  - During step 1, `T` is whole and `T.tmp` is partial.
  - Between steps 1 and 2, both are whole.
  - Between steps 2 and 3, only `T.tmp` is there, whole.
- **Recovery on read.** `listConversations`, `readConversation` and `readIndex` settle leftovers first:
  - When `T` is missing and `T.tmp` exists, the replace is finished: `T.tmp` is renamed to `T`.
  - When both exist, `T` is kept and `T.tmp` is removed: the save that was cut off is lost, as if Obsidian had stopped a moment earlier.
  - Each recovery logs a warn line.
- So a crash loses at most the save that was running, never the conversation (spec "An interrupted save does not lose a conversation").
- **Index uses the same replace, not `process()`.** `process()` is not atomic (probe 2) and throws on a missing file. The store is the index's only writer and holds the whole index in memory, so a read-modify-write adds nothing.

### 5. Newer format versions

A conversation file whose `formatVersion` is a whole number above `CONVERSATION_FORMAT`:
- It is read with the current rules. If that validates, it is shown; otherwise it is skipped (Decision 6).
- Its id goes into the store's read-only set. `save(id)` for it updates memory and the index line but never writes its file.
- The load report counts it, and `main.ts` shows one notice per load: "N conversations were saved by a newer version of Copilot Agents. Changes to them will not be saved until you update."

An index with a newer `formatVersion`:
- Its `currentId` is used if it is a string.
- The index is not written for the rest of the session. The conversations are still written, and the next load rebuilds the list from them.

A missing or non-integer `formatVersion` counts as 1. No version 0 exists.

### 6. Bad files and the current conversation on load (G1)

`ConversationStore.open`:
1. `listConversations()`, then read and parse every file in parallel. The adapter's queue serialises the actual I/O.
2. A file that rejects, is not JSON, is not an object, fails `isChatThread`, or whose id differs from its name is **skipped**. It is not in memory, so nothing ever writes it. It is not removed. The skip logs one warn line with the id and a reason kind: `unreadable`, `not-json`, `invalid` or `id-mismatch`.
   - **The parser's message is never logged.** V8's `JSON.parse` errors quote the text around the error, which is conversation content. The reason is the kind plus, for `not-json`, the file size.
   - The load report counts the skipped files, and `main.ts` shows one notice: "Copilot Agents could not read N saved conversations. They were left as they are; see the log."
   - The settings store is not involved, so its issue state never changes.
3. Messages are filtered with `isChatMessage` and read with `readMessage`, as `chatSection.read` does today. Interrupted replies are shown as interrupted, and malformed messages are dropped.
4. `readIndex()`:
   - A missing file, a rejection, non-JSON or an invalid shape means the index is **rebuilt** from the loaded conversations. This logs a warn line with the reason, and a debug line with the counts and the chosen current id. A missing list logs the warn line only when the folder already had conversation files or a list: an empty new folder (first save, or the first move) has no list yet, and a warning there would mislead. The new index is written at once: it is derived data, so this write is safe, unlike ADR 0013's no-write-on-load for settings.
   - Index entries without a loaded conversation are dropped. Loaded conversations without an entry are added. Both are listed in the debug line.
5. **Current (G1).** The current id is `index.currentId` if it names a loaded conversation.
   - Otherwise it is the loaded conversation with the highest `updated`, then the highest `created`, then the last in list order. This logs a warn line ("Current conversation not found; using the most recently updated") with the missing id and the new one, and writes the index.
   - With no loaded conversation the current id is `null`, and the chat view's existing first-chat path creates one (`threads.length === 0`).
6. Info line "Conversations loaded" with the count, the skipped and newer counts, and the duration.

### 7. The move (settings 4 → 5) and rollback

`SETTINGS_VERSION` becomes 5. `MIGRATIONS[4]` (4 → 5) is a pure step: it removes `threads` and `currentThreadId` from `chatSettings` and sets the version to 5. The ordering lives in `openStores()` (core), which `main.ts` calls from `loadSettings()`:

1. **Read once.** `raw = settingsStorage.load()`.
   - If it rejects, the file is unreadable: the settings store opens read-only as today, and conversations come from the folder only.
   - If `readVersion(raw) > 4`, nothing is moved.
2. **Legacy conversations.** If `raw` is version 4 or lower, its threads are migrated in memory to the version 4 shape and read through `format.ts` (validated, interrupted replies ended). This uses `migrate(raw, from, 4)`, a new optional `to` argument. If `data.json` holds no conversation at all, there is nothing to move: the store opens at version 5, and the next save drops the empty keys. Otherwise the move runs, also when no stored conversation is valid, so that the backup keeps them.
   - **Left out of the move** (decided, Christoph, 2026-12-02): a stored conversation that fails validation (`isChatThread`), or whose id cannot be a file name (Decision 3), is not moved and not shown. It survives only in `data.json.bak-v4`. A conversation that fails validation has never been shown: the load before this change dropped it too. Each one logs the warn line "Conversation left out of the move" with the reason `invalid` or `id-not-a-file-name`, and counts as handled for the commit (step 6), so it never holds the commit.
3. **Backup.** `settingsStorage.backup('data.json.bak-v4')` copies the exact text of `data.json` beside it. This is a new port method; the adapter reads and writes through `vault.adapter`.
   - If a backup already exists, it is kept: the first one is the true pre-move state, and a retry does not overwrite it.
   - If the backup fails, the move fails.
4. **Write.** The conversation store opens on the folder with the legacy conversations (Decision 6) **before the backup** (step 3), so a failed backup still shows the folder's and `data.json`'s conversations together. Opening writes no conversation and no list. For each legacy conversation `L`:
   - If the folder has a file of the same id that cannot be read (skipped, Decision 6), `L` is left out of the move (reason `file-unreadable`): the broken file is never overwritten, and `L` stays in `data.json.bak-v4`. It counts as handled for the commit.
   - If a loaded conversation `F` has the same id and `F.updated >= L.updated`, `F` is kept (`kept`). This happens when an earlier run moved it and it was saved again, or when Sync brought back an older `data.json`.
   - Otherwise `L` is written (`writeConversation`).
   - Then the index is written. The current id is the legacy `currentThreadId` if it names a conversation, else Decision 6.
5. **Verify.** Each written conversation is read back, parsed and compared with what was written: a deep equality of the parsed values. If a comparison fails, the move fails, and the files this run wrote and could not verify are removed (`removeConversation`). Files from earlier runs are never removed.
6. **Commit.** `settingsStore.commitMove(verifiedIds)` queues one write:
   - It re-reads `data.json`. If that copy still holds a conversation that is neither verified nor kept (an id the move did not see, or a newer `updated`), nothing is written and the next load moves it.
   - Otherwise it writes `migrate(fresh)`, which now includes 4 → 5, at version 5. This is the one write on load (spec "Older saved data is migrated when it loads").
   - A commit that cannot read the file or finds a newer version follows ADR 0013: it becomes read-only and does not write.
7. **Info lines** "Conversation move started" (`{ conversations, bytes }`) and "Conversation move finished" (`{ written, kept, durationMs }`).

**Failure at any step (rollback):**
- `data.json` is not written. The settings store is opened with `writeVersion: 4`, a new option: it migrates to and writes version 4 only. `chatSettings.threads` and `currentThreadId` survive every settings save as the section's unknown keys (`chatSection.read` keeps unknown keys), so options changed in this run are saved without losing the history.
- The conversation store holds the union of the folder's conversations and the legacy ones: for the same id, the newer `updated` wins. It saves into the folder as usual. If the folder cannot be written at all, those saves fail and are logged, and history up to the update is still in `data.json`.
- The next load tries again. Step 4's rule makes the retry idempotent: whatever this run saved into the folder is newer, so it is kept.
- **Decided** (Christoph, 2026-12-02): new chat during a run whose move failed is saved into the folder, and the retry keeps the newer copy. The alternative was not saving that run's chat at all.
- **Log:** error line "Conversation move failed; using the conversations in the data file" with the step (`backup`, `write`, `verify`, `commit`) and the error as a detail. Paths are fine to log; text is not.
- **Tests:** one per path (tasks.md 3.2):
  - success
  - nothing to move
  - backup fails
  - a write fails
  - verify fails
  - commit finds an unseen conversation
  - retry after a failed run with a newer folder copy
  - unreadable `data.json`
  - newer `data.json`

**Downgrade after the move:** a plugin version before 5 sees `settingsVersion` 5 and turns read-only (ADR 0013), and shows no conversations. The files and the backup stay. Upgrading again shows them.

### 8. Session ids (G2)

- `CopilotSession` gets `readonly id: string`. `SdkSession` returns `this.sdk.sessionId`, and `SdkSessionLike` adds `'sessionId'` to its `Pick`. Fakes in `tests/helpers/fake-session.cjs` get an id.
- `ChatSessionManagerOptions` gets `onSessionCreated?: (threadId, sessionId) => void`, called right after `activeSessions.set`. The chat view passes `(threadId, sessionId) => plugin.conversations.recordSession(threadId, sessionId)`.
- `recordSession` appends the id to `thread.sessionIds` (no duplicates), logs a debug line, and calls `save(threadId)`. A session that started is recorded even if Obsidian stops before the reply ends.
- No resume and no delete. `resumeSession` stays unused. Editor actions' sessions are not recorded (F18 editor-actions row unchanged).

### 9. Libraries

| Library | Verdict | Reason |
|---|---|---|
| none (Obsidian `DataAdapter`) | **picked** | `read`, `write`, `exists`, `mkdir`, `list`, `rename`, `remove` cover the files. The temp-file replace gives what `write` lacks (probe 2). It goes through Obsidian's adapter queue and file reconciliation, as `data.json` does. |
| `DataAdapter.process()` | not used | The brief proposed it for the index. It is not atomic (same `writeFile`), it throws on a missing file, and the store is the index's only writer (Decision 4). |
| `idb-keyval`, `localforage`, Dexie | rejected | IndexedDB is per device and per app profile, never synced, invisible to the user, and lost when the cache is cleared. |
| `lowdb` | rejected | It rewrites its whole file on every save: the problem moves instead of going away. |
| `write-file-atomic` | rejected | Node only, and it bypasses the vault adapter. The temp-file replace through the adapter does the same. On POSIX, `fs.rename` would replace atomically in one step, but the adapter's `rename` refuses an existing target, so remove-then-rename with recovery on read is the adapter-level equivalent. |
| `proper-lockfile` | rejected | Its use is several processes writing one file. Here there is one writer per device (one Obsidian window per vault), and the store's queue serialises writes. |

### 10. Log points

Source `conversation-history` (ADR 0015), through `logger.forSource('conversation-history')`. The store, the move and the adapter get it from `main.ts`. Details are objects, so redaction sees keys.

| Level | Where | Text | Details |
|---|---|---|---|
| debug | store, after each conversation write | "Conversation written" | `{ id, bytes, durationMs }` |
| debug | store, after each index write | "Conversation list written" | `{ conversations, bytes, durationMs }` |
| debug | store, index rebuild | "Conversation list rebuilt" | `{ conversations, dropped: [ids], added: [ids], current }` |
| debug | store, `recordSession` | "Session recorded" | `{ conversation, session, sessions }` |
| info | `openStores`, move | "Conversation move started" | `{ conversations, bytes }` |
| info | `openStores`, move | "Conversation move finished" | `{ written, kept, durationMs }` |
| info | store, load | "Conversations loaded" | `{ conversations, skipped, newer, durationMs }` |
| warn | store, load | "Conversation skipped" | `{ id, reason: 'unreadable' \| 'not-json' \| 'invalid' \| 'id-mismatch' \| 'newer-format', bytes? }` |
| warn | store, load | "Conversation list missing or unreadable; rebuilt" | `{ reason: 'missing' \| 'unreadable' \| 'not-json' \| 'invalid' }` |
| warn | store, load | "Current conversation not found; using the most recently updated" | `{ missing, current }` |
| warn | adapter, recovery | "Interrupted conversation write resolved" | `{ file, kept: 'new' \| 'old' }` |
| warn | move | "Conversation left out of the move" | `{ id, reason: 'invalid' \| 'id-not-a-file-name' \| 'file-unreadable' }` |
| warn | move, verify cleanup | "Could not remove an unverified conversation file" | `{ id }, error` |
| error | store, load | "Could not list the saved conversations" | `error` |
| error | store, load (the list written after a rebuild) | "Could not save the conversation list" | `error` |
| error | chat view and store caller, a write that rejects | "Could not save the conversation" | `{ id }, error` |
| error | `openStores`, move | "Conversation move failed; using the conversations in the data file" | `{ step }, error` |

- **Never logged:** message text, prompts, tool output, file contents, or `JSON.parse` error messages, which quote content (Decision 6).
- Ids, counts, sizes, durations and paths are logged.
- Each line gets a test with the recording `Log` fake (source, level, text, and the absence of content).
- `plugin-settings` adds no new line; its read-only notices stay.
- `chat-session`'s "Session created" debug line is unchanged.

### 11. Notices (`main.ts`)

At load, from the store's report:
- the skipped count (Decision 6)
- the newer count (Decision 5)

At most one notice each per load, in the same style as `reportSettingsIssue`. A failed move shows no notice: the user sees their conversations as before, and the log has the error.

**A failed save** (decided, Christoph, 2026-12-02):
- The first conversation save that fails in a run shows one notice in the same style: "Copilot Agents could not save a conversation. See the log."
- Later failures in the same run only log (the error line "Could not save the conversation").
- A run is one plugin load. The chat view reports each failed save to `main.ts` (`plugin.reportConversationSaveFailure()`), which keeps the once-per-run flag, so several chat views share it.

## Risks / Trade-offs

- [Load reads every conversation, 4–5× slower than one `data.json` (156 ms at 1,100 conversations)] → It runs once per plugin load, and the files are read in parallel. F14 can load the index first and conversations on demand. Recorded as a known gap.
- [Per-device history surprises Sync users] → The proposal marks it **BREAKING**, and a known-gaps row records it. The device that migrates first keeps the history that its `data.json` held.
- [A conversation write fails in the background] → Each failure is logged at error, an improvement over `writeJson`'s `catch{}`, and the first failure in a run shows one notice (Decision 11).
- [The backup `data.json.bak-v4` keeps chat content in the plugin folder for good] → It is not synced (probe 1). The F14 change deletes it when it ships delete (decided, Christoph, 2026-12-02). Recorded as a known gap.
- [The move delays the first plugin load after the update by one write and read per conversation] → It happens once. The duration is logged, and tasks.md 7.1 measures it in the dev vault.
- [Sync brings an older `data.json` with conversations after the move] → The next load moves them again under Decision 7's rule, and newer folder copies win.
- [A hand-edited file with an unsafe id] → It is left out of the move with a warn line and stays in the backup.
- [Windows locks a just-written file] → The adapter retries once (Decision 2), and the recovery on read covers a cut-off replace.

## Migration Plan

Covered in Decision 7, and shipped in the same release. Rollback for a user means downgrading the plugin. A version before 5 opens read-only and shows no conversations; the files and `data.json.bak-v4` stay, and upgrading again restores the view. Copying `data.json.bak-v4` over `data.json` brings back the pre-move state for an older version.

## Open Questions

None. When `data.json.bak-v4` is removed was decided (Christoph, 2026-12-02): the F14 change in `conversation-history` deletes it when it ships delete, since a backup holding deleted conversations would undo the delete. Nothing in this change depends on it.
