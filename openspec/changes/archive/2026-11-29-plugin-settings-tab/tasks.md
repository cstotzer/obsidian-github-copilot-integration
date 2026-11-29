# Tasks

## 1. Baseline tests against the current tab

- [x] 1.1 Add `tests/settings-tab-baseline.test.cjs` against today's `CopilotSettingTab` in `src/main.ts`, with a `Setting` stub that records headings, button texts, `setCta`/`setWarning`, dropdown options and descriptions. Cover the touched requirements listed in design.md (Test plan, item 1):
  - Retry: success redraws with the models; failure shows a notice with the error; background load on open
  - the path field hidden while the override is off; Browse puts the picked path into `cliPath` and saves (fake document)
  - "Default model": it lists the catalog, keeps a saved model that the catalog doesn't contain, and saves a change; the action model field offers "Use default model"
  - Delete removes the action and saves (today without confirmation; marked, as the MODIFIED requirement adds it)

  Mark the assertions a MODIFIED requirement will change (labels, Retry result) with a comment. Verify `npm test` passes on the unchanged code
  - Run 2026-11-29: 8 tests pass on the unchanged tab (146 in total). The `Setting` stub is shared in `tests/helpers/setting-stub.cjs`, with `fakeDocument()` for Browse.
- [x] 1.2 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 2. Core: tab sections, chat-session data section, migration

- [x] 2.1 Add `src/core/settings/tab-sections.ts` (`TabSectionInfo`, `orderTabSections`) and `tests/settings-tab-sections.test.cjs`: sorted by order then id; sections that don't apply are left out; an empty list stays empty. Verify the tests pass
- [x] 2.2 Add `src/core/chat-session/settings.ts` (`chatSessionSection` with `defaultChatModel`, non-empty, default `auto`; `chatSessionTabSection`), and the tab section info for runtime (100) and actions (300). Remove `defaultChatModel` from `ChatData` and the `chat` section. Extend `tests/settings-sections.test.cjs` (new section; `chat` section without the field; the three tab sections order 100/200/300). Verify the tests pass and `npm run typecheck` shows only the expected errors in `main.ts`/`chatView.ts` (fixed in 2.4)
- [x] 2.3 In `src/core/settings/migrations.ts` set `SETTINGS_VERSION = 2` and add step `1 → 2` (design.md). Extend `tests/settings-migrations.test.cjs`:
  - version 1 with `chatSettings.defaultChatModel` moves it and keeps everything else
  - version 1 without the key only changes the version
  - an existing top-level `defaultChatModel` wins
  - version 0 goes through both steps

  Extend `tests/settings-store.test.cjs`: version 3 stays read-only, and a moved invalid value falls back to `auto` through the section. Verify the tests pass
- [x] 2.4 Register `chatSession` in `SETTINGS_SECTIONS` (`src/main.ts`), and make `src/chatView.ts` read `store.get('chatSession').defaultChatModel` in `createNewThread()` and `updateModelSelectValue()`. Update the test helper `tests/helpers/settings-store.cjs` and the harnesses that build chat data with `defaultChatModel` (harness only). Verify `npm run typecheck` and `npm test` pass, including `settings-baseline.test.cjs` ("a new conversation starts with the saved chat default model", with its saved data written as version 1 so the migration carries the value)
- [x] 2.5 Update the plugin-level tests in `tests/settings-plugin.test.cjs` for version 2: the next save writes `settingsVersion` 2; add "the chat default model is carried over" and "version 1 data without a chat default model" (spec scenarios). Verify `npm test` passes
- [x] 2.6 Add `restoreBuiltInActions()` to `src/core/actions/actions.ts` and `tests/actions-restore.test.cjs` (cases in design.md, Test plan). Verify the tests pass
  - Run 2026-11-29: tests that hard-coded version 1 were updated to the MODIFIED requirement ("this plugin writes version 2"). `settings-store.test.cjs` now follows `SETTINGS_VERSION`. In `settings-plugin.test.cjs` the next save writes version 2 and "newer" is version 3. In `plugin-data.test.cjs` the empty-file save expects version 2, and the `savedChat` fixture is in the version-2 shape (without `defaultChatModel`). What each test checks is unchanged. `settings-baseline.test.cjs` needed no change: its saved data has no version, so the migration runs both steps.
- [x] 2.7 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 3. UI: tab shell and sections

- [x] 3.1 Add `src/ui/settings/context.ts` (`SettingsTabContext`, `SettingsTabSection`), `model-dropdown.ts` (moved `addModelDropdown`), and `settings-tab.ts` (the shell: ordered sections with headings, catalog state, `reloadCatalog()`). Verify `npm run lint` is clean (no SDK or adapter imports in `src/ui/`)
- [x] 3.2 Add `src/ui/settings/runtime-section.ts`:
  - the override toggle, the path field with its text for the platform (design.md, Texts) and Browse in the tab's own document, with `getPickedFilePath` moved here
  - Reconnect (call to action, only while the override is on)
  - Model catalog with the Retry states from design.md
- [x] 3.3 Add `src/ui/settings/chat-section.ts` ("Default chat model", the catalog plus a saved value not in it) and `src/ui/settings/actions-section.ts`:
  - "Default action model"
  - the actions text, and the action blocks with "Use default action model"
  - Delete with `setWarning()` and a confirmation naming the action; Add action in the default style
  - "Restore default actions" with `setWarning()` and a confirmation, using `restoreBuiltInActions()`

  Add `src/ui/settings/confirm-modal.ts` (`confirm()`: Cancel default, confirm warning, Escape counts as cancel)
- [x] 3.4 In `src/main.ts`: remove the old `CopilotSettingTab`, `addModelDropdown` and `getPickedFilePath`; build the `SettingsTabContext`; register the three sections with the new shell. In `styles.css`, remove `.copilot-action-delete`. Update `tests/picked-file-path.test.cjs` to load the function from `ui/settings/runtime-section.ts`. Verify `grep -n "PluginSettingTab\|addModelDropdown" src/main.ts` finds nothing and `npm run lint` is clean
- [x] 3.5 Update the harness of `tests/settings-tab-baseline.test.cjs` and of the tab test in `tests/settings-baseline.test.cjs` to the new shell. Update only the assertions marked in 1.1, to the MODIFIED requirements:
  - "Default action model"
  - "Use default action model"
  - Retry reports its result

  Verify every other assertion is unchanged (`git diff` of the test files) and `npm test` passes
- [x] 3.6 Add `tests/settings-tab.test.cjs` for the ADDED and MODIFIED requirements:
  - headings in the order "Copilot CLI", "Chat", "Editor actions", and each setting under its heading
  - exactly one call-to-action button (Reconnect, only while the override is on); Delete uses the warning style; Browse, Retry and Add action use the default style
  - Retry: loading text and disabled; a second click starts no second load; success description with the count; failure description, the notice, and Retry enabled again
  - the path description for `darwin` (⌘⇧G, `which copilot`), `win32` (`copilot.cmd`, `where copilot`) and `linux` (`which copilot`, an example path, no ⌘⇧G)
  - "Default chat model": the catalog plus a saved value not in it; a change is used by the next new conversation without a restart, and the earlier conversation keeps its model; "Default action model" doesn't change the chat
  - a test section whose `applies()` returns false is not rendered
  - Delete and Restore with a stubbed `confirm()`: confirm deletes or restores and saves; cancel changes nothing and writes nothing (spec scenarios "Delete an action", "Cancel a delete", "Restore after editing and deleting", "A renamed built-in action stays as a custom action", "A custom action with a built-in action's name is reset", "Cancel the restore")

  Verify `npm test` passes
  - Run 2026-11-29: `tests/settings-tab.test.cjs` has 14 tests. Mutation checks: Delete without its confirmation check fails the Delete test; Browse with `setCta()` fails the button-style test. Both were restored afterwards. 177 tests in total.
  - Also needed: the `obsidian` mocks of the tests that load `main.ts` got `Modal` and `Setting` (the AGENTS.md stub pitfall). `SettingsAccess<V>` was added to `core/settings/store.ts`, because a `SettingsStore` of all sections isn't assignable to one of the tab's sections. The Retry button starts the load without awaiting it, so the baseline "failed Retry" test settles before it checks the notice (timing only).
  - 3.5: in `settings-tab-baseline.test.cjs` only the harness (`openTab` via `plugin.createSettingTab()`, a stubbed `confirm`) and the five assertions marked "MODIFIED by plugin-settings-tab" changed: the "Default action model" label (4×), the "Use default action model" option, and Delete's confirmation. In `settings-baseline.test.cjs` only the harness changed: `createSettingTab()`, plus `setWarning`/`setDisabled` in its stub.
- [x] 3.7 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 4. Docs

- [x] 4.1 Update `docs/architecture.md`:
  - Source files: `src/ui/settings/`, `src/core/settings/tab-sections.ts`, `src/core/chat-session/settings.ts`
  - Key patterns: how a capability adds a tab section, and the button-style rule (link ADR 0014)
  - Target architecture: `plugin-settings` UI built, and the migration note for the settings tab done

  Verify the new folders are named
- [x] 4.2 Update `AGENTS.md`: one pitfall: a capability with settings adds a data section and a tab section (core info plus a `ui/settings/` module), both registered in `main.ts`, and follows the button-style rule (ADR 0014). Verify the line is present
- [x] 4.3 Update `docs/known-gaps.md`:
  - F16 to `fixed (plugin-settings-store, plugin-settings-tab)`
  - the change-events row to `partly fixed`, open only for the CLI path without Reconnect (runtime-connection 4a)
  - check that the F17 note still matches the restore implementation

  Verify the rows
  - Run 2026-11-29: F16 is `fixed`; the change-events row is `partly fixed`, open only for the CLI path without Reconnect. The F17 note still matches the implementation: restore matches by name.
- [x] 4.4 Check the capability table in `docs/product-spec.md` (the `plugin-settings` row stays "Inherited (partial), extend"); run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass

## 5. Manual checks in the dev vault

Run through the Obsidian CLI after `npm run build` and `obsidian plugin:reload id=copilot-agents`. First confirm the open vault is the dev vault (`obsidian eval code="app.vault.getName()"`). Settings may open in their own window: query the tab through `app.setting.activeTab.containerEl` and its `ownerDocument`, not the main `document`. Record the results here.

- [x] 5.1 Migration: record the SHA-256 of `data.json` and its `settingsVersion` (1) and `chatSettings.defaultChatModel`; reload. Verify the hash is unchanged after load, then `eval` `settingsStore.save('runtime')` (no value change). Verify `data.json` holds `settingsVersion` 2, a top-level `defaultChatModel` with the old value, and no `defaultChatModel` in `chatSettings`, with everything else unchanged (`jq` comparison)
- [x] 5.2 Section order and contents: open the tab (`app.setting.open(); app.setting.openTabById('copilot-agents')`), read the heading texts and the setting names under each heading from `activeTab.containerEl`. Verify the order "Copilot CLI", "Chat", "Editor actions" and the contents from design.md. Take a `dev:screenshot` of the settings window if the CLI can capture it; otherwise note that it can't
- [x] 5.3 Button styles: from the DOM, list the buttons with `mod-cta` and `mod-warning`. Verify only Reconnect has `mod-cta` (with the override on), every Delete has `mod-warning`, and Browse, Retry and Add action have neither
- [x] 5.4 Both default models: read the selected values of "Default chat model" and "Default action model" from the DOM and compare them with `settingsStore`. Then run `eval` `app.workspace.getLeavesOfType('copilot-chat')[0].view.createNewThread()` and verify the new conversation's model is the chat default. Check the action model through the baseline test (running an action costs a premium request); note this here
- [x] 5.5 Retry: click Retry through `eval` in the settings window, and read the button text, the `disabled` state and the description right away and after the load ends. Verify "Loading…" and disabled while loading, then "Loaded N models." with N equal to `availableModels.length`, and Retry enabled again
- [x] 5.6 Path texts: read the path field's description on this Mac. Verify it mentions `/opt/homebrew/bin/copilot`, `which copilot` and ⌘⇧G
- [x] 5.7 Confirmation dialogs: click Delete on an action through `eval` in the settings window, check that a modal opens (`.modal-container` in the settings document or the main document; note which), and that its confirm button has `mod-warning`; click Cancel through `eval`. Verify the action is still listed and the hash of `data.json` is unchanged. Do the same with "Restore default actions" and Cancel
  - Run 2026-11-29 through the Obsidian CLI, vault `data-engineering-wiki-main` (confirmed with `app.vault.getName()`). Settings open in their own window, so the tab was read through `app.setting.activeTab.containerEl`.
    - 5.1: `data.json` at version 1, with `chatSettings.defaultChatModel` "auto" and 6 conversations. The hash `231fa43e…` was the same before and after `plugin:reload`, and the store had `chatSession.defaultChatModel` "auto" with no issue. After `save('runtime')`: `settingsVersion` 2, top-level `defaultChatModel` "auto", none in `chatSettings`. `jq` shows everything else unchanged. **Passed.**
    - 5.2: the headings are "Copilot CLI" (Use custom CLI path, Model catalog; the path field and Reconnect are hidden because the override is off), "Chat" (Default chat model) and "Editor actions" (Default action model, Actions, 8 action blocks, Add action and Restore). **Passed.** No `dev:screenshot`: the CLI captures the main window, not the settings window.
    - 5.3: first run **failed**. Delete and Restore had `mod-destructive mod-cta`: Obsidian 1.13 deprecated `setWarning()` and renders it as a filled call-to-action button. Fixed with `styleDestructive()` (`setDestructive()`, falling back to `setWarning()` before 1.13; ADR 0014 and design.md updated, plus `tests/button-styles.test.cjs`). After the rebuild: Reconnect `mod-cta` (the only one), Delete ×8 and Restore `mod-destructive` (red text on a faint red background), Browse, Retry and Add action with no class. **Passed.**
    - 5.4: "Default chat model" and "Default action model" in the DOM both show "auto", the same as the store. `createNewThread()` through `eval` created a conversation with model "auto", the chat default. The action model is covered by `settings-tab.test.cjs` ("an action without its own model uses Default action model"); running an action costs a premium request. **Passed.**
    - 5.5: Retry clicked through `eval`. During the load: "Loading models…", the button "Loading…" and disabled. After it: "Loaded 17 models.", Retry enabled, `availableModels.length` 17. **Passed.**
    - 5.6: the path description on this Mac names `/opt/homebrew/bin/copilot`, `which copilot` and ⌘⇧G. **Passed.**
    - 5.7: Delete and Restore each open their dialog **in the settings window**, with the right title and text, Cancel with no class, and the confirm button `mod-destructive mod-cta`. Cancel left the actions (8, the first "General help") and the `data.json` hash (`f9680a1c…`) unchanged, and no dialog stays open. **Passed.**
    - Seen in `dev:errors` (04:28, before this build was loaded): the chat's Insert button threw `Cannot read properties of undefined (reading 'getCursor')` in `insertIntoDocument`. This is not related to this change (`chatView.ts` only changed where it reads the chat model). It is added to `docs/known-gaps.md` as a new gap.
- [x] 5.8 (human) In the settings tab: change "Default chat model" and start a new conversation, check that the conversation uses it; change "Default action model" and run an action, check that the action uses it. In Browse, press ⌘⇧G, type `/opt/homebrew/bin` and pick `copilot`; check the path field. Delete one action and confirm; then click "Restore default actions" and confirm, and check that the built-ins are back with their original prompts and your own actions are kept. Look at the button colours and the texts, and tell the agent what you saw. The agent records it here and checks `data.json`
  - Run 2026-11-29, with the human:
    - Step 1: "Default chat model" set to `claude-sonnet-5.5`, and a new conversation uses it (`data.json`: last conversation `claude-sonnet-5.5`, top-level `defaultChatModel`, `settingsVersion` 2). **Passed.**
    - Step 2: "Default action model" set to `gpt-5.6-luna`, then an action without its own model was run. A temporary probe on `copilotClient.createSession` (through `eval`, gone after the next reload) recorded the session's model as `gpt-5.6-luna`, not the chat's model. **Passed.** Timings: created 0.3 s, first output 70.5 s, idle 70.6 s. Nothing in the UI shows the model.
    - Step 3: Browse with ⌘⇧G to `/opt/homebrew/bin`; `data.json` holds `cliPathOverride` true and `cliPath` `/opt/homebrew/bin/copilot`. **Passed.**
    - Step 4: "General help" deleted after confirming, and saved. It came back at the end of the list on the next load (F17, known). **Passed.**
    - Reported by the human and added to `docs/known-gaps.md` as open gaps: actions are very slow (with the timings above); a running action doesn't show its model; a chat reply and an action seem to block each other.
    - Step 5: "Restore default actions" showed its confirmation dialog, and the human confirmed. `data.json` holds the 8 built-in actions first, in default order, each equal to its `BUILT_IN_ACTIONS` definition. There were no custom actions at that point. `dev:errors` is clean. **Passed.**
    - Step 6: the human looked over the button colours and the texts. **Passed.**

## Verify log

- 2026-11-29, first pass: 2 warnings, both fixed. design.md's `SettingsTabContext` snippet was outdated: it now shows `SettingsAccess<TabSettings>` and `confirm()`. The scenario "Add a custom action" (restated in the MODIFIED requirement) had no test of the tab's "Add action": one was added in `tests/settings-tab.test.cjs` (180 tests).
- Second pass: no issues, and no check skipped. Specs synced (plugin-settings: 3 modified, 2 added; chat-session: 1 modified; editor-actions: 2 modified, 1 added; runtime-connection: 1 modified, 1 added), and `openspec validate --specs --strict` passes. ADR 0014 set to Accepted. `docs/known-gaps.md` updated (F16 fixed, change events partly fixed, 4 new open gaps). The `docs/product-spec.md` capability table is unchanged and still accurate.

## Workflow follow-up

- Run `openspec validate plugin-settings-tab --strict` and the verify workflow; fix findings and verify again.
- At archive: set ADR 0014 to Accepted (agreed by the human) and its row in `docs/adr/README.md`; check the capability table in `docs/product-spec.md`.
- Archive once verify reports no critical issues and no open warnings.
