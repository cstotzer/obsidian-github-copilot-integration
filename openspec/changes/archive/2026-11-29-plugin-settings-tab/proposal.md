# Proposal

## Why

The settings tab is the one inherited from the original plugin, kept as it was by `plugin-settings-store`. FR-15 asks for one section per capability, hidden when it doesn't apply. The tab is one long list instead: a "Copilot CLI path" heading, then the model catalog, then "Default model", then the actions. Other problems:

- **F16: two default models, one hidden.** "Default model" (`defaultModel`) only applies to editor actions and inline edit. The chat uses `defaultChatModel` (default `auto`), which is stored with the chat data and has no field in the tab. Users who set "Default model" expect it to apply to the chat, and it doesn't. Decision B: keep two settings and show both, each named for what it applies to.
- **Texts.** Several descriptions don't say what a setting does or when it applies. The path field shows only Windows examples on every platform.

The manual checks of `plugin-settings-store` in the dev vault found three more problems. They were left out of that change to keep it behaviour-neutral:

1. **Browse on macOS.** The file picker opens, but `/opt` (for example a Homebrew CLI in `/opt/homebrew/bin`) is hidden in Finder. The macOS file dialog can still reach it with ⌘⇧G ("Go to Folder"), or with ⌘⇧. to show hidden folders. The plugin can't change the dialog, so the path field's description needs a hint.
2. **Inconsistent button styles.** Reconnect and "+ Add action" use Obsidian's call-to-action style (purple). Every other button uses the default style (grey), and Delete is red text from a plugin class. This came with the original tab, with no rule behind it.
3. **Retry gives no feedback.** On success the tab only redraws, as the `runtime-connection` spec says today. You can't tell whether Retry ran, is still running, or how many models arrived.

During the review of this proposal, the human added two more requests:

4. **No way back to the built-in actions.** Once a built-in action is edited, its original prompt is gone, and a user has to copy it from the source. Decided: "Restore default actions" resets the built-ins and keeps custom actions.
5. **Delete has no confirmation.** One click removes an action with its prompts, and there is no undo. The new restore button needs a confirmation for the same reason.

## What Changes

- **A tab shell with one section per capability, in a fixed order.**
  - Each capability defines its tab section: an id, a heading, an order and an optional "applies" check. It registers the section in `main.ts`, the same way data sections are registered (ADR 0012).
  - The order (core) and the rendering (`src/ui/settings/`) are separate. The order is Copilot CLI (`runtime-connection`), Chat (`chat-session`), Editor actions (`editor-actions`), each with a heading.
  - A section can be hidden when it doesn't apply. No section hides today; this is the hook for later capabilities.
- **Two visible default models (F16).**
  - "Default chat model" in the Chat section: model for new conversations.
  - "Default action model" in the Editor actions section: for actions without their own model, and inline edit. This is today's "Default model".
  - Both list the connection's model catalog. The defaults stay `auto`.
- **A settings migration from version 1 to 2.** `defaultChatModel` moves out of the stored chat data into the plugin options (top-level key `defaultChatModel`), keeping its value. Files from a newer version stay read-only, as before (ADR 0013).
- **Rewritten names and descriptions.**
  - Each says what the setting does and when it applies.
  - The path field's description depends on the platform, and includes the macOS ⌘⇧G hint.
  - No new settings.
- **One button-style rule for the tab.**
  - At most one call-to-action button per section, only for the button that applies changes (Reconnect).
  - Buttons that delete or discard something use Obsidian's warning style and ask for confirmation in a dialog (Delete, Restore default actions).
  - Every other button uses the default style (Browse, Retry, Add action).
- **Restore default actions.** After the user confirms, it does three things:
  - every built-in action gets its original text back, and deleted built-ins come back, first in the default order
  - custom actions follow, unchanged; an action counts as built-in when its name matches
  - the result is saved
- **Delete asks for confirmation** in a dialog that names the action.
- **Retry feedback.**
  - While the catalog loads, Retry shows that it is running and can't be clicked again.
  - Afterwards, the Model catalog description reports the result with the number of models. A failure still shows the existing notice.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-settings`:
  - ADDED: the tab has one section per capability, in a fixed order.
  - ADDED: one button-style rule, including a confirmation for buttons that delete or discard something.
  - MODIFIED: the settings version is now 2, with a migration step that moves the chat default model.
  - MODIFIED: the chat-option validation no longer lists the chat default model, which is now a plugin option.
- `chat-session`: MODIFIED "A new conversation starts with the chat default model". It is a visible setting, "Default chat model", stored as a plugin option.
- `editor-actions`:
  - MODIFIED "The default model applies to actions without their own model". The label becomes "Default action model", and an action's model field offers "Use default action model".
  - MODIFIED "The user adds, edits and deletes actions in the settings tab": Delete asks for confirmation.
  - ADDED "The user restores the built-in actions".
- `runtime-connection`:
  - MODIFIED "The model catalog can be retried from the settings tab": the running state and the reported result.
  - MODIFIED "The CLI path override replaces discovery": the path field's description per platform, with the macOS hint.

**Settings and log output:**
- *plugin-settings:* no setting is added or removed. `defaultChatModel` becomes visible and moves to the top level of `data.json`, and `settingsVersion` becomes 2.
- *diagnostics-logging:* no change to log output.

**Known gaps (`docs/known-gaps.md`):**
- Fixes the rest of F16 (both default models visible).
- Fixes the tab part of the change-events row (one section per capability). Its last open part, applying the CLI path without Reconnect, stays with runtime-connection 4a.
- Adds gaps found during the manual checks, all open:
  - the chat's Insert can throw in `insertIntoDocument` (chat-controls)
  - a chat reply and an editor action seem to block each other (chat-session, editor-actions)
  - a running action doesn't show its model, and actions are very slow: about 70 s to the first output in one measurement (editor-actions)

  The F17 notes were already in the register.

## Out of scope

- Showing Reconnect when the path override is off (F9, runtime-connection 4a).
- Logging settings. `diagnostics-logging` adds its own section with this mechanism.
- Applying a new CLI path without Reconnect.
- Deleted built-in actions coming back on the next load, and action commands that need a reload (F17). Restoring on request is in scope; the automatic return on load is not.
- Any other behaviour change in the settings themselves (values, defaults, validation).
- Moving `autoIncludeContext` (vault-context) or the conversations out of the chat data.

## Impact

- **New:**
  - `src/core/settings/tab-sections.ts`: section metadata, order, filtering of hidden sections.
  - `src/core/chat-session/settings.ts`: the `chatSession` data section with `defaultChatModel`.
  - `src/ui/settings/`: the tab shell, one module per section, and a confirmation dialog.
  - `restoreBuiltInActions()` in `src/core/actions/actions.ts`.
  - ADR 0014 (Proposed): settings tab sections and the button-style rule.
- **Changed:**
  - `src/core/settings/migrations.ts`: `SETTINGS_VERSION` 2, step `1 → 2`.
  - `src/core/chat/`: the chat data loses `defaultChatModel`.
  - `src/main.ts`: the tab moves out; sections are registered here.
  - `src/chatView.ts`: reads the chat default model from the new section.
  - `styles.css`: the custom delete style is dropped.
  - Tests, `docs/architecture.md`, `AGENTS.md`.
- **Downgrade:** a plugin version that writes settings version 1 (`1.5.0-rc.2`) opens version-2 data read-only and shows its notice (ADR 0013). Versions from before settings versions ignore the version, and fall back to `auto` for the chat default model.
