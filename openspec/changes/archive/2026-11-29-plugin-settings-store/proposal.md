# Proposal

## Why

The settings code is spread over three places, each with its own copy of the data. `src/main.ts` parses and validates the four plugin options (`parseSettings`) and owns the write path (`updateData`, from the F2 fix). `src/chatView.ts` loads the chat data itself, merges it into defaults without validation and keeps its own copy per open view. With two chat views open, the last save wins and can drop a conversation the other view created (review F2, second half). There is no settings version, so a later change that renames or removes an option has no safe way to migrate saved data (FR-15). There are no change events either, so options only apply when they are next read.

This is the first of two `plugin-settings` changes, and the first one built to the target architecture (ADR 0011). It puts the shared machinery in `src/core` so the next changes can build on it: `plugin-settings-tab` (one tab section per capability, F16), `diagnostics-logging` (the logging settings) and runtime-connection 4a (live restart when the CLI path changes).

## What Changes

- **Settings model in `src/core/settings/`:** typed sections, each with defaults and validation per field with fallback. The plugin options keep today's rules. The chat data gets validation that is new: malformed conversations and messages are dropped and the valid ones kept, and invalid chat options fall back to their defaults.
- **Settings version and migrations:**
  - The data file gets a `settingsVersion`, and the migrations live in core. Data without a version is version 0. The migration from 0 to 1 only adds the version: the shape of the data stays the same.
  - Unknown keys are kept on every save, so a downgrade loses nothing.
  - If the file was written by a newer plugin version, the plugin loads what it can, uses defaults for the rest, never writes the file in that session, and tells the user.
  - A data file that cannot be read is handled the same way.
- **`SettingsStore` in core:** one in-memory copy of the data, shared by the plugin, the settings tab and every chat view. It owns the serialised write path from the F2 fix. It has typed change events per section, with subscribe and unsubscribe. Core never calls the UI.
- **Port and adapter:** a `SettingsStorage` port in `src/core/ports/`, implemented in `src/adapters/obsidian/` with `loadData`/`saveData`.
- **Wiring:** `main.ts` creates the adapter and the store. `main.ts`, the settings tab and `chatView.ts` read and write settings only through the store. The settings tab looks and behaves as it does today, except for the Browse button and the path field, which check 6.6 found broken and this change fixes (see the gaps table).
- **Chat views share the conversations:** with several chat views open, every view works on the same saved conversations, so a save in one no longer drops another's changes. Each view still shows and continues its own current conversation.
- **Tests first:** tests for the six `plugin-settings` requirements and the settings parts of `runtime-connection`, `chat-session`, `editor-actions` and `conversation-history` are added against the current code. They pass before and after the code moves.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-settings`: ADDED requirements for:
  - the settings version and migration
  - keeping unknown data
  - not overwriting data from a newer version or data that cannot be read
  - validating the chat data
  - one shared copy of the conversations across chat views

  The six existing requirements stay unchanged.

The settings parts of `runtime-connection` (`cliPathOverride`, `cliPath`), `chat-session` (`defaultChatModel`), `editor-actions` (`actions`, `defaultModel`) and `conversation-history` keep their requirements as they are. Their code moves behind the store, and the new tests cover them.

**Settings and log output:**
- *plugin-settings:* no user-visible option is added or changed. The data file gains the key `settingsVersion` (an integer, currently 1), written with every save.
- *diagnostics-logging:* there is no logger yet. When the data is from a newer version or cannot be read, the plugin shows one notice and writes one `console.warn` line. The logger takes this over in `diagnostics-logging`.

## Out of scope

- Settings tab sections per capability, and the two default-model settings (F16). These are for `plugin-settings-tab`.
- The logging settings (`diagnostics-logging`).
- Restarting the connection live when the CLI path changes. runtime-connection 4a will subscribe to the change event added here.
- Deleted built-in actions coming back (F17, editor-actions).
- A saved current conversation that matches no conversation, and replies saved while still streaming (conversation-history).
- Moving the conversations into their own file.
- Showing one chat view's new messages live in another chat view that has the same conversation open (conversation-history).
- Reloading settings when Obsidian reports that `data.json` changed on disk, for example through Sync (`onExternalSettingsChange`).

## Gaps found while planning

| Capability | Current behaviour | Fixed by |
| --- | --- | --- |
| plugin-settings | A `data.json` that is not valid JSON: Obsidian's `loadData()` logs an error and returns `undefined` (found in check 6.5). The plugin loads with defaults and the next save replaces the file, so its conversations and options are lost. | this change (the adapter reads the file itself; defaults, no write, notice) |
| plugin-settings | The chat data is merged into defaults without validation. A malformed conversation or message reaches the view as it is. | this change |
| runtime-connection | Browse in the settings tab does nothing: it reads `File.path`, which Electron 32 removed (Obsidian runs Electron 39). This breaks the scenario "Choose the file with Browse". Found in check 6.6. | this change (task 4.9, decided by the human) |
| runtime-connection | When Settings opens in its own window, Browse creates its file input in the main window, so no file dialog opens. Found in check 6.6. | this change (task 4.9) |
| runtime-connection | The "Path to Copilot executable" field collapses to about 18 px next to its long description. Typing still saves. Found in check 6.6. | this change (task 4.9) |
| editor-actions | The built-in actions are added to the settings by reference. Editing a built-in action in the settings tab also changes the module's default object until Obsidian restarts. Nothing visible depends on this. | this change (defaults are copied) |

## Impact

- New: `src/core/events/`, `src/core/ports/settings-storage.ts`, `src/core/settings/`, settings sections in `src/core/runtime/`, `src/core/actions/` and `src/core/chat/`, and `src/adapters/obsidian/settings-storage.ts`.
- Changed: `src/main.ts` (no more `parseSettings`, `updateData`, `saveSettings` or `saveChatSettings`; `loadSettings` now opens the store; the settings tab writes through the store), `src/chatView.ts` (no `loadData`; settings come from the store; its own current conversation), `src/chatTypes.ts` (the data types move to core and are re-exported).
- Tests: new baseline tests first, then tests of the core modules with an in-memory storage. `tests/helpers/load-source.cjs` learns to load relative imports, so the real core modules run in the tests of `main.ts` and `chatView.ts`.
- Docs: `docs/architecture.md` (the new folders, the store, the event emitter), `AGENTS.md` (the test stub pitfall changes), and ADRs 0012 and 0013 (accepted by the human on 2026-11-29).
- The data file is written as before plus `settingsVersion`. An older plugin version ignores the key.
