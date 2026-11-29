# Design

## Context

See proposal.md (Why). Today:

- **Data file.** It is flat. The four plugin options (`actions`, `defaultModel`, `cliPathOverride`, `cliPath`) sit at the top level. The chat data sits under `chatSettings` (`threads`, `currentThreadId`, `defaultChatModel`, `autoIncludeContext`). There is no version.
- **`src/main.ts`.**
  - `parseSettings` validates the options. `loadSettings` then appends the built-in actions that are missing by name. It pushes the module's default objects by reference, so editing a built-in action also changes the default object.
  - `saveSettings` and `saveChatSettings` go through `updateData`, the serialised read-modify-write from the F2 fix.
  - The settings tab (13 call sites) assigns `this.plugin.settings.<field>` and then calls `saveSettings()`.
- **`src/chatView.ts`.**
  - Each view calls `plugin.loadData()` on open and keeps `{ ...DEFAULT_CHAT_SETTINGS, ...data.chatSettings }`, with no validation.
  - During streaming it edits threads and messages in place, then calls `saveSettings()`, which goes to `plugin.saveChatSettings(this.settings)`.
  - `currentThreadId` decides which thread a message goes to.
- **Obsidian.** `Plugin.loadData()` returns `null` when nothing has been saved. For a `data.json` that is not valid JSON it does not reject: it logs `failed to read JSON` and returns `undefined` (found in check 6.5). So it can't tell an unreadable file from an empty one, and the adapter reads the file itself (see Port). There are no platform differences: `loadData`/`saveData` behave the same on Windows, macOS and Linux.
- **Tests.** `tests/helpers/load-source.cjs` transpiles a single file and needs a mock for every import. Code split across modules therefore needs either many stubs or a loader that follows relative imports.

## Goals / Non-Goals

**Goals:**
- One settings model and one store in `src/core`, behind the `SettingsStorage` port, with `npm run lint` passing.
- Every existing requirement unchanged, shown by tests written against today's code that still pass afterwards.
- A shape that the next changes extend without reworking it: the tab sections, logging, live CLI restart and migrations.

**Non-Goals:**
- Moving the settings tab to `src/ui/` or the chat view to `src/ui/chat/`. The settings tab is touched here only to replace its reads and writes. `plugin-settings-tab` rebuilds and moves it, so moving it now would be done twice. The chat view moves with conversation-history. This is a deliberate exception to "move code when a change touches it" (AGENTS.md).
- Immutable settings values, and live re-rendering of another chat view (ADR 0012, Alternatives).

## Decisions

### Folder and module layout

| Path | Contents | Imports |
|---|---|---|
| `src/core/events/emitter.ts` | `Emitter<Events>`: typed `subscribe(type, listener) → unsubscribe` and `emit(type, event)`. A listener that throws is isolated. | nothing |
| `src/core/ports/settings-storage.ts` | `SettingsStorage` port | nothing |
| `src/core/settings/section.ts` | `SettingsSection<T>` interface, and field readers (`readBoolean`, `readString`, `readNonEmptyString`, `readList`, `isRecord`) that return a value or the default | nothing |
| `src/core/settings/migrations.ts` | `SETTINGS_VERSION = 1`, `readVersion(data)`, `migrate(data, from) → data`, the step list (`0 → 1`) | nothing |
| `src/core/settings/store.ts` | `SettingsStore`, `SettingsChanged`, `SettingsIssue` | `../events/emitter`, `../ports/settings-storage`, `./section`, `./migrations` |
| `src/core/runtime/settings.ts` | `RuntimeSettings`, `runtimeSection` (runtime-connection) | `../settings/section` |
| `src/core/actions/actions.ts` | `CopilotAction`, `BUILT_IN_ACTIONS` (moved from `main.ts`) | nothing |
| `src/core/actions/settings.ts` | `ActionSettings`, `actionsSection` (editor-actions) | `./actions`, `../settings/section` |
| `src/core/chat/types.ts` | `ChatMessage`, `ChatThread`, `ChatData` (moved from `chatTypes.ts`) | nothing |
| `src/core/chat/settings.ts` | `chatSection` (stored object shared by conversation-history, chat-session and vault-context) | `./types`, `../settings/section` |
| `src/adapters/obsidian/settings-storage.ts` | `ObsidianSettingsStorage implements SettingsStorage`: reads `data.json` through the vault adapter, saves with `saveData` | `obsidian` (type only), `../../core/ports/settings-storage` |

`src/chatTypes.ts` keeps `VIEW_TYPE_COPILOT_CHAT` and re-exports the chat types under their old names (`CopilotChatSettings` = `ChatData`), so imports elsewhere do not change. A section's module lives in its owning capability's core folder. `core/settings/` holds only the shared machinery (ADR 0012).

### Port

```ts
// src/core/ports/settings-storage.ts
export interface SettingsStorage {
  /** The stored data as it is (any JSON value), or null when nothing has been stored. Rejects when it cannot be read. */
  load(): Promise<unknown>;
  /** Replaces the stored data. */
  save(data: Record<string, unknown>): Promise<void>;
}
```

The adapter reads `<manifest.dir>/data.json` through `app.vault.adapter` (`exists`, `read`, `JSON.parse`). A missing or blank file loads as `null`, and invalid JSON or a failed read rejects. Without a plugin folder it falls back to `loadData()`. Saving uses `plugin.saveData(data)`. It does not use `loadData()` for loading because that call returns `undefined` for invalid JSON, so the store would treat the file as empty and the next save would replace it (check 6.5). The interpretation (not an object, wrong version) stays in core.

### Data model (version 1)

The shape of the file stays as it is. Version 1 adds only `settingsVersion`.

| Section id | Owner | Keys in the file | Fields, defaults and fallback |
|---|---|---|---|
| `runtime` | runtime-connection | `cliPathOverride`, `cliPath` | `cliPathOverride`: boolean, default `false`. `cliPath`: string, default `''`. Wrong type → default. |
| `actions` | editor-actions | `actions`, `defaultModel` | `actions`: if it is a list, keep the valid entries (today's `isCopilotAction`). Otherwise use the built-ins. Then append each built-in whose name is missing, as a **copy**. `defaultModel`: non-empty string, default `'auto'`. |
| `chat` | conversation-history (threads, current), chat-session (`defaultChatModel`), vault-context (`autoIncludeContext`) | `chatSettings` | If it is not an object, use defaults. `threads`: keep the valid threads (id, `messages` list, model, `created`, `updated`; `contextFile` optional string). Within them keep the valid messages (id, role in user/assistant/system, content, timestamp; `streaming` optional boolean). `currentThreadId`: string or `null`, default `null`. `defaultChatModel`: non-empty string, default `'auto'`. `autoIncludeContext`: boolean, default `true`. |

- **Unknown keys are kept.** Each `read` copies the stored objects (sections, threads, messages, actions) with their unknown fields, and then sets the validated fields. Top-level keys that no section owns are never touched (see Write path).
- The dangling `currentThreadId` and the `streaming` flag left by a save mid-reply are left as they are (out of scope).
- Today's code treats an empty `defaultChatModel` as kept. The new rule replaces it with `'auto'`. That is the only fallback the old merge did not have, and it is covered by the spec requirement on chat options.

### Versions and migrations

This follows ADR 0013.
- `readVersion(data)`: a whole number of 0 or more, otherwise 0.
- `migrate(data, from)` applies the steps `from → SETTINGS_VERSION` in order. The step `0 → 1` returns `{ ...data, settingsVersion: 1 }`.
- **On load:** if the storage rejects, the issue is `unreadable` and every section gets its defaults. If the version is newer, the issue is `newer-version` and the sections read the data as it is. Otherwise the data is migrated, and each section's `read` builds its value. Nothing is written.
- **Read-only:** with an issue, the session is read-only. `save` still updates the in-memory values and sends events, but it writes nothing and resolves.

### SettingsStore and the write path

```ts
type SectionList<V> = { [K in keyof V]: SettingsSection<V[K]> };

class SettingsStore<V extends Record<string, object>> {
  static open<V>(storage: SettingsStorage, sections: SectionList<V>, options?: SettingsStoreOptions): Promise<SettingsStore<V>>;
  constructor(storage, sections, loaded: LoadResult, options?);  // LoadResult = { data } | { error }; open() loads, tests build it directly
  get<K extends keyof V>(id: K): V[K];                           // the one live value
  save<K extends keyof V>(id: K): Promise<void>;                 // after changing get(id) in place
  update<K extends keyof V>(id: K, change: (value: V[K]) => void): Promise<void>;
  subscribe<K extends keyof V>(id: K, listener: (e: SettingsChanged<V, K>) => void): () => void;
  onIssue(listener: (issue: SettingsIssue) => void): () => void; // a later write made the session read-only
  readonly issue: SettingsIssue | null;                          // why the session is read-only
}
type SettingsChanged<V, K extends keyof V> = { section: K; value: V[K]; changed: readonly (keyof V[K])[] };
type SettingsIssue =
  | { kind: 'newer-version'; found: number; supported: number }
  | { kind: 'unreadable'; reason: string };
```

`save(id)`:
1. **Changed fields.** Compare each top-level field of `get(id)` with a JSON snapshot taken at the last save or load. If any field differs, send `SettingsChanged`, then update the snapshot.
2. **Queue the write.** Writes go on the same serialised chain as `updateData` today. Each write:
   - reads the storage again. If the read rejects, that save rejects; later writes still run.
   - if that read rejects, sets the `unreadable` issue, writes nothing and resolves. If the stored version is newer, it sets the `newer-version` issue and writes nothing. Either way the session is read-only from then on, and `onIssue` listeners are told, so `main.ts` shows the notice. This came from check 6.5: a chat view closing after the file broke otherwise showed an error.
   - otherwise migrates what it read, writes `{ ...migrated, ...section.write(value), settingsVersion: SETTINGS_VERSION }`, and resolves.
3. **Failures.** A failed write rejects for its caller only. The in-memory value and the sent event stay.

Writing only the saved section's keys on top of a fresh read keeps the F2 guarantee. Other sections' keys, and keys added by other tools, stay as they are on disk.

### Change events

This follows ADR 0012: typed per section, with the changed top-level fields, sent when the save is requested, not sent on load, and listeners isolated from each other.

In this change, nothing visible subscribes yet. `main.ts` subscribes to `actions` and `runtime` only in tests that prove the events. runtime-connection 4a (CLI path), `diagnostics-logging` (level, path) and `plugin-settings-tab` (re-render) are the first real subscribers. So the events are specified here and in ADR 0012, not in the spec.

### One shared copy across chat views

- **Shared data.** Every chat view reads `store.get('chat')`: the same threads array and the same option values. Saving calls `store.save('chat')`. A conversation created in one view, or a message added in another, is in the shared array, so every save holds both. This fixes F2 (rest).
- **Own current conversation.** If views shared `currentThreadId`, starting a new conversation in view A would send view B's next message into A's new conversation. So each view keeps its own `currentThreadId` field:
  - On open, it starts from `chat.currentThreadId`.
  - `getCurrentThread()` uses the view's own field.
  - When the view starts a conversation, it sets its own field and `chat.currentThreadId`, then saves.

  So the saved current conversation is the one most recently started, as the spec requires.
- **Same conversation in two views.** If two views show the same conversation, both append to the same thread object. The saved data keeps both views' messages. Each view shows only what it rendered itself (no live re-render), and each has its own CLI session for the thread, as today. This is the visible change the proposal names. Live updates belong to conversation-history.

### Wiring

- **`main.ts` `onload`:**
  - `this.settingsStore = await SettingsStore.open(new ObsidianSettingsStorage(this), { runtime: runtimeSection, actions: actionsSection, chat: chatSection })`.
  - If `issue` is set: one `Notice` and one `console.warn`.
    - For `newer-version`: "Copilot Agents: settings were saved by a newer version of the plugin. Changes in this session will not be saved."
    - For `unreadable`: "Copilot Agents: settings could not be read. Changes in this session will not be saved."
- **Readers.** `this.settings` is removed. Readers use `this.settingsStore.get('runtime' | 'actions')`. `loadSettings`, `saveSettings`, `saveChatSettings`, `updateData` and `parseSettings` go away.
- **Settings tab.** Each call site becomes `const s = store.get('<section>'); s.<field> = value; await store.save('<section>')`. Labels, layout and order don't change.
- **Chat view.** It takes its data from `this.plugin.settingsStore.get('chat')` in `onOpen` (no `loadData`). `saveSettings()` becomes `store.save('chat')`, and it keeps its own `currentThreadId` field.

### How a later capability adds its settings

For example, `diagnostics-logging`:
1. Add `src/core/logging/settings.ts` with `LoggingSettings` (`logLevel`, `logPath`) and `loggingSection`, which owns the keys `logLevel` and `logPath`, with defaults and fallback.
2. Add `logging: loggingSection` to the section list in `main.ts`. The types of `get('logging')` and `subscribe('logging', …)` follow.
3. Subscribe where the setting applies, for example in the logger adapter, so the level changes without a restart.
4. A new key with a default needs no migration. Renaming or moving a key adds a step in `migrations.ts`, raises `SETTINGS_VERSION` and adds a test (ADR 0013).
5. Its settings tab section comes from `plugin-settings-tab`'s per-section structure.

### Test plan

1. **Baseline, before any code moves**, in `tests/settings-baseline.test.cjs` against today's `main.ts` and `chatView.ts`. Each test builds the plugin with an in-memory `loadData`/`saveData`, as `plugin-data.test.cjs` does. The assertions go only through what survives the refactor: the data file, the CLI path the start uses, the model a new conversation or action session gets, the actions the palette lists, and what the chat view renders. A small harness in the test file loads settings and reads options. The refactor changes only the harness, never the assertions. The one exception is in `plugin-data.test.cjs`: an options save on an empty file now also writes `settingsVersion`, and only the saved section's keys (task 4.4).

   | Requirement | Test |
   |---|---|
   | plugin-settings: saving options keeps conversations; saving conversations keeps options; overlapping saves | already in `plugin-data.test.cjs` (kept; harness updated) |
   | plugin-settings: defaults on first start and for data that is not an object | load `null` and `"text"` → every option at its default |
   | plugin-settings: invalid option falls back on its own; malformed list entry | `cliPathOverride: "yes"` with a valid `cliPath`; `actions` with one entry missing `prompt` and two valid |
   | plugin-settings: changes saved as they are made | the settings tab's toggle and text field handlers, captured through a `Setting` stub, each write the data file once per change |
   | runtime-connection: CLI path override | override on with a path that has spaces around it → the trimmed path is started without discovery; override on with an empty path → discovery |
   | chat-session: new conversation uses the chat default model | saved `defaultChatModel: 'gpt-x'` → the first conversation has `gpt-x`; no data → `auto` |
   | editor-actions: actions setting, built-ins added by an update, default model | fresh → built-ins; saved custom and edited built-in plus a missing built-in → appended after them, others unchanged; an action without a model → its session uses `defaultModel` |
   | conversation-history: saved when a reply ends, reopen the current conversation, first chat starts one, new conversation keeps the previous | through the chat view with the existing `chat-turns.test.cjs` stubs |

   If the settings tab class can't be reached through `addSettingTab` with the CLI start stubbed (as `model-catalog.test.cjs` does), it is exported. That is an export only, with no behaviour change.
2. **Loader.** `tests/helpers/load-source.cjs` resolves relative imports that are not in `mocks` by transpiling the target `.ts` (or `index.ts`) with the same mocks, cached per call. Existing tests keep their mocks, and new core modules load for real.
3. **Core unit tests** with an in-memory `SettingsStorage`:
   - `tests/settings-sections.test.cjs`: each section's defaults, fallback per field, list filtering, unknown fields kept, and built-ins appended as copies.
   - `tests/settings-migrations.test.cjs`: version reading (missing, `"2"`, `-1`, `1.5`); `0 → 1` keeps everything and adds the version.
   - `tests/settings-store.test.cjs`:
     - one live value per section, and serialised writes in order
     - only the saved section's keys written on a fresh read; unknown top-level keys kept
     - a failed write rejects for its caller only
     - newer version on load → read-only, no write, issue; newer version found by a later write → same
     - unreadable → defaults, read-only, issue
     - events: changed fields, no event for a save with no change, no event on load, unsubscribe, a throwing listener isolated
4. **After the move:**
   - The baseline and `plugin-data` tests pass unchanged except for the harness.
   - New chat view tests: two views with one store; new conversation in A, reply in B, both saved; B's next message goes to B's conversation; the saved current conversation is the last one started.
   - Notice tests for both issues.
5. **Lint.** `npm run lint` proves the imports in `src/core/` and `src/adapters/obsidian/`.

Manual checks through the Obsidian CLI against the dev vault are in tasks.md.

## Risks / Trade-offs

- **Dropping malformed conversations removes them from the file at the next chat save.** That matches how malformed actions are handled today, and a malformed conversation can't be shown anyway. The alternative, keeping invalid entries hidden but stored, needs an "invalid" bucket per list. → Accepted. A backup of the dropped entries can come with conversation-history if needed.
- **Two views appending to one shared thread interleave messages that each view did not see.** → This is the visible change named in the proposal. Live re-render is a conversation-history follow-up.
- **`changed` is computed by serialising each field again on every chat save.** → Saves happen when a reply ends, not per token. The cost goes away when conversations move to their own storage.
- **An empty `defaultChatModel` now becomes `auto`.** Before, it was kept and new conversations got model `''`, which the picker then replaced. → It is in the spec as a chat-option fallback.
- **The adapter reads `data.json` at the same path Obsidian uses (`<manifest.dir>/data.json`), rather than going through `loadData()`.** If Obsidian moved the file, the adapter would read nothing and fall back to defaults. → This is the documented plugin data location, and saving still uses `saveData`, so a move would also break Obsidian's own loader. Decided by the human after check 6.5, over two alternatives: treating `undefined` as unreadable (undocumented behaviour), and dropping the requirement.
- **In a read-only session, the user's changes are lost at restart.** → The notice says so (ADR 0013).

## Migration Plan

The first save after the update adds `settingsVersion: 1`, and nothing else in the file changes. A downgrade to `1.5.0-rc.2` or earlier ignores `settingsVersion` and loads as before. Its write path spreads the stored data (`{ ...data, ...settings }`), so the key stays in the file. That is harmless: version 0 and version 1 have the same shape. Rollback: revert the change. No data conversion is needed.

## Open Questions

None. What `loadData()` does with invalid JSON was answered by check 6.5: it returns `undefined` and doesn't reject, so the adapter reads the file itself (see Port).
