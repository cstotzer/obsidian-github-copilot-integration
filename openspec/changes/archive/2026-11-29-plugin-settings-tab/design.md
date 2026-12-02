# Design

## Context

See proposal.md (Why). Today:

- **The tab.** `CopilotSettingTab` in `src/main.ts` is one `display()` method, with this layout:
  - "Copilot CLI path" heading, then the override toggle, the path field with Browse, and "Apply & reconnect".
  - "Model catalog" with Retry, then "Default model" (no heading).
  - "Actions" heading and one block per action.
  - "+ Add action".
  - It reads and saves through `settingsStore` (runtime and actions sections), since `plugin-settings-store`.
- **Model catalog.** `addModelDropdown()` builds model dropdowns from `plugin.availableModels` and keeps a saved value that the catalog doesn't contain. Retry calls `plugin.fetchModels()`: success redraws the whole tab, failure shows a notice. Opening the tab with an empty catalog and a client starts the same load in the background.
- **Stored data.** The data sections are `runtime`, `actions` and `chat` (ADR 0012), and `SETTINGS_VERSION` is 1 (ADR 0013). `defaultChatModel` is a field of the `chat` section, stored under `chatSettings`. The chat view reads it in `createNewThread()` and `updateModelSelectValue()`.
- **Button styles.** `setCta()` on Reconnect and "+ Add action". Delete uses the plugin class `copilot-action-delete` (red text).
- **The settings window.** In this Obsidian version, Settings opens in its own window. Elements have to be created in the tab's own document (lesson from `plugin-settings-store`, task 4.9).

## Goals / Non-Goals

**Goals:**
- The structure of ADR 0014 (Proposed): sections per capability, ordered in core, rendered in `src/ui/settings/`. `npm run lint` keeps `ui/` away from the SDK and the adapters.
- Both default models visible and stored as plugin options, with a tested migration.
- Every touched requirement tested before the code changes, and again afterwards.

**Non-Goals:**
- Changing values, defaults or validation of any setting.
- Live re-render of the tab on change events. The tab still redraws after structural changes, as today.
- Hiding a section today. Only the hook is added; no capability needs it yet. Decided with the human: there is no spec requirement for hiding now. The first capability that hides its section adds it.

## Decisions

### Folders and modules

| Path | Contents | Imports |
|---|---|---|
| `src/core/settings/tab-sections.ts` | `TabSectionInfo { id, heading, order }`, `orderTabSections(sections, applies)`: sorted by order then id, without the ones that don't apply | nothing |
| `src/core/runtime/settings.ts` | adds `runtimeTabSection` (`runtime-connection`, "Copilot CLI", 100) | as before |
| `src/core/chat-session/settings.ts` | new data section `chatSessionSection` (`defaultChatModel`) and `chatSessionTabSection` (`chat-session`, "Chat", 200) | `../settings/section`, `../settings/tab-sections` |
| `src/core/actions/settings.ts` | adds `actionsTabSection` (`editor-actions`, "Editor actions", 300) | as before |
| `src/core/actions/actions.ts` | adds `restoreBuiltInActions(actions)`: the built-ins as fresh copies in default order, then every action whose name is not a built-in name, in its order (a pure function) | as before |
| `src/core/chat/types.ts`, `settings.ts` | `ChatData` loses `defaultChatModel` | as before |
| `src/core/settings/migrations.ts` | `SETTINGS_VERSION = 2`, step `1 → 2` | as before |
| `src/ui/settings/settings-tab.ts` | `CopilotSettingTab` (the shell): sorts and renders the registered sections, holds the catalog state | `obsidian`, `../../core/settings/tab-sections` |
| `src/ui/settings/context.ts` | `SettingsTabContext`, `SettingsTabSection` interfaces | `obsidian` (types), core types |
| `src/ui/settings/model-dropdown.ts` | `addModelDropdown()` (moved from `main.ts`) | `obsidian` |
| `src/ui/settings/runtime-section.ts` | Copilot CLI section, including `getPickedFilePath()` (moved from `main.ts`) and the path texts per platform | `obsidian`, core |
| `src/ui/settings/chat-section.ts` | Chat section | `obsidian`, core |
| `src/ui/settings/actions-section.ts` | Editor actions section | `obsidian`, core |
| `src/ui/settings/confirm-modal.ts` | `confirmDialog(app, { title, message, confirmText }) → Promise<boolean>`: an Obsidian `Modal` with Cancel (default) and a confirm button (destructive, call to action). Escape or closing counts as Cancel | `obsidian` |
| `src/ui/settings/button-styles.ts` | `styleDestructive(button)`: `setDestructive()`, or `setWarning()` before Obsidian 1.13 | `obsidian` (types) |

`main.ts` registers the data section `chatSession`, builds the `SettingsTabContext` and passes the three tab sections to `CopilotSettingTab`. ESLint already has a block for `src/ui/**`, so the new folder is covered without config changes.

### Section registration and order

This follows ADR 0014.

```ts
// core
export interface TabSectionInfo { id: string; heading: string; order: number }
export function orderTabSections<T extends { info: TabSectionInfo }>(sections: T[], applies: (s: T) => boolean): T[];

// ui
export interface SettingsTabSection {
  info: TabSectionInfo;
  applies?(context: SettingsTabContext): boolean;   // default: true
  render(containerEl: HTMLElement, context: SettingsTabContext, tab: SettingsTabShell): void;
}
export interface SettingsTabContext {
  store: SettingsAccess<TabSettings>;        // get/save of the runtime, chatSession and actions sections
  platform: string;                          // process.platform, for the path texts; injectable in tests
  models(): readonly { id: string; name: string }[];  // the current catalog
  hasConnection(): boolean;
  loadCatalog(): Promise<number>;            // plugin.fetchModels(), resolves to the model count
  reconnect(): Promise<void>;                // plugin.initializeCopilotClient()
  confirm(options: ConfirmOptions): Promise<boolean>;  // confirmDialog(); stubbed in tests
}
// SettingsAccess<V> (core/settings/store.ts) is the read-and-save part of SettingsStore. A store of all
// sections is not assignable to SettingsStore<TabSettings>, because SettingsStore has private fields.
```

`display()` empties the container. Then for each section in `orderTabSections(...)` it adds a heading `Setting` (`setHeading()`) and calls `render()`.

| Order | Id | Heading | Contents |
|---|---|---|---|
| 100 | `runtime-connection` | Copilot CLI | Use custom CLI path; Path to Copilot executable (+ Browse); Reconnect (only while the override is on, as today); Model catalog (+ Retry) |
| 200 | `chat-session` | Chat | Default chat model |
| 300 | `editor-actions` | Editor actions | Default action model; Actions (one block per action); Add action and Restore default actions |

### Texts

Names stay where they are already clear, which keeps the spec deltas small. Descriptions change.

| Setting | Name | Description |
|---|---|---|
| Override toggle | Use custom CLI path | Start the Copilot CLI from the path below instead of searching for it. Turn this on if the plugin can't find the CLI. |
| Path, macOS | Path to Copilot executable | Full path to the `copilot` file, for example /opt/homebrew/bin/copilot. Run `which copilot` in Terminal to find it. /opt is hidden in Finder: in the Browse dialog, press ⌘⇧G and type the folder, for example /opt/homebrew/bin. |
| Path, Windows | Path to Copilot executable | Full path to copilot.cmd or copilot.exe, for example C:\Users\you\AppData\Roaming\npm\copilot.cmd. Run `where copilot` in a terminal to find it. |
| Path, Linux | Path to Copilot executable | Full path to the `copilot` file, for example /home/you/.local/bin/copilot. Run `which copilot` in a terminal to find it. |
| Reconnect | Reconnect | Restart the Copilot connection with the path above. Replies that are still running are stopped. |
| Catalog | Model catalog | State text, see Retry states. |
| Chat model | Default chat model | Model for new conversations. A conversation keeps its model; change it in the chat's model picker. |
| Action model | Default action model | Model for actions that don't set their own, and the starting model of inline edit. |
| Actions heading | Actions | Each action is in the action palette and is also a command. The system prompt tells the model how to behave; the prompt says what to do with the selected text. New or renamed actions appear as commands after Obsidian restarts. |
| Per action | Name, Icon, Replace selection, Model, System prompt, Prompt | Replace selection: "On: the result replaces the selected text. Off: it is added after the selection." Model: "Use default action model" (first option), plus the catalog. |
| Add | Add action | — |
| Restore | Restore default actions | Button text. Dialog: title "Restore default actions?", message "The built-in actions get their original names, prompts and settings back, and deleted built-in actions come back. An action of your own that has a built-in action's name is reset too. Your other actions are kept.", confirm "Restore" |
| Delete dialog | — | Title "Delete action?", message "Delete the action “<name>”? Its prompts are removed and this can't be undone.", confirm "Delete" |

The texts per platform are chosen from `context.platform` (`win32`, `darwin`, everything else is treated as Linux). The last sentence of the actions text is help text only, not part of any spec. It describes F17 as it is. Removing it is noted on the F17 row of `docs/known-gaps.md`.

### The two default models and the migration

- **New data section** `chatSession`: key `defaultChatModel`, a non-empty string, default `auto` (the same rule as today, now at the top level).
- **The `chat` data section** drops the field. Its read no longer sets it, and an old value inside `chatSettings` is removed by the migration.
- **Step `1 → 2`** in `migrations.ts`, a pure function:

  ```ts
  (data) => {
    const result = { ...data, settingsVersion: 2 };
    const chat = data.chatSettings;
    if (isRecord(chat) && 'defaultChatModel' in chat) {
      const { defaultChatModel, ...rest } = chat;
      result.chatSettings = rest;
      if (!('defaultChatModel' in data)) result.defaultChatModel = defaultChatModel;
    }
    return result;
  }
  ```

  - The value moves as it is. The `chatSession` section validates it afterwards: invalid falls back to `auto`, as before.
  - A top-level `defaultChatModel` already in the file wins. That only happens if something else wrote it, and nothing overwrites it.
  - A file without the old key only gets the new version.
- **Newer versions** (3 and up) stay read-only (ADR 0013, unchanged).
- **Downgrade.** `1.5.0-rc.2` (version 1) opens version-2 data read-only with its notice, so nothing is lost. Versions from before settings versions ignore the version and fall back to `auto` for the chat model.
- **Chat view.** `createNewThread()` and `updateModelSelectValue()` read `store.get('chatSession').defaultChatModel` at the time of the call, so a change applies to the next new conversation without a restart.

### Button-style rule

This follows ADR 0014.

| Button | Style |
|---|---|
| Reconnect | call to action (`setCta()`), the only one in the tab today |
| Delete (per action) | warning: `setDestructive()` (`setWarning()` only before Obsidian 1.13, see below), asks for confirmation; the class `copilot-action-delete` and its CSS are removed |
| Restore default actions | warning, asks for confirmation |
| Confirm button in a dialog | destructive and call to action (the dialog's primary action); Cancel is default |

Found in check 5.3: Obsidian 1.13 deprecated `setWarning()`, which there renders as `mod-destructive mod-cta`, a filled call-to-action button. `styleDestructive()` (`src/ui/settings/button-styles.ts`) uses `setDestructive()` and falls back to `setWarning()` on older versions (`minAppVersion` is 0.16.3).
| Browse, Retry, Add action | default |

### Confirmation, Delete and Restore

- **Delete:** `confirm()` with the action's name. On confirm, the shell removes the action from `store.get('actions').actions`, saves the `actions` section and redraws. On cancel, nothing changes.
- **Restore:** `confirm()`. On confirm:
  - `actions.actions = restoreBuiltInActions(actions.actions)`, in place on the section value
  - save, then redraw
  - the change event lists `actions`, so the action palette sees the new list at once; commands follow F17 (after a restart)
- **Which window:** Obsidian's `Modal` opens in the active window. With Settings in its own window, that should be the settings window; manual check 5.7 verifies it. If it opens behind, the dialog is created with the tab's `ownerDocument`.
- **Rationale:** a name match decides what counts as built-in, the same rule the load uses (F17, "built-in actions added by an update"). So a renamed built-in stays as the user's own action, and the original comes back next to it.

### Retry states

The shell holds `catalog: { state: 'idle' | 'loading' | 'loaded' | 'failed'; count?: number; error?: string }`, so the state survives the full redraw. Retry and the background load on open use the same path, `reloadCatalog()`:

1. If the state is `loading`, return (no second load).
2. Set `loading`. The Retry button shows "Loading…" and is disabled, and the description says "Loading models…". This changes the button in place, without a redraw.
3. `await context.loadCatalog()`. On success: `loaded` with the count. On failure: `failed` with the message, plus the existing notice "Copilot could not load models: <error>".
4. Redraw the tab. The dropdowns get the new catalog, the chat views are updated by `fetchModels()` as today, and the description reads "Loaded 17 models." or "Could not load models: <error>". Retry is enabled again.

| State | Description of "Model catalog" | Retry |
|---|---|---|
| `idle`, models present | "17 models available." | enabled |
| `idle`, no models | "No models loaded. Click Retry after the connection is up." | enabled |
| `loading` | "Loading models…" | "Loading…", disabled |
| `loaded` | "Loaded 17 models." | enabled |
| `failed` | "Could not load models: <error>" | enabled |

### Hidden sections

`applies?(context)` defaults to true, and `orderTabSections()` drops a section for which it returns false. No section implements it in this change. The unit test uses a test section.

### Test plan

1. **Baseline first,** against today's `CopilotSettingTab` in `main.ts`, in `tests/settings-tab-baseline.test.cjs` with the `Setting` stub from `settings-baseline.test.cjs`. It records `setCta`/`setWarning`/`setHeading`, the button texts, the dropdown options and the descriptions. Covered requirements:
   - runtime-connection, Retry:
     - success: the dropdowns list the models and the tab redraws
     - failure: a notice with the error
     - an empty catalog with a connection loads in the background on open
   - runtime-connection, override: the path field is hidden while the override is off; Browse puts the picked path into `cliPath` and saves (with a fake document and `getPickedFilePath`).
   - editor-actions, default model: the field lists the catalog; a saved model not in the catalog is selected; a change is saved and used by an action without a model; the action model field offers the "use default" option.
   - chat-session: a new conversation uses the saved chat default model (already in `settings-baseline.test.cjs`).
   - plugin-settings: each change in the tab is saved right away (already in `settings-baseline.test.cjs`).

   Assertions that the MODIFIED requirements change are called out in the test. Those are the labels "Default model" and "Use default model", and Retry's result text. They are updated in the same task that changes the behaviour. All other assertions stay.
2. **Unit tests (core):**
   - `tests/settings-migrations.test.cjs`, step `1 → 2`:
     - a version-1 file with `chatSettings.defaultChatModel` moves it and keeps everything else
     - a version-1 file without the key only gets the version
     - a top-level `defaultChatModel` already present wins
     - a version-0 file goes through both steps
     - an invalid moved value falls back to `auto` through the section
   - `tests/settings-store.test.cjs`: a file of version 3 stays read-only.
   - `tests/settings-tab-sections.test.cjs`: ordering by order then id, hidden sections left out, and the three real sections in the order 100/200/300.
   - `tests/actions-restore.test.cjs`, `restoreBuiltInActions`:
     - edited built-ins reset, deleted built-ins back, built-ins first in default order
     - custom actions kept in order and unchanged, including unknown fields
     - a renamed built-in kept as custom
     - a custom action with a built-in's name reset to the built-in
     - no shared objects with `BUILT_IN_ACTIONS`
     - an empty list gives the built-ins
   - `tests/settings-sections.test.cjs`: the `chatSession` section, and the `chat` section without `defaultChatModel`.
3. **After the change (UI, with the stub):**
   - Headings in order, and each setting under the right heading.
   - Button styles: exactly one call to action (Reconnect, only while the override is on); Delete and Restore with warning; others default.
   - Delete and Restore, with a stubbed `confirm()`: confirm removes or restores and saves; cancel changes nothing and writes nothing.
   - Retry: loading state and disabled; a second click starts nothing; success description with the count; failure description and notice.
   - The path description per platform (`darwin`, `win32`, `linux`).
   - F16: the chat uses "Default chat model", actions use "Default action model", and changing one doesn't change the other.
4. **Manual checks** through the Obsidian CLI, in tasks.md.

## Risks / Trade-offs

- **[Users who set "Default model" expecting it to apply to the chat now see two fields]** → That is the decision (F16). The texts say what each applies to. The chat model's value is carried over, so nothing a user set is lost.
- **[The full redraw after Retry loses focus in a text field]** → Same as today. Retry is a deliberate click, not something that happens while typing.
- **[Headings and texts live partly in core (`TabSectionInfo.heading`)]** → The heading is part of the section's identity and its order. The longer texts stay in `ui/`.
- **[A version-2 file opened by `1.5.0-rc.2` is read-only for that session]** → That is the intended protection (ADR 0013), and testers on BRAT update forward.
- **[The actions text mentions that new commands need a restart (F17)]** → It describes current behaviour honestly. F17 removes the sentence when it fixes this.

## Migration Plan

The first save after the update writes `settingsVersion: 2`, the top-level `defaultChatModel`, and `chatSettings` without it. Rollback: revert the change. A file already at version 2 then opens read-only in the reverted version, so revert together with restoring a version-1 `data.json` if needed.

## Open Questions

None. Decided with the human:
- ADR 0014 is set to Accepted when this change is archived.
- No hiding requirement now (see Non-Goals).
- The restart hint stays as help text (see Texts).
- Reconnect keeps its place under the path field. Where it goes is decided in runtime-connection 4a, together with making it visible when the override is off (F9).
