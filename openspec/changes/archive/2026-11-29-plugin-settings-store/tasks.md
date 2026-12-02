# Tasks

## 1. Baseline tests against the current code

- [x] 1.1 Add `tests/settings-baseline.test.cjs` with an in-memory `loadData`/`saveData` (as in `plugin-data.test.cjs`) and a small harness that loads settings and reads options. Cover the `plugin-settings` requirements not yet tested: defaults for `null` and for `"text"`; `cliPathOverride: "yes"` falling back while `cliPath` keeps its value; an `actions` list with one malformed and two valid entries. Verify `npm test` passes on the unchanged code
- [x] 1.2 Add the test "option changes are saved as they are made": reach the settings tab through `addSettingTab` during `onload` with the CLI start stubbed (as `model-catalog.test.cjs` does), capture the toggle and text handlers with a `Setting` stub, and check each change writes the data file once with the new value. If the tab can't be reached that way, export `CopilotSettingTab` (export only). Verify `npm test` passes
  - `onload` needs `activeDocument` and the editor registrations, so `CopilotSettingTab` is exported (export only) and the test builds it directly.
- [x] 1.3 Add baseline tests for the settings parts of the other specs:
  - runtime-connection: override on with a path that has spaces around it → the trimmed path is started without discovery; override on with an empty path → discovery
  - chat-session: saved `defaultChatModel` and fresh install → the first conversation's model
  - editor-actions: fresh install lists the built-ins; a missing built-in is appended after the saved custom and edited actions, which stay unchanged; an action without a model uses `defaultModel` for its session
  - conversation-history: the conversation is saved when a reply ends; the chat reopens the current conversation; the first chat creates and saves a current conversation; a new conversation keeps the previous one in the saved data

  Verify `npm test` passes on the unchanged code
- [x] 1.4 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 2. Test loader and core machinery

- [x] 2.1 Extend `tests/helpers/load-source.cjs` so that relative imports that are not in `mocks` are transpiled and loaded from `src/` with the same mocks (`.ts`, then `index.ts`), cached per load. Verify every existing test still passes unchanged
- [x] 2.2 Add `src/core/events/emitter.ts` (typed subscribe returning unsubscribe, emit, a throwing listener isolated) with `tests/emitter.test.cjs`; verify the tests pass and `npm run lint` is clean
- [x] 2.3 Add `src/core/ports/settings-storage.ts` (the `SettingsStorage` interface from design.md) and `src/core/settings/section.ts` (the `SettingsSection<T>` interface and field readers) with tests of the readers; verify the tests pass
- [x] 2.4 Add `src/core/settings/migrations.ts` (`SETTINGS_VERSION = 1`, `readVersion`, `migrate`, step `0 → 1`) with `tests/settings-migrations.test.cjs`: missing, `"2"`, `-1` and `1.5` read as 0; `0 → 1` keeps every key and adds the version; data already at 1 is unchanged. Verify the tests pass
- [x] 2.5 Add `src/core/settings/store.ts` (`SettingsStore`, `SettingsChanged`, `SettingsIssue`, as in design.md) with `tests/settings-store.test.cjs`, using an in-memory storage and test sections:
  - one live value per section; writes run one after another in order
  - each write reads again and writes only the saved section's keys plus `settingsVersion`; unknown top-level keys are kept
  - a failed write rejects for its caller and the next write still runs
  - loading writes nothing
  - newer version on load → `newer-version` issue, values read, no write by any save; a newer version found by a later write's read → same
  - storage rejects on load → `unreadable` issue, defaults, no write
  - events: `changed` lists the changed fields; a save with no change sends nothing; nothing is sent on load; unsubscribe stops events; a throwing listener does not stop the save or other listeners

  Verify the tests pass
- [x] 2.6 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 3. Sections

- [x] 3.1 Move `CopilotAction` and the built-in actions from `src/main.ts` to `src/core/actions/actions.ts`, and add `src/core/actions/settings.ts` (`actionsSection`: today's validation, built-ins appended as copies, `defaultModel` non-empty with default `auto`). Add tests in `tests/settings-sections.test.cjs`, including that editing a loaded built-in action does not change `BUILT_IN_ACTIONS`. Verify the tests pass
- [x] 3.2 Add `src/core/runtime/settings.ts` (`runtimeSection`) with tests for defaults and fallback per field; verify the tests pass
- [x] 3.3 Move the chat data types to `src/core/chat/types.ts` (re-exported from `src/chatTypes.ts` under the old names), and add `src/core/chat/settings.ts` (`chatSection`, with the validation from design.md). Test that malformed conversations and messages are dropped and the rest kept in order, that each chat option falls back on its own, that chat data that is not an object gives defaults, and that unknown keys in a conversation, a message and an action are kept. Verify the tests pass
- [x] 3.4 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 4. Adapter and wiring

- [x] 4.1 Add `src/adapters/obsidian/settings-storage.ts` (`ObsidianSettingsStorage` over `loadData`/`saveData`) with a test using a plugin stub; verify the test passes and `npm run lint` is clean
- [x] 4.2 In `src/main.ts`:
  - open the store in `onload` with the three sections
  - show the notice and `console.warn` when the store reports an issue
  - replace every read of `this.settings` with `settingsStore.get(...)`
  - change the settings tab's call sites to update a section and save it
  - remove `parseSettings`, `loadSettings`, `saveSettings`, `saveChatSettings`, `updateData` and `DEFAULT_SETTINGS`

  Verify `grep -n "loadData\|saveData\|parseSettings\|updateData" src/main.ts src/chatView.ts` finds nothing outside the adapter
- [x] 4.3 In `src/chatView.ts`: take the chat data from `plugin.settingsStore.get('chat')` in `onOpen`, save through `store.save('chat')`, and keep the view's own `currentThreadId` (set from the saved value on open; set together with the saved value when the view starts a conversation). Verify `npm run typecheck` passes
- [x] 4.4 Update only the harness in `tests/settings-baseline.test.cjs` and `tests/plugin-data.test.cjs` to the store (no assertion changes; `git diff` of those files shows only harness lines). Verify all baseline tests pass
  - `settings-baseline.test.cjs`: only `options()` in the harness changed (it reads the two sections instead of `plugin.settings`). All 15 tests pass before and after.
  - `plugin-data.test.cjs`: `saveSettings`/`saveChatSettings` no longer exist, so the harness got `setOption`, `saveChat` and an async `createPlugin`. Every assertion is unchanged except one: "saving plugin options on an empty file writes just the options" now expects the saved section's options plus `settingsVersion: 1`. An option save writes its own section, and the version comes from the ADDED requirement.
  - Setup only, no assertion changes: `model-catalog.test.cjs` and `chat-turns.test.cjs` set `plugin.settingsStore` (`tests/helpers/settings-store.cjs`) instead of `plugin.settings`, and set the chat view's own `currentThreadId`.
- [x] 4.5 Add tests for the ADDED requirements through `main.ts` and the chat view:
  - data without a version loads unchanged and writes nothing; the next option save writes `settingsVersion` 1
  - an unknown top-level key and an unknown key in a conversation survive saves
  - `settingsVersion` 2 → options and the conversation load, a notice is shown, and no save writes
  - storage rejects → defaults, notice, no write
  - a malformed conversation and a malformed message are dropped
  - a chat option with the wrong type, and chat data that is not an object, fall back
  - two chat views on one store: new conversation in A and reply in B are both saved; B's next message goes to B's conversation; the saved current conversation is the one started last

  Verify `npm test` passes
  - `tests/settings-plugin.test.cjs`, 12 tests. Mutation check: with `getCurrentThread()` reading the shared `currentThreadId` again, the two-views test fails. Restored afterwards.
- [x] 4.7 (added after check 6.5) `ObsidianSettingsStorage.load()` reads `<manifest.dir>/data.json` through `app.vault.adapter`: missing or blank → `null`, invalid JSON or a failed read → rejects, no plugin folder → `loadData()`. Tests in `tests/obsidian-settings-storage.test.cjs`, and a plugin-level test in `tests/settings-plugin.test.cjs` (invalid JSON in the vault file → defaults, one notice, no write). Verify `npm test` passes, and that the plugin-level test fails when `load()` uses `loadData()` again
  - Run 2026-11-29: 134 tests pass. Mutation check (adapter back on `loadData()`): the plugin-level test fails. Restored afterwards.
- [x] 4.8 (added after the second run of check 6.5) A save whose fresh read rejects makes the session read-only, reports `unreadable` through `onIssue` and resolves, the same as a newer version found by a save (ADR 0013 updated). Test in `tests/settings-store.test.cjs`. Verify `npm test` passes
  - Run 2026-11-29: 135 tests pass.
- [x] 4.9 (added during check 6.6, decided by the human) Fix two settings tab bugs that predate this change (both on `release/1.5`):
  - Browse did nothing. Electron 32 removed `File.path`, and Obsidian runs Electron 39.7, so the runtime-connection scenario "Choose the file with Browse" failed. New `getPickedFilePath()` in `src/main.ts`: `webUtils.getPathForFile` through `window.require('electron')`, falling back to `File.path`.
  - The path field collapsed to 18 px: `width: 100%` inside a control that shrinks to fit. It now uses the class `copilot-cli-path-input` (`min-width: 22em`) in `styles.css`.

  Tests in `tests/picked-file-path.test.cjs`. Verify `npm test` passes and the field is wide in Obsidian
  - Run 2026-11-29: 138 tests pass. In the dev vault the field measures 286 px (18 px before). Browse is checked by the human in 6.6.
  - Third Browse bug, found while running 6.6: in this Obsidian, Settings opens in its own window. Browse created its hidden file input in the main window's `document`, which had no user activation, so Electron opened no dialog. Browse now creates the input in its button's own document and reads the path through that window's `require('electron')`. Checked in the dev vault by intercepting `HTMLInputElement.prototype.click` in the settings window: one file input, created and attached in the settings document, gets the click. The leftover input was removed afterwards.
  - Retry is not a bug. A successful Retry only redraws the tab (spec: "The model catalog can be retried…"), so with models already loaded nothing visible changes. While `cliPath` was `sasdasdasdd`, Retry most likely hung on the failed client: the known runtime-connection gap ("keeps the client that failed to start", runtime-connection 4a), out of scope here.
- [x] 4.6 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 5. Docs

- [x] 5.1 Update `docs/architecture.md`:
  - Source files: the new `src/core/` and `src/adapters/obsidian/` modules
  - Key patterns: the store as the only path to the data file, sections, versions
  - Tests: the loader follows relative imports
  - Target architecture: mark `SettingsStorage` and the `plugin-settings` core modules as built, and link ADRs 0012 and 0013

  Verify the sections name every new folder
- [x] 5.2 Update `AGENTS.md`: the test pitfall (relative imports now load the real module; stubs are needed only for modules that touch Obsidian, the SDK or Node), and one pitfall: a stored setting that is renamed, moved or removed needs a migration step and a raised `SETTINGS_VERSION` (ADR 0013). Verify both lines are present
- [x] 5.3 Check the capability table in `docs/product-spec.md` is still accurate (the `plugin-settings` row stays "Inherited (partial), extend"); run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 6. Manual checks in the dev vault

Run through the Obsidian CLI after `npm run build` and `obsidian plugin:reload id=copilot-agents`. First confirm the open vault is the dev vault (`obsidian eval code="app.vault.getName()"`). Record the results here.

- [x] 6.1 Existing data loads without a write: record the SHA-256 of the dev vault's `.obsidian/plugins/copilot-agents/data.json`, reload the plugin, and open the chat (`obsidian command id=copilot-agents:open-copilot-chat`). Verify the hash is unchanged, `obsidian dev:errors` is clean, and the chat shows the saved current conversation (DOM query of the message count through `eval`)
- [x] 6.2 The version is added on the next save: `eval` `app.plugins.plugins['copilot-agents'].settingsStore.save('runtime')` (no value changed). Verify `data.json` now holds `settingsVersion: 1`, and that `jq 'del(.settingsVersion)'` of the new file equals the old file
- [x] 6.3 Two chat views share the conversations: open a second chat leaf (`eval` `app.workspace.getRightLeaf(true).setViewState({ type: 'copilot-chat' })`), click "New conversation" in the first view (DOM click through `eval`), then detach the second leaf (its close saves). Verify `data.json` holds one more conversation than before, that its `currentThreadId` is the new conversation, and that the second view's own current conversation was still the old one before it closed (read through `eval`)
  - Run 2026-11-29 through the Obsidian CLI, vault `data-engineering-wiki-main` (`/Users/chrigu/Downloads/data-engineering-wiki-main`, the `copy-to-obsidian.sh` target, confirmed with `app.vault.getName()`).
    - 6.1: `data.json` without `settingsVersion` (5 conversations, current `1795907344988`). SHA-256 `5a1e53c0…` was the same before and after `npm run build` and `plugin:reload`, and after opening the chat. The chat rendered 22 messages, which is the saved current conversation's count. The view's `settings` is the store's `get('chat')` object, `issue` is null, and `dev:errors` is clean. **Passed.**
    - 6.2: `settingsStore.save('runtime')` with no change. `data.json` then held `settingsVersion: 1`, and `jq -S 'del(.settingsVersion)'` of it equals the file before. **Passed.**
    - 6.3: a second chat leaf was opened through `setViewState`, and "New conversation" was clicked in the first view. The first view's current conversation became the new one (`1795918674569`). The second kept `1795907344988` and its 22 rendered messages. Both views share one data object. After detaching the second leaf, `data.json` held 6 conversations (5 before) with `currentThreadId` `1795918674569`, and `dev:errors` is clean. **Passed.** The dev vault keeps the new empty conversation as current.
- [x] 6.4 (human) Newer version: back up `data.json`, set `"settingsVersion": 2` in it, and tell the agent. The agent reloads the plugin and verifies: the notice through `obsidian dev:screenshot`, one warning in `obsidian dev:console`, the options and the conversation shown, and `data.json` unchanged after `settingsStore.save('runtime')`. Then the human restores the backup
  - Run 2026-11-29: the human set `"settingsVersion": 2` (backup `data copy.json` next to it).
    - After `plugin:reload`, the store reports `{ kind: 'newer-version', found: 2, supported: 1 }`.
    - The options (`cliPathOverride` off) and all 6 conversations loaded, current `1795918674569`.
    - The notice "Copilot Agents: settings were saved by a newer version of the plugin. Changes in this session will not be saved." showed once per load (`dev:screenshot`; DOM count after a clean reload).
    - `dev:console level=warn`, with `dev:debug on` for the capture, shows one `[WARN]` line with the issue.
    - `save('runtime')`, `save('chat')` and `save('actions')` left the SHA-256 unchanged (`c571759b…`), and `dev:errors` is clean.
    - The first DOM read showed the notice twice. It came from an earlier load in the same 10 s: a clean reload shows one. **Passed.**
- [x] 6.5 (human) Not valid JSON: back up `data.json`, replace its content with `{ broken`, and tell the agent. The agent reloads and records what `loadData` does (rejects or returns `null`; this answers the open question in design.md), the notice, and that the file is unchanged after a save. Then the human restores the backup. If `loadData` returns `null`, revise the "cannot be read" requirement before archiving
  - Run 2026-11-29: **Failed.** The human put `{ broken` in front of the content, so `data.json` was not valid JSON (backup `data copy.json`).
    - `plugin.loadData()` does **not** reject. Obsidian logs `[error] failed to read JSON .obsidian/plugins/copilot-agents/data.json` and returns `undefined`; the docs say `null` when nothing is saved.
    - The store saw data that is not an object, so it used the defaults with no issue and no notice.
    - The open chat view found no conversations, started one and saved. That replaced the file with `{ settingsVersion: 1, chatSettings: { one new conversation } }`, and the conversations and options in the broken file were lost from it.
    - The code before this change behaves the same way (`parseSettings(undefined)`, then the chat view saves), so this is not a regression. But the requirement "Saved data that cannot be read is not overwritten" is not met. It needs a decision before archiving (see design.md, Open Questions).

  - Second run 2026-11-29, after task 4.7 (the adapter reads `data.json` itself). The human restored the backup and put `{ broken` in front again.
    - After `plugin:reload`, the store reports `{ kind: 'unreadable', reason: "Expected property name or '}' in JSON at position 2 …" }` and uses the defaults. The notice "Copilot Agents: settings could not be read. Changes in this session will not be saved." shows once, and one `[WARN]` line is in the console (`dev:debug on`).
    - Opening the chat started a new conversation, and `save('runtime')` and `save('chat')` ran. The SHA-256 of `data.json` stayed `848bb035…`. **Passed.**
    - On that reload, the *previous* plugin instance (loaded from valid data) closed its chat view. Its save's fresh read hit the broken file and rejected, so Obsidian showed "The 'Copilot Chat' view encountered an error while closing". Nothing was written. Fixed by task 4.8: a save whose fresh read rejects now makes the session read-only and resolves. After the rebuild, a reload against the broken file shows only the settings notice, the hash is unchanged, and `dev:errors` is clean. That exact close path is covered by the store test, since the session was already read-only here.

- [x] 6.6 (human) The settings tab works as before: toggle "Use custom CLI path" on and off, type a path, choose a file with Browse (task 4.9), edit an action's prompt. The agent verifies `data.json` after each step and that the action palette shows the edited prompt's action
  - Run 2026-11-29, with the human in the settings tab (which opens in its own window):
    - The toggle and the typed path: `data.json` holds `cliPathOverride: true` and `cliPath: "/opt/homebrew/bin/copilot"`. "Default model" set to `gpt-5.3-codex` is saved. `settingsVersion` is 1, all 6 conversations are kept, the store has no issue, and `dev:errors` is clean.
    - Browse opens the macOS file picker after task 4.9. `/opt` is hidden in Finder: ⌘⇧G reaches it. The hint text and the button styling and Retry feedback the human asked about were recorded elsewhere by the human (input for `plugin-settings-tab`).
    - Deleting actions: "Summarize" was removed from `data.json` and from the live list. "General help" and "Continue writing", deleted earlier, came back on the next load (known gap F17, out of scope).
    - Editing an action: the human renamed "Find action items" to "pipapo" instead of changing a prompt. That is the same save path (a text field in an action → `save('actions')`). `data.json` and the live list (`settingsStore.get('actions').actions`, which the palette reads) both hold "pipapo" with the unchanged prompt, and `dev:errors` is clean. Prompt edits are covered by the baseline test "each option change in the settings tab is saved right away". The built-in "Find action items" will come back on the next load (F17). **Passed.**

## Workflow follow-up

- Run `openspec validate plugin-settings-store --strict` and the verify workflow; fix findings and verify again.
- ADRs 0012 and 0013 set to Accepted on 2026-11-29 (the human accepted them). Before archive: check the capability table in `docs/product-spec.md`.
- Archive once verify reports no critical issues and no open warnings.
