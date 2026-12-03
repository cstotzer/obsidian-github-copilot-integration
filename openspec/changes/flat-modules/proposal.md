# Proposal

## Why

ADR 0011 moves existing code into `src/core/`, `src/adapters/` and `src/ui/` as each change touches it. That worked for the logic, but not for the entry files, because each change also added its wiring there. On `release/1.5` at `0e2103a`, `src/main.ts` has 1110 lines and still holds the whole editor-action flow (the action modal, inline edit, `executeAction` with 186 lines, `processText`), and six flat modules sit directly in `src/`: the four CodeMirror files of the editor actions (598 lines, untouched since the fork), `sessionPolicy.ts` and `chatTypes.ts`. `eslint.config.mjs` leaves `src/main.ts` and the flat modules unrestricted, so none of this code is checked by the architecture lint. This change moves them into ADR 0011's folders, so that only `src/main.ts` and `src/chatView.ts` stay at the top; the next change, `chat-view-split`, moves the chat view and adds a lint guard for files directly in `src/`.

## What Changes

A refactor with no change in behaviour, user-visible text, setting, notice or log line.

- Move the editor-action flow out of `src/main.ts` into one plain class `EditorActions` in `src/ui/editor/editor-actions.ts`. It owns the state the flow keeps today (the list of running actions, the Escape handler, the pending diff review and the open inline-edit popup) and works through a narrow `EditorActionsHost` instead of the plugin. `main.ts` creates it, registers the action palette, the inline-edit command and the per-action commands on top of it, and calls its `abortAll(reason)` from `onRuntimeLost` and `onunload`. `CopilotPlugin.executeAction` stays as a one-line delegate.
- Move `CopilotActionModal` from `src/main.ts` to `src/ui/editor/action-modal.ts`.
- Move the four CodeMirror files to `src/ui/editor/` under kebab-case names: `inline-edit-popup.ts`, `inline-diff-view.ts`, `spinner-plugin.ts`, `request-position-tracker.ts`.
- Move the pure parts of the flow to `src/core/actions/run.ts`, each tested with fakes: the text appended after the selection (today's `processText`), the inline-edit action with its fixed system prompt, the prompt followed by the selection, and the command id of an action.
- Move `src/sessionPolicy.ts` to `src/adapters/node/workspace-directory.ts` (`getWorkspaceDirectory` and `PLUGIN_ID`); rename `tests/session-policy.test.cjs` to match.
- Delete `src/chatTypes.ts`: `VIEW_TYPE_COPILOT_CHAT` is defined in `src/chatView.ts`, which takes the chat types from `src/core/chat/types.ts` directly.
- Before any code moves, add tests for the editor-actions requirements the move touches that have none yet (replace mode, the streaming preview, the tracked range, inline edit, the per-action commands, the four log lines without a test).
- Update `docs/architecture.md`.

"Send to Copilot Chat" (`sendSelectionToChat`) and the `editor-menu` handler stay in `main.ts`: they reach the chat view and move with `chat-view-split`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is a refactor: no requirement of `editor-actions` (the flow and the CodeMirror files) or `chat-session` (`chatTypes.ts`) changes, so the change sets `skip_specs: true`, as `enforce-architecture-and-ci` did. It adds or changes no settings (plugin-settings). It adds or changes no log output (diagnostics-logging): the five `editor-actions` log lines move to `src/ui/editor/editor-actions.ts` with the same level, source and text.

## Out of scope

- `src/chatView.ts` beyond its `chatTypes` imports and the `VIEW_TYPE_COPILOT_CHAT` constant (`chat-view-split`).
- `sendSelectionToChat` and the editor menu (`chat-view-split`).
- Any change in behaviour, user-visible text, setting, notice or log line.
- New editor-action features.
- The lint guard for files directly in `src/` (`chat-view-split`), a size cap per file, and shrinking `onload`.

## Known gaps

- Fixed: none.
- Partly fixed: none.
- Found (not fixed, for the register): append mode strips the first occurrence of the selected text from anywhere in the reply (`processText`: `cleanText.replace(selectedText, '')`), so a reply that quotes the selection loses that quote. Behaviour stays as it is; `core/actions/run.ts` keeps it and its test pins it.
- Found: the per-action commands are registered once at load, so an action added or renamed in the settings tab gets its command only after Obsidian restarts or the plugin reloads. Behaviour stays as it is.

## Impact

- Code: `src/main.ts`; new `src/ui/editor/` (six files) and `src/core/actions/run.ts`; `src/adapters/node/workspace-directory.ts` (moved) and `src/adapters/node/cli-launch.ts` (import); `src/chatView.ts` (imports and the constant); `src/chatTypes.ts` and `src/sessionPolicy.ts` removed.
- Tests: the mocks of every test that loads `main.ts` or `chatView.ts`; the action fixture in `tests/chat-turns.test.cjs`; `tests/session-policy.test.cjs` renamed; `tests/architecture-rules.test.cjs` (stale comment, one case for `src/ui/editor/`); the eight integration tests that load `sessionPolicy.ts`.
- Docs: `docs/architecture.md`. No ADR. No AGENTS.md change.
- Dependencies: none added or removed.
