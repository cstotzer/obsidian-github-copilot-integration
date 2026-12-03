# Proposal

## Why

ADR 0011 moves existing code into `src/core/`, `src/adapters/` and `src/ui/` as each change touches it. That worked for the logic, but not for the entry files, because each change also added its wiring there. After `flat-modules` (PR #39, `release/1.5` at `6f73e09`), `src/` holds only `adapters/`, `core/`, `ui/`, `chatView.ts` (1352 lines) and `main.ts` (825 lines). `chatView.ts` imports the whole `CopilotPlugin` type from `./main` and reads about 20 plugin members; `main.ts` still holds the chat views' registry (the per-view loops, open, toggle) and the "Send to Copilot Chat" menu; and `eslint.config.mjs` leaves `src/main.ts` and the flat modules in `src/` unrestricted, so none of this is checked by the architecture lint. The `/` menu and `@` mentions touch the chat view next; with this change and `chat-view-split` done, they extend small modules under the lint rules instead of the big file.

## What Changes

A refactor with no change in behaviour, user-visible text, setting, notice or log line.

- Add a narrow `ChatViewHost` interface in `src/ui/chat/chat-view-host.ts`: only what the view uses, named for the view and typed with core types only. Everything that can change after the view is built is read through a function per call (chat data, conversation store calls, runtime, active-note port, model catalog, vault tools), with loggers per source (`log(source)`), the two settings reads (`chatSession()`, `onVaultToolsChange(listener)`), `canReadNote` and the fan-outs `messagesRemoved`, `refreshChatTitles`, `deleteConversation`, `reportConversationSaveFailure`. `main.ts` builds it in one place from closures over the plugin (`chatViewHost()`). The view takes a `ChatViewHost` in a field `host` instead of `CopilotPlugin`, never sees the plugin object and no longer imports `./main`.
- Move `src/chatView.ts` to `src/ui/chat/chat-view.ts` (a `git mv` commit of its own), under the `ui` lint rules.
- Move the chat views registry out of `main.ts` into `src/ui/chat/chat-views.ts` (`ChatViews`): listing the views, the active-else-first lookup, open and toggle, and the per-view loops (delete, messages removed, titles, runtime loss, session reset, model selectors, verbose toggle, the retention hooks). `main.ts` keeps one lazily built instance and the one-line delegates the host needs.
- Move "Send to Copilot Chat" (the `editor-menu` handler) and `sendSelectionToChat` into `src/ui/chat/send-selection.ts`, built on the registry. `main.ts` keeps one register call.
- Add an ESLint guard: any `.ts` file directly in `src/` other than `src/main.ts` fails `npm run lint`; a fixture case in `tests/architecture-rules.test.cjs`; the comment at `eslint.config.mjs:111` updated.
- Before any code moves, add tests for the requirements the move touches that have none yet (the ribbon and the open/toggle commands, the editor-menu item, a rename reaching every view, a runtime stop resetting every view, the "Reply ended:" log line).
- Update `docs/architecture.md` and the `AGENTS.md` Tests pitfall that names `chatView.ts`.

The view is not split into controllers here; that is the next change, `chat-view-split`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is a refactor of the code behind `chat-session` (the chat view, the open and toggle commands), `conversation-history` (delete and rename reaching every view, the retention hooks) and `vault-context` ("Selected text can be sent to the chat"); no requirement changes, so the change sets `skip_specs: true`, as `flat-modules` and `enforce-architecture-and-ci` did. It adds or changes no settings (plugin-settings). It adds or changes no log output (diagnostics-logging): "Could not delete the conversation" moves from `main.ts` to `src/ui/chat/chat-views.ts`, and every chat view line moves with the file to `src/ui/chat/chat-view.ts`, each with the same level, source and text.

## Out of scope

- Splitting the view into controllers, a `ChatRunState` in `core/chat/`, and the ~450-line target for the view (`chat-view-split`).
- Any change in behaviour, user-visible text, notice, styling, setting or log line.
- The `/` menu and `@` mentions; conversation tabs.
- Shrinking `onload` beyond removing the moved wiring.
- A size-cap lint rule.

## Known gaps

- Fixed: none. Partly fixed: none.
- Found (candidate, not reproduced, for the register): "Send to Copilot Chat" hands the selection to the first chat leaf's view without checking that it is a loaded chat view (`main.ts` `sendSelectionToChat`: `leaves[0].view as CopilotChatView`), unlike every other per-view path, which filters with `instanceof`; a leaf still holding a deferred view would throw. Behaviour stays as it is (design.md Q2, Q3); APPLY or VERIFY add any further gaps they find.

## Impact

- Code: `src/main.ts`; `src/chatView.ts` → `src/ui/chat/chat-view.ts`; new `src/ui/chat/chat-view-host.ts`, `src/ui/chat/chat-views.ts`, `src/ui/chat/send-selection.ts`; `eslint.config.mjs`.
- Tests: the mocks and access paths of every test that loads `chatView.ts` or `main.ts` (`chat-turns`, `conversation-baseline`, `model-catalog`, `settings-baseline`, `settings-plugin`, `settings-tab`, `settings-tab-baseline`, `plugin-data`, `plugin-load`, `cli-discovery`, `message-regenerate`), the helpers `fake-chat-input.cjs` and `active-note-stub.cjs`, `tests/architecture-rules.test.cjs` and its fixtures. A new helper `tests/helpers/fake-chat-host.cjs` builds a fake host; the view's fakes are reshaped to it (or to `plugin.chatViewHost()` on a real plugin). Assertions stay unchanged, and no test is deleted without a replacement.
- Docs: `docs/architecture.md`, `AGENTS.md` (Tests pitfall). No ADR.
- Dependencies: none added or removed.
