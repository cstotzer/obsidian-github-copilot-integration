# Tasks: chat-queue

## 1. Tests first for the touched baseline (green on today's code)

- [x] 1.1 In `tests/chat-turns.test.cjs`, pin today's behaviour of the requirements the send-path move touches, against the current `handleSendMessage()`. A typed message reads the active note at send time (`autoIncludeContext` on, `app.workspace.getActiveFile()` changed between Enter and the turn's start). The selection chip is captured and cleared on send. The undo note reaches the prompt and not the shown message (existing case, keep it). Requirement "Without a running Copilot the reply says why" (renamed and rewritten by this change, design.md Decision 10): the catch turns `RuntimeNotRunning` into a failed reply with the "Copilot isn't running" note and notice, with the user's message shown, the input cleared and no session (existing cases "after a failed start…", "chat while signed out…" and "a message during startup shows that Copilot is starting"; keep them and name the requirement in their comments). Then extend the case "starting another conversation denies open cards…" with a variant **without** a card: the turn is cancelled, the reply is saved with the earlier conversation as `cancelled` and keeps its text, the new conversation is empty, and after `finish()` the button reads Send and is enabled. Verify: the new cases pass on the unchanged code, and `npm test` and `npm run build:release` pass.

## 2. Core: queue model and Up decision

- [x] 2.1 Write `tests/chat-queue.test.cjs` (red), loading `src/core/chat/queue.ts` and `src/core/chat/input-keys.ts` with `loadSource`. `ChatQueue` cases:
  - `add` trims, returns `null` for blank, and keeps order.
  - `takeAll` returns all in order, empties the queue and ends held.
  - `take(id)` removes one, and held ends only when it was the last.
  - `turnEnded('completed')` returns the first and leaves the rest.
  - `turnEnded` with each of `cancelled`, `failed`, `inactive`, `runtime-lost` and `not-connected` returns `null` and holds a non-empty queue, and holds nothing when the queue is empty.
  - Held plus `completed` returns `null`.
  - `add` while held keeps the queue held.
  - `play(id)` returns the message only when held and no turn runs (`turnStarted()` without `turnEnded()` gives `null`), and the others stay held.
  - `turnEnding()` maps `runtimeLost`, `notConnected` and each status.
  - `takeBackText()`: two messages with empty, blank and non-empty current input give `"A\n\nB"`, `"A\n\nB"` and `"A\n\nB\n\nC"`.

  `caretOf()`: the first and last line with `\n` texts, a single-line text (both true), and a selection (`hasSelection`). `upAction()`: `take-back-queue` only on the first line, with no selection and a non-empty queue. Log cases with the recording Log (`tests/helpers/recording-log.cjs`), checking source `chat-session`, level, text and details for every line in design.md Decision 8:
  - "Queue held" is logged once, at info, with `{ count, reason }`, and not again after a played turn that fails.
  - "Queued messages taken back" names the trigger `up`, `edit` or `new-conversation` with the count, and a take-back of an empty queue logs nothing.
  - No line holds a message's text or selection (the cases use texts like `secret-text` and assert they are absent from every entry).

  Verify: the file fails because the modules do not exist.
- [x] 2.2 Implement `src/core/chat/queue.ts` (`SelectionContext`, `QueuedMessage`, `TurnEnding`, `ChatQueue`, `turnEnding()`, `takeBackText()`) and `src/core/chat/input-keys.ts` (`InputCaret`, `caretOf()`, `UpAction`, `upAction()`) as in design.md Decisions 1 and 4, with only type imports from `core/turn` and `core/diagnostics`. Verify: `tests/chat-queue.test.cjs` passes, `npm run lint` (ADR 0011) and `npm run typecheck` pass, and `npm test` and `npm run build:release` pass.

## 3. Chat view: queueing, shared send path, holding, Play

- [x] 3.1 Extend `createChat()` in `tests/chat-turns.test.cjs` with a real `ChatQueue` (on `chatLog`), a fake queue view that records `render(items, state)` calls, `edit`/`play` hooks, and an input fake with `selectionStart`/`selectionEnd`/`focus()`. Then write the view cases (red):
  - Enter while a turn runs queues, clears the input and starts no turn. This includes the time after `handleAbort()` and before `finish()`.
  - A blank input queues nothing.
  - A completed turn sends "First", then after its completion "Second", as separate turns with their own user message and reply, in order. "First" is in `thread.messages` only after its turn started, and never while it waits.
  - Each of cancel, a failed turn, an inactive turn, `endRunningTurn()` and a `RuntimeNotRunning` failure of a sent queued message holds the queue: nothing more is sent.
  - `playQueued(id)` sends exactly that message, leaves the others held after its turn completes, and does nothing while a turn runs. The render state has `turnRunning: true` during the played turn, so no Play is shown.
  - Enter while idle with a held queue sends only the typed message.
  - The selection chip set before queueing is in the queued message, cleared from the input, and reaches `buildPromptWithContext()` when sent. The active note is read when the queued message is sent, not when it was queued.

  Verify: these cases fail on the current code, and the group-1 cases still pass.
- [x] 3.2 In `src/chatView.ts`, implement design.md Decisions 2, 3 and 7:
  - `handleSendMessage()` becomes the input read: queue while running, else capture and call `sendText()`.
  - `sendText()` holds the loop.
  - `runTurnFor()` is today's body, moved with only the four added lines: `queue.turnStarted()`, the queue render, the `isRuntimeNotRunning` flag in the catch, and the returned `turnEnding()`.
  - `playQueued(id)` sends one held message.
  - The inline selection type is replaced by `SelectionContext` from core.

  `handleSendButtonClick()` and `setTurnRunning()` stay as they are. Verify: the 3.1 cases and all earlier `chat-turns` cases pass, `npm run lint` and `npm run typecheck` pass, and `npm test` and `npm run build:release` pass.

## 4. Up, Edit and the queued blocks

- [x] 4.1 Write `tests/queued-messages.test.cjs` on the fake DOM (`tests/helpers/fake-dom.cjs`) (red). It checks:
  - The container `copilot-queue` is hidden when empty.
  - A waiting block (`copilot-queued-message`) shows the text, the "Queued" label and an Edit button (`copilot-queued-edit`, icon `pencil`, `aria-label` "Move to input") and no Play.
  - A held block (`is-held`) shows "Held" with its tooltip, Edit, and Play (`copilot-queued-play`, icon `play`, `aria-label` "Send now") only when `turnRunning` is false.
  - A selection shows as `copilot-queued-selection` with the chip's label.
  - The buttons call `edit(id)` and `play(id)`.

  In `tests/chat-turns.test.cjs`, also red:
  - Up with the caret on the first line and two queued messages puts `"First\n\nSecond\n\nTyped"` in the input with the caret at the end, empties the queue and calls `preventDefault`.
  - Up on a middle line, with a selection, with a modifier, or while composing does not call `preventDefault` and leaves the queue.
  - Edit on the second of two moves only it.
  - The chip of the first taken-back message comes back when the input has none, and is not replaced when the input has one.
  - Take back, change and Enter queues the changed text.

  Verify: these cases fail on the current code.
- [x] 4.2 Implement `src/ui/chat/queued-messages.ts` (`QueuedMessagesView`, design.md Decision 5) and a shared `selectionLabel()` in `src/ui/chat/` used by it and by `showSelectionContextChip()`. In `src/chatView.ts`: create the view in `buildUI()` as the last child of `.copilot-chat-messages`, keep it last in `showMessage()` and `renderMessages()`, add the `ArrowUp` branch to the input's `keydown` handler (`upAction(caretOf(…), …)`, design.md Decision 4), add `takeBack()`, and wire Edit and Play. Add the styles to `styles.css` (theme variables only, design.md Decision 5). If a test that loads `chatView.ts` needs a stub for the new UI module, add it to that test's `mocks` (AGENTS.md, Tests). Verify: the 4.1 cases pass, `npm run lint` and `npm run typecheck` pass, and `npm test` and `npm run build:release` pass.

## 5. Starting another conversation (known gap)

- [x] 5.1 In `tests/chat-turns.test.cjs` (red): with two queued messages and a running turn, `createNewThread()` puts both into the input in order, separated by a blank line, shows no queued block, sends neither, and holds nothing when the earlier turn then ends `cancelled`. The recording Log has one `chat-session` debug line "Queued messages taken back" with `trigger: 'new-conversation'` and `count: 2`, and no message text; with an empty queue, nothing is logged. Then implement it in `createNewThread()` (`takeBack(queue.takeAll('new-conversation'))` before today's steps, design.md Decision 9). Verify: the case passes, the group-1 new-conversation cases still pass, and `npm test` and `npm run build:release` pass.

## 6. Docs

- [x] 6.1 Update `docs/architecture.md`:
  - The `src/chatView.ts` entry: Enter queues while a turn runs, one send path (`sendText`/`runTurnFor`), Up, Edit and Play.
  - The `src/core/chat/` entries: `queue.ts` and `input-keys.ts`.
  - The `src/ui/chat/` entry: `queued-messages.ts`.
  - The "Migration of existing code" line on `src/chatView.ts`: the queue rules moved to core.

  In `docs/known-gaps.md`:
  - Move the `conversation-history` row "Starting a new conversation while a reply streams hides that reply…" to the archive with status `fixed (chat-queue)` and a note summarising design.md Decision 9: checked in code and dev vault on 2026-12-02; the turn has been cancelled since tool-permissions; chat-queue specifies it; the earlier conversation being unreachable is F14.
  - Add an open `chat-session` row: "Queued messages are not saved: closing the chat view or reloading the plugin drops them", fixed by "a later change, if asked for".
  - Add an open `chat-session` row: "After a new conversation is started while a turn runs, the status line of the new, empty conversation shows the earlier conversation's context use once that turn ends", fixed by "chat-session (the next change that touches the turn end)", found in chat-queue on 2026-12-02.

  `docs/product-spec.md` stays (its `chat-session` row does not describe the input), and `AGENTS.md` stays (no command, pitfall or workflow changes). Verify: `grep -n "chat-queue" docs/known-gaps.md docs/architecture.md` finds the new entries, and `npm test` and `npm run build:release` pass.

## 7. Full check and manual checks (Obsidian CLI, dev vault)

Before the checks: `obsidian eval code="app.vault.getName()"` must name the dev vault that `copy-to-obsidian.sh` copies into; stop and ask otherwise. Then run `npm run build` and `obsidian plugin:reload id=copilot-agents`, and check that `obsidian dev:errors` is empty. Drive the view through `obsidian eval`:
- The view: `app.workspace.getLeavesOfType('copilot-chat')[0].view`.
- Type: set `.copilot-chat-input`'s value.
- Enter: dispatch `keydown` `Enter` on the input.
- Up: set `selectionStart = selectionEnd = 0`, then dispatch `keydown` `ArrowUp`.
- Edit and Play: click `.copilot-queued-edit` and `.copilot-queued-play`.

A turn has ended when `view.abortController` is null. For a turn with a tool call, use a prompt like "List the folders at the vault root with your vault tools, then summarise two notes." Record the steps and results here.

- [x] 7.1 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`. Verify: all four pass, and the pass counts are recorded here.
- [x] 7.2 **Two queued messages are sent in order.** During a turn with a tool call, queue "Reply with exactly: one" and then "Reply with exactly: two". Expected:
  - Two `.copilot-queued-message` blocks labelled "Queued" while the turn runs.
  - After it completes, the current conversation's messages end with user "Reply with exactly: one", its reply, user "Reply with exactly: two" and its reply, as separate turns.
  - No queued block is left.
  - The log has two "Sending queued message" debug lines.

  Take a screenshot (`obsidian dev:screenshot`) while both are queued.
- [x] 7.3 **Stop holds the queue; Play and Edit.** Queue two messages during a turn and click Stop (`.copilot-chat-send`). Expected: after the turn ends, both blocks have `is-held`, the label "Held", Play and Edit, no new user message appears for 10 s, and the log has "Queue held" at info with `count: 2, reason: cancelled`. Click Play on the second: only it is sent, and while it runs neither block shows Play. After it completes, the first stays held. Click Edit on the first: its text is in the input, and no queued block is left. Take a screenshot of the held blocks.
- [x] 7.4 **Take back, edit, queue again.** During a turn, queue "Frist", then press Up with the caret at 0. Expected: the input holds "Frist" and no block is shown. Change the input to "First", press Enter while the turn still runs, and check that one block "First" is queued and that "Frist" is never sent after the turn completes.
- [x] 7.5 **New conversation during a turn with a queued message.** During a turn, queue one message, then click `[aria-label="New conversation"]`. Expected:
  - The input holds the queued text, and no block is shown.
  - The earlier conversation's last reply is `cancelled`.
  - The new conversation has no messages.
  - The button reads Send within 10 s.
  - Nothing is sent.
  - `obsidian dev:console level=error` and `obsidian dev:errors` are empty.
- [x] 7.6 (human) **Look.** Check the screenshots of 7.2 and 7.3 in the default light and dark themes: waiting blocks read as muted and queued, held blocks as different (label, border) but not as errors, and the Play and Edit icons are recognisable. Record the verdict.

### Check log (2026-12-02)

Dev vault `data-engineering-wiki-main` (`obsidian eval code="app.vault.getName()"`), matching `copy-to-obsidian.sh`. `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors`: none. Log level was already debug; log lines read from `diagnostics.path` (`~/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`). The view was driven through a temporary `window.__cq` helper set with `obsidian eval` (type: set `.copilot-chat-input`'s value and dispatch `input`; Enter and Up: dispatch `keydown`, Up with `selectionStart = selectionEnd = 0`; Edit, Play, Stop and New conversation: `click()`; state: the queued blocks' text, `is-held`, label, `aria-label`, Play and Edit, the button, the input and the current conversation's messages). The helper was removed afterwards. Turn prompt: "List the folders at the vault root with your vault tools, then summarise two notes." (vault_list_folder, vault_search_notes, vault_read_note). Note: `obsidian dev:screenshot` returned the previous frame, so each screenshot was taken twice.

- 7.1: `npm run lint` and `npm run typecheck` pass; `npm test` 1290 tests, 1290 pass, 0 fail; `npm run build:release` passes.
- 7.2: pass. While the turn ran, two blocks "Reply with exactly: one" and "… two", label "Queued", Edit, no Play; the queue container was the last child of `.copilot-chat-messages`. After it completed, the messages ended with user "one", reply "one", user "two", reply "two", each `completed`; no block left. Log: "Message queued" `{length:1}`, `{length:2}`, then two "Sending queued message" (`remaining` 1, 0). Screenshot: `7.2-queued-screenshot.png`.
- 7.3: pass. Queued "alpha" and "beta", clicked Stop: the reply ended `cancelled`; both blocks `is-held`, label "Held" with the tooltip "Not sent: the last reply did not complete", Play and Edit; no new message after 10 s; log "Queue held" at INFO `{"count":2,"reason":"cancelled"}`. Play on "beta": only it was sent; during its turn "alpha" showed no Play; after it completed, "alpha" stayed held with Play (log "Held message played" `{held:1}`). Edit on "alpha": the input held "Reply with exactly: alpha" and no block was left. Screenshot of a held block: `7.3-held-screenshot.png`. Observation: when the queue became held at the turn's end, the held blocks were below the visible part of the messages (the view does not scroll on a turn's end; design.md Decision 6 scrolls only when a message is queued).
- 7.4: pass. Queued "Frist", Up with the caret at 0: `preventDefault` was called, the input held "Frist", no block. Changed to "First", Enter while the turn ran: one block "First". After the turn: user "First" was sent, "Frist" never. Log: "Message queued", "Queued messages taken back" `{count:1, trigger:"up"}`, "Message queued", "Sending queued message".
- 7.5: pass. Queued one message, clicked New conversation: the input held "Reply with exactly: queued", no block, the new conversation had no messages, the button was a disabled Stop and read Send (enabled) after about 1 s; the earlier conversation's last reply was `cancelled`; nothing was sent. Log: "Queued messages taken back" `{count:1, trigger:"new-conversation"}`. `obsidian dev:console level=error` and `obsidian dev:errors`: none.
- 7.3 re-check after the scroll-on-hold change (2026-12-02, same setup; messages scrolled to the bottom before sending): **fails**. Stop held both messages ("Queue held" `{"count":2,"reason":"cancelled"}`), but the held blocks were not visible without scrolling, 0.2 s, 1 s and 3 s after the turn ended. Cause, measured by wrapping `scrollToBottom`: the distance to the bottom was 1 px before queueing, 52 px after "alpha" was queued, 124 px after "beta", and 156 px when the queue became held. A queued block (about 70 px) is taller than the 40 px follow margin, so `scrollToBottom()` (not forced) never follows: not on add, not on hold. In 7.2 the conversation did not overflow, so it was not seen there. Decided by Christoph, 2026-12-02: option A (design.md Decision 6): measure "near the bottom" before the queue redraws, on queueing and when the queue becomes held, and scroll after the redraw if it was.
- After option A (2026-12-02, `npm run lint`, `npm run typecheck`, `npm test` 1293 tests, 1293 pass, 0 fail, `npm run build:release`; `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors`: none; the current conversation overflows the messages):
  - 7.2 re-check: pass. Messages scrolled to the bottom, a turn with tool calls, then "Reply with exactly: one" and "… two" queued: distance to the bottom 1 px, both "Queued" blocks visible without scrolling. Both were sent in order as separate turns, each `completed`; two "Sending queued message" lines. Screenshot: `7.2-recheck-queued.png`.
  - 7.3 re-check: pass. Queued "alpha" and "beta", Stop: 0.2 s and 10 s after the turn ended both held blocks were visible without scrolling (distance to the bottom 1 px), with "Held", Play and Edit; nothing was sent for 10 s; "Queue held" `{"count":2,"reason":"cancelled"}` at INFO. Play on "beta": only it was sent, "alpha" showed no Play while it ran and showed Play again after it completed ("Held message played" `{held:1}`). Edit on "alpha": the input held its text, no block left ("Queued messages taken back" `{count:1, trigger:"edit"}`). `obsidian dev:console level=error` and `obsidian dev:errors`: none. Screenshot: `7.3-recheck-held.png`.
- 7.6 (human): pass. Christoph checked the look in the light and dark themes on 2026-12-02: it works.

### Verify notes

- Saving window (verify suggestion 2, 2026-12-02): Accepted by Christoph, 2026-12-02: a message queued in the few ms while a finished turn is still saving is treated as queued during that turn. It is held if the turn did not complete, and sent if it did (D-c).

## Workflow follow-up

- Run the verify workflow (`openspec-verify-change`), and again after every fix. Only Christoph accepts a warning without a fix; record it here with its reason.
- Archive after verify reports no critical issues. Check `docs/product-spec.md` and `docs/known-gaps.md` first.
- `prompt-recall` builds on this change and is applied after it.
