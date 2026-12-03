# Proposal

## Why

ADR 0011 moves existing code into `src/core/`, `src/adapters/` and `src/ui/` as each change touches it. The chat view kept growing because each feature added its wiring there: 660 lines at the start of the fork, 1352 now (`src/ui/chat/chat-view.ts` on `release/1.5` at `eb2e1ac`). `chat-view-host` (PR #40) put the view behind a narrow `ChatViewHost`, moved it under the `ui` lint rules and left only `main.ts` directly in `src/`, but it did not split the view. The `/` menu and `@` mentions come next and both extend the input and the send flow. After this change they extend small controllers instead of one large file.

## What Changes

A refactor with no change in behaviour, user-visible text, notice, styling, setting or log line.

- Add `ChatRunState` in `src/core/chat/run-state.ts`. It owns the current conversation id, the running turn's conversation id and `AbortController`, `turnActive` and `regenerateBusy`, and is the only place that sets them. Its `onChange` drives Send/Stop, the model select and the `copilot-turn-running` class. It gets direct tests.
- Move the DOM-free steps of a turn out of the view into `src/core/chat/turn-messages.ts`: the new user and reply messages, the result of a turn that failed before it started, and the final reply fields (`replyOutcome` moves there). Direct tests.
- Split the view into six plain controllers in `src/ui/chat/`, each built by the view and ended in `onClose`, talking through callbacks and the run state, with no events:
  - `SendFlow` (`send-flow.ts`): send, queue, the turn, Stop, `endRunningTurn`, and the Edit and Regenerate glue;
  - `Conversations` (`conversations.ts`): new, switch, show, history, rename, delete, save;
  - `NoteActions` (`note-actions.ts`): note links (open, preview, the resolver) and Insert;
  - `ChatContext` (`chat-context.ts`): the active note, the chips and the pinned selection;
  - `PromptInput` (`prompt-input.ts`): keys, recall, take-back and Edit's put-in, on the `ChatInput` handle;
  - `MessageList` (`message-list.ts`): rendering, scroll, the `pinned` flag and the `ResizeObserver`.
- The view keeps the Obsidian `ItemView` lifecycle, `buildUI`, the model select, the status line and verbose toggle, the DOM handles it builds, and the wiring between the controllers. Its public methods stay as one-line delegates, so `chat-views.ts`, `send-selection.ts` and `main.ts` do not change.
- Before code moves, add tests for the requirements the split touches that have none yet (design.md, Evidence table), including one that runs the real `onOpen` and `buildUI` on the fake DOM, so the wiring between controllers is tested.
- Test assertions stay unchanged. Fakes, stubs and access paths move to the controllers (`chat.queue` → `chat.sendFlow.queue`); a grep at the end finds any stale path.
- Update `docs/architecture.md` (one entry per controller and one for `ChatRunState`; the split marked done) and the `AGENTS.md` Tests pitfall.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. This is a refactor of the code behind `chat-session` (sending, the queue, Stop, the transcript, the status line), `chat-controls` (Edit, Regenerate, prompt recall), `conversation-history` (new, switch, history, rename, delete, save), `vault-context` (the context chips, the pinned selection, the context sent with a message, note links and Insert) and `tool-permissions` (the approval card's answer and Undo, whose wiring stays in the view's render context). No requirement changes, so the change sets `skip_specs: true`, as `chat-view-host` and `flat-modules` did.

It adds or changes no settings (plugin-settings). It adds or changes no log output (diagnostics-logging): every chat view log line moves with its method to a controller with the same source, level, text and details (design.md, Log points); "Verbose transcript on/off" stays in the view.

## Out of scope

- Any change in behaviour, user-visible text, notice, styling, setting or log line.
- `chat-views.ts`, `send-selection.ts` and `main.ts` (no change expected; the view keeps its public methods).
- The `/` menu and `@` mentions; conversation tabs.
- The known gap "Send to Copilot Chat uses the first leaf view without a type check" (`ChatViews.firstLeafView()`).
- Shrinking `main.ts`'s `onload`; a size-cap lint rule.

## Known gaps

- Fixed: none. Partly fixed: none.
- Found: none so far. APPLY and VERIFY add any they find, without fixing them here.
- Untouched: "Send to Copilot Chat uses the first leaf view without a type check" (from `chat-view-host`) stays open.

## Impact

- Code: `src/ui/chat/chat-view.ts` (1352 lines, to about 470); new `src/ui/chat/send-flow.ts`, `conversations.ts`, `note-actions.ts`, `chat-context.ts`, `prompt-input.ts`, `message-list.ts`; new `src/core/chat/run-state.ts` and `turn-messages.ts`.
- Tests: every test that loads the view (`chat-turns`, `conversation-baseline`, `model-catalog`, `settings-baseline`, `settings-plugin`, `settings-tab`, `settings-tab-baseline`, `plugin-data`, `plugin-load`, `cli-discovery`): access paths, stubs and the view fakes (`createChat` builds the view with `new` instead of `Object.create`). New direct tests for `ChatRunState`, `turn-messages` and each controller. No assertion changes; no test is deleted without a replacement.
- Docs: `docs/architecture.md`, `AGENTS.md` (Tests pitfall). No ADR.
- Dependencies: none added or removed.
