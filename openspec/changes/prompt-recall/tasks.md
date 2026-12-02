# Tasks: prompt-recall

Applies after `chat-queue` (it uses `src/core/chat/input-keys.ts`, the queue and `takeBack()`).

## 1. Core: history and walk

- [ ] 1.1 Write `tests/prompt-history.test.cjs` (red) for `PromptHistory`, loading `src/core/chat/prompt-history.ts`:
  - `fromThreads()` over two conversations gives the user prompts newest first by timestamp, and skips replies.
  - Equal timestamps keep conversation order, then message order.
  - Prompts are trimmed, and blank ones are dropped.
  - "A, A, B" gives "A, B" (consecutive duplicates dropped), while "A, B, A" stays.
  - With 150 prompts there are 100 entries, the newest ones.
  - `record()` adds at the front, skips blank text and text equal to the newest, and keeps the cap.

  Verify: the file fails because the module does not exist.
- [ ] 1.2 In the same file (red), test `PromptWalk`:
  - `older()` at the draft stores the draft and returns the newest.
  - Repeated `older()` steps to the oldest, then returns `'unchanged'`.
  - With no history, `older()` returns `'default'`.
  - `newer()` steps towards newer prompts, returns the draft past the newest, and returns `'default'` at the draft.
  - `end()` makes the next `older()` store the current text as the new draft.

  Each spec scenario of "Up and Down recall earlier prompts" that needs no view (step back, the draft comes back, editing makes it the draft, repeated prompts) is a named case. Verify: the cases fail.
- [ ] 1.3 Implement `src/core/chat/prompt-history.ts` (`PROMPT_HISTORY_MAX`, `PromptHistory`, `WalkResult`, `PromptWalk`, design.md Decisions 1 and 2), with only a type import of `ChatThread`. Verify: `tests/prompt-history.test.cjs` passes, `npm run lint` and `npm run typecheck` pass, and `npm test` and `npm run build:release` pass.

## 2. Core: the key decision

- [ ] 2.1 Extend `tests/chat-queue.test.cjs` (red):
  - `upAction()` returns `take-back-queue` with a non-empty queue, `recall-older` with an empty one, and `default` off the first line or with a selection.
  - `downAction()` returns `recall-newer` only on the last line with no selection.
  - A one-line input is on both lines.

  The `chat-queue` cases for `take-back-queue` stay. Then implement the change in `src/core/chat/input-keys.ts` (design.md Decision 3). Verify: the cases pass, and `npm test` and `npm run build:release` pass.

## 3. Chat view

- [ ] 3.1 In `tests/chat-turns.test.cjs` (red), give `createChat()` saved threads with prompts and an input fake that has `selectionStart`/`selectionEnd`, and test:
  - On open, the history holds the saved prompts, the recall-after-restart case: a view built from saved data recalls the newest prompt with Up in the empty input.
  - A sent message is recorded once, for typed, queued and played messages.
  - Up on the first line recalls the prompt and calls `preventDefault`. Down past the newest restores the draft. Up after the oldest calls `preventDefault` and keeps the text.
  - Up on a middle line, with a selection, with a modifier, or while composing does not call `preventDefault`.
  - An `input` event during a walk makes the edited text the draft.
  - With a queued message, the first Up takes back the queue and the next Up recalls the newest prompt, after which Down past it brings back the taken-back text.
  - The recording Log has exactly one `chat-session` debug line "Prompt history built" with `{ entries }` per open, none per key press, and never a prompt's text.

  Verify: these cases fail on the current code.
- [ ] 3.2 In `src/chatView.ts`, implement design.md Decisions 1 to 3:
  - Build `PromptHistory.fromThreads(settings.threads)` in `onOpen()` and log "Prompt history built".
  - `history.record(text)` in `runTurnFor()` where the user message is pushed.
  - A `PromptWalk` on the view.
  - The `ArrowUp` branch handles `recall-older`, and a new `ArrowDown` branch handles `recall-newer` (same modifier and composing guard).
  - An `input` listener calls `walk.end()` while a walk is active.
  - `walk.end()` runs on send, queue, `takeBack()` and `createNewThread()`.
  - The caret goes to the end after a recall.

  Verify: the 3.1 cases and all `chat-queue` view cases pass, `npm run lint` and `npm run typecheck` pass, and `npm test` and `npm run build:release` pass.

## 4. Docs

- [ ] 4.1 Update `docs/architecture.md`:
  - The `src/core/chat/` entry: `prompt-history.ts` (history and walk), and `input-keys.ts` with Down and the recall actions.
  - The `src/chatView.ts` entry: Up and Down recall earlier prompts after the queue.
  - The "Migration of existing code" line: the walk is ready for the CodeMirror input (this change's design.md Decision 4).

  `docs/known-gaps.md`: no row is fixed or added; re-check this. `AGENTS.md` and `docs/product-spec.md` stay. Verify: `grep -n "prompt-history" docs/architecture.md` finds the entry, and `npm test` and `npm run build:release` pass.

## 5. Full check and manual checks (Obsidian CLI, dev vault)

Before the checks: `obsidian eval code="app.vault.getName()"` must name the dev vault that `copy-to-obsidian.sh` copies into; stop and ask otherwise. Then run `npm run build` and `obsidian plugin:reload id=copilot-agents`, and check that `obsidian dev:errors` is empty. Drive the input through `obsidian eval` on `.copilot-chat-input`:
- Set `value`, `selectionStart` and `selectionEnd`.
- Dispatch `keydown` `ArrowUp`/`ArrowDown`.
- Dispatch `input` events.
- Read `value` back.

Record the steps and results here.

- [ ] 5.1 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`. Verify: all four pass, and the pass counts are recorded here.
- [ ] 5.2 **Recall after a restart.** In a new conversation, send "Reply with exactly: recall-check" and wait for the turn to end (`view.abortController` null). Restart Obsidian (`obsidian eval code="app.commands.executeCommandById('app:reload')"`, then wait until `obsidian eval code="app.vault.getName()"` answers), and open the chat (`copilot-agents:open-copilot-chat`). With an empty input and the caret at 0, dispatch `ArrowUp`. Expected: the input holds "Reply with exactly: recall-check", and the plugin log has one "Prompt history built" debug line for this open with an entry count of at least 1.
- [ ] 5.3 **Draft comes back; middle line; edit.**
  - Set the input to "Half a thought" (caret at the end) and dispatch `ArrowUp` twice, then `ArrowDown` twice. Expected: "Half a thought" again.
  - Set the input to three lines with the caret on the second, and dispatch `ArrowUp`. Expected: the text is unchanged, and the event's `defaultPrevented` is false.
  - Recall a prompt, set a changed value and dispatch `input`, then dispatch `ArrowDown`. Expected: the changed text stays.
- [ ] 5.4 **Queue before history.** During a turn, queue "Queued one", empty the input with the caret at 0, and dispatch `ArrowUp`. Expected: the input holds "Queued one" and no `.copilot-queued-message` is left. Dispatch `ArrowUp` again: the newest earlier prompt. Dispatch `ArrowDown`: "Queued one" again. `obsidian dev:console level=error` and `obsidian dev:errors` are empty.

## Workflow follow-up

- Run the verify workflow (`openspec-verify-change`), and again after every fix. Only Christoph accepts a warning without a fix; record it here with its reason.
- Archive after `chat-queue` is archived and verify reports no critical issues. Check `docs/product-spec.md` and `docs/known-gaps.md` first.
