# Design: chat-queue

## Context

See proposal.md (Why). The state this change builds on:

- `src/chatView.ts`, `handleSendMessage()`: returns early while `abortController` is set. It reads and trims `inputElement.value`, captures and clears the selection chip (`pendingSelectionContext`), clears the input, and then runs the whole turn in one method: `setTurnRunning(true)`, the user message and reply placeholder, the `ReplyTranscript`, `buildPromptWithContext()` (which reads the active note now), `sessionManager.sendMessage()`, the catch that turns an `AbortError` into `cancelled` and any other error (including `RuntimeNotRunning`) into `failed`, the finally that clears `abortController` and calls `setTurnRunning(false)`, and the final save.
- `handleSendButtonClick()`: Stop while `abortController` is set, else `handleSendMessage()`. `handleAbort()` aborts and disables the button until the turn has ended. `endRunningTurn()` aborts with `RuntimeLost`. `resetSessions()` (Reconnect) and `createNewThread()` call `handleAbort()`.
- `ChatSessionManager.sendMessage()` (`src/core/chat-session/session-manager.ts`) takes the conversation's undo notes and puts them before the prompt. Anything that calls it gets that.
- The input is a `<textarea>`. Its `keydown` handler knows Enter (send) and Escape (cancel) only.
- `src/core/chat/` holds pure chat models (`types.ts`, `note-links.ts`, `transcript/`). `src/ui/chat/` holds the DOM parts (`message-view.ts`, `status-line.ts`, `keyed-list.ts`, …). `npm run lint` enforces ADR 0011.

## Goals / Non-Goals

**Goals:**
- The queue's rules (D-b, D-c) live in a pure core model with unit tests. The view only wires keys, buttons and rendering.
- A typed, a queued and a played message go through one send method. The move out of `handleSendMessage()` stays small.
- Leave a seam for `prompt-recall`: what Up does is decided by a pure function that the next change extends.

**Non-Goals:**
- Moving more of `chatView.ts` into core than the queue needs (the input, toolbar and chip stay until the CodeMirror input, roadmap row 15).
- Saving the queue (known gap), editing in place, reordering.

## Decisions

### D-a. The plugin holds the queue (research D3, 2026-11-30)

The SDK's own queue is not used: no `send({ mode: 'enqueue' | 'immediate' })`, no experimental `session.rpc.queue.*` calls, and no "send now" that steers the running turn. The SDK's enqueue delivers into the running turn and is not visible or editable in our transcript. The plugin keeps the queue per chat view and starts the next turn only after the previous one has ended, so "Chat turns do not overlap" holds unchanged.

### D-b. One turn per queued message (Christoph, 2026-12-02)

Several queued messages are sent one by one, each as its own turn, in the order they were queued. Each gets its own user message and reply.

### D-c. Only a completed turn sends the next; otherwise the queue is held (Christoph, 2026-12-02)

The next queued message is sent only after a turn that ended `completed`. After any other ending the queue is **held**: `cancelled` (Stop, Escape, a cancel the CLI did not confirm, Reconnect), `failed`, `inactive`, `runtime-lost` (Copilot stopped unexpectedly) or `not-connected` (the turn failed with `RuntimeNotRunning`, "Copilot isn't running"). The messages stay as blocks, in order, each with **Play** and **Edit**. A held message is sent only by its own Play. Play is offered only while no turn runs. Playing one sends it as a normal turn and does not restart automatic sending for the others, whatever that turn's outcome.

**Decided by Christoph (2026-12-02):** being held is a state of the whole queue, not of each message. A message queued while the queue is held is held too, and the queue stops being held only when it is empty (every message played, taken back, or moved into the input by a new conversation). This keeps one rule, "nothing is sent automatically while anything is held", and it keeps the order the user sees, since no newer message can overtake a held one.

### D-d. Selection chip captured, active note read at send time (Christoph, 2026-12-02)

A queued message keeps the selection chip that was attached when it was queued, and the chip is cleared from the input, as on send. The active note is read when the message is actually sent (`buildPromptWithContext()` runs inside the shared send path), as for a message sent directly today.

**Decided by Christoph (2026-12-02):** when messages are taken back (Up, Edit, new conversation), their text goes into the input. If the input has no chip at that moment, the chip of the first taken-back message that has one comes back to the input. Every other taken-back selection is dropped, because the input holds one chip. The queued block shows its selection (below), so the user can see what a take-back would drop.

### D-e. Up only on the first line, no selection (roadmap, 2026-12-01)

Up acts only when the caret is on the input's first line and nothing is selected. Otherwise it keeps its normal editing behaviour, so multi-line editing keeps working. "Line" means a line of the text, split at `\n`; soft wraps of the `<textarea>` are not counted (Risks). Up with Shift, Alt, Ctrl or Meta held, or during IME composition (`event.isComposing`), always keeps its normal behaviour. Down is not used by this change.

### 1. The queue model: `src/core/chat/queue.ts`

Pure, no imports from Obsidian, the SDK, CodeMirror or Node. One instance per chat view (the view's field `queue`), for the conversation whose turn runs. Because a new conversation empties the queue into the input (Decision 9), the queue always belongs to the shown conversation.

```ts
export interface SelectionContext { text: string; sourceFile: string }   // moved from chatView's inline type
export interface QueuedMessage { id: string; text: string; selection: SelectionContext | null }
export type TurnEnding = 'completed' | 'cancelled' | 'failed' | 'inactive' | 'runtime-lost' | 'not-connected';
export type TakeBackTrigger = 'up' | 'edit' | 'new-conversation';

export class ChatQueue {
  constructor(log: Log, newId?: () => string);
  get items(): readonly QueuedMessage[];
  get held(): boolean;
  get turnRunning(): boolean;
  add(text: string, selection: SelectionContext | null): QueuedMessage | null; // trims; null for blank
  takeAll(trigger: TakeBackTrigger): QueuedMessage[];  // empties; held ends
  take(id: string, trigger: TakeBackTrigger): QueuedMessage | null;  // held ends when it was the last
  turnStarted(): void;
  turnEnded(ending: TurnEnding): QueuedMessage | null;  // completed and not held: removes and returns the first; else holds when not empty
  play(id: string): QueuedMessage | null;  // only when held and no turn runs
}

export function turnEnding(result: TurnResult, notConnected: boolean): TurnEnding;
export function takeBackText(taken: readonly QueuedMessage[], current: string): string;
```

- `turnEnding()`: `runtime-lost` when `result.runtimeLost`; `not-connected` when the turn failed with `RuntimeNotRunning`, which the view knows from `isRuntimeNotRunning(error)` in its catch; else `result.status`.
- `takeBackText()`: the taken texts joined by `\n\n`, then `\n\n` and the current input when that is not blank. The view puts the caret at the end.
- `turnEnded()` with a held queue returns `null` even for `completed` (D-c: a played turn does not restart sending).
- The model logs its own lines (Logging), so the log rules are unit-tested with the recording Log. A take-back that finds the queue empty logs nothing.
- An `onChange` listener is not needed: every mutation is called by the view, which re-renders right after.

### 2. One send path: `sendText()` and `runTurnFor()`

`handleSendMessage()` keeps the input read and becomes short:

1. Trim the input. Blank: return.
2. `queue.turnRunning` (equivalently `abortController` is set, also during an unconfirmed cancel): `queue.add(text, pendingSelectionContext)`, then clear the chip and the input, render the queue, scroll to the bottom, and return.
3. No current conversation: the "No active conversation" notice, as today.
4. Capture and clear the chip and the input, then `await this.sendText(text, selection)`. The keydown and button handlers still call `void this.handleSendMessage()`, so no caller waits for the turn; the returned promise ends when the turn, and any queued turns after it, have ended.

`private async sendText(text, selection)` is the loop that serves a typed, a queued and a played message:

```ts
let next: { text; selection } | null = { text, selection };
while (next) {
  const thread = this.getCurrentThread();
  if (!thread) return;
  const ending = await this.runTurnFor(thread, next.text, next.selection);   // today's body of handleSendMessage, from setTurnRunning(true) to the save
  const queued = this.queue.turnEnded(ending);
  this.renderQueue();
  next = queued;   // "Sending queued message" is logged by turnEnded
}
```

`runTurnFor(thread, text, selection)` takes the conversation as a parameter (`sendText()` reads the current conversation before each turn) and is today's body, moved unchanged except for four lines. The Send/Stop button state is set inside it: it starts with `setTurnRunning(true)`, and its `finally` calls `setTurnRunning(false)` as today. It calls `queue.turnStarted()` next to `setTurnRunning(true)`, renders the queue (Play disappears), remembers in the catch whether the error was `RuntimeNotRunning`, and returns `turnEnding(result, notConnected)` after the save. The user message, reply placeholder, `buildPromptWithContext()` at send time, `sessionManager.sendMessage()` (undo notes) and the save stay where they are. So a queued message moves from the queue into the conversation exactly when its user message is pushed, inside `runTurnFor()`.

Play (`playQueued(id)`): `queue.play(id)`. If it returns a message, `void this.sendText(message.text, message.selection)`. Because the queue is still held, `turnEnded()` returns `null` after that turn, and the loop ends.

**Alternative considered:** the turn's `finally` calling `handleSendMessage()` again after it fills the input. That is rejected: it would overwrite what the user is typing, and the selection chip would have to pass through the input.

### 3. The send button does not change

While a turn runs the button stays Stop and clicking it cancels; Enter queues. While idle it reads Send and sends the input. A held queue does not change it, and typing then pressing Enter while idle sends only the typed message. `handleSendButtonClick()` and `setTurnRunning()` stay unchanged. The only things that change are the reasons the button is reached (the shared send path) and the extra `queue.turnStarted()` call next to `setTurnRunning(true)`.

### 4. What Up does: `src/core/chat/input-keys.ts`, the seam for prompt-recall

```ts
export interface InputCaret { onFirstLine: boolean; onLastLine: boolean; hasSelection: boolean }
export function caretOf(text: string, selectionStart: number, selectionEnd: number): InputCaret;
export type UpAction = 'take-back-queue' | 'default';
export function upAction(caret: InputCaret, queueLength: number): UpAction;
```

The `keydown` handler in `chatView.ts` gets an `ArrowUp` branch (no modifier, not composing): `upAction(caretOf(...), queue.items.length)`. On `take-back-queue` it calls `preventDefault()`, then `takeBack(queue.takeAll('up'))`. On `default` it does nothing, so the textarea moves the caret. `prompt-recall` adds actions to this function (`recall-older`, `recall-newer`) and a Down branch. The handler stays a dispatcher. The view's `takeBack(messages)` writes `takeBackText()` into the input, restores the chip (D-d), resizes the input, puts the caret at the end, focuses the input and renders the queue. Edit, Up and the new conversation all use it.

### 5. The queued blocks: `src/ui/chat/queued-messages.ts`

`QueuedMessagesView` takes `(el, ctx: RenderContext, actions: { edit(id): void; play(id): void })`. Its `render(items, { held, turnRunning })` rebuilds the blocks: the list is short and has no streaming state, so `KeyedList` is not needed. The container is a child of `.copilot-chat-messages`, always its last one. `showMessage()` inserts message views before it, and `renderMessages()` puts it back after emptying. So the blocks sit below the running reply, in the column, and scroll with the conversation (ADR 0020). Only Obsidian APIs (`createDiv`, `setIcon` through `ctx.setIcon`) and CSS variables are used.

Classes and texts:

| Element | Class | Content |
| --- | --- | --- |
| Container | `copilot-queue` (+ `is-hidden` when empty) | `role="list"`, `aria-label` "Queued messages" |
| Block (waiting) | `copilot-queued-message` | `role="listitem"` |
| Block (held) | `copilot-queued-message is-held` | `role="listitem"` |
| Text | `copilot-queued-text` | the message as plain text (`white-space: pre-wrap`), no link rendering (links render once it is sent) |
| Selection | `copilot-queued-selection` | only with a selection: the chip's label, `📎 "<sourceFile>" — <first 60 chars>...`, from a helper `selectionLabel()` that the input chip uses too |
| Footer | `copilot-queued-footer` | the label, then the buttons |
| Label | `copilot-queued-label` | waiting: "Queued"; held: "Held" with the tooltip (`aria-label`) "Not sent: the last reply did not complete" |
| Play button | `clickable-icon copilot-queued-action copilot-queued-play` | icon `play`, `aria-label` "Send now"; only when held and no turn runs |
| Edit button | `clickable-icon copilot-queued-action copilot-queued-edit` | icon `pencil`, `aria-label` "Move to input"; always |

Look (`styles.css`): like the user's message block (`.copilot-message.user`: full width, `--radius-m`, the same padding), but muted. The background is `--background-secondary` at reduced opacity (`opacity: 0.75` on the block), the text is `--text-muted`, and the border is `1px dashed var(--background-modifier-border)`. The footer is `--font-ui-smaller`, `--text-faint`. **A held block** differs in three ways: a solid border in `--background-modifier-border-hover`, the label "Held" in `--text-warning` instead of "Queued" in `--text-faint`, and the Play button. The buttons are quiet icon buttons as in ADR 0020: no `mod-cta`, always visible (unlike Copy and Insert, which show on hover), because they are the only way to act on a held message besides Up. A narrow sidebar keeps working: the text wraps and the footer stays on one line.

### 6. Rendering and focus

The view re-renders the queue after `add`, `take`, `takeAll`, `play`, `turnStarted` and `turnEnded`. Queueing a message and the queue becoming held (it was not held before that turn's ending) follow the end of the messages (Christoph, 2026-12-02, option A): the view measures whether the messages are near the bottom (`isNearBottom()`, within 40 px) **before** the queue redraws, and if they were, scrolls to the bottom after the redraw (`scrollToBottom(true)`). Measuring first matters because a queued block (about 70 px) is taller than the 40 px margin, so a check after the redraw would never follow (found in the 7.3 re-check). A user who has scrolled up is not pulled down. A turn that ends without making the queue held (an empty queue, a completed turn, or a queue that was already held) does not scroll for the queue. Edit and Up focus the input. Escape keeps cancelling the turn only, and does not touch the queue.

### 7. Reconnect, crash, closing the view

- Reconnect (`resetSessions()`) cancels the running turn, so the queue is held with `cancelled`.
- A crash (`endRunningTurn()`) ends the turn as `runtime-lost`, so the queue is held.
- Closing the view or reloading the plugin drops the queue, as it drops the input text today. This is a new known-gap row; there is no spec requirement, because gaps are not written as requirements.

### 8. Logging (ADR 0015, source `chat-session`)

Never the message text, in line with "Chat turns are logged without their content". Logged by `ChatQueue` through the `chat-session` Log the view already has.

| Level | Text | Details | When |
| --- | --- | --- | --- |
| debug | Message queued | `{ length }` (queue length after adding) | Enter while a turn runs |
| debug | Queued messages taken back | `{ count, trigger }`, trigger `up`, `edit` or `new-conversation` | Up, Edit, or a new conversation with a non-empty queue (Christoph, 2026-12-02) |
| debug | Sending queued message | `{ remaining }` | a completed turn sends the next queued message |
| info | Queue held | `{ count, reason }`, reason `cancelled`, `failed`, `inactive`, `runtime-lost` or `not-connected` | a turn that did not complete ends with a non-empty queue that was not held yet |
| debug | Held message played | `{ held }` (how many stay held) | Play |

No warn or error lines of its own: a queued message that fails to send fails as a turn, as today. Nothing needs redaction, since no detail holds text. "Queue held" is logged once, when holding starts, and not again for a played turn that does not complete.

### 9. Starting another conversation (known gap, folded in by Christoph, 2026-12-02)

**Checked on 2026-12-02.**

*In the code*, `createNewThread()` does the following when there is a previous conversation:
1. `denyOpenPermissions(previous.id, 'left')`.
2. `handleAbort()`, which aborts the turn and disables the button.
3. `closeSession(previous.id, 'left')`.
4. It creates and shows the new, empty conversation.

The ended turn still finishes in `handleSendMessage()`: its reply is final, marked as cancelled and saved with the earlier conversation. `renderMessages()` dropped its view, so nothing of it shows in the new conversation. The finally clears `abortController` and restores Send. The test "starting another conversation denies open cards, cancels the turn, closes the old session and starts empty" covers this.

*In the dev vault* (`data-engineering-wiki-main`, Obsidian CLI `eval` on the chat view), two runs used a vault-tools prompt and switched conversations 5 s and 10 s after sending; the second run switched after two tool calls had finished. Both times:
- Right after the switch the button was a disabled Stop.
- 0.5 s later it read Send and was enabled, with no turn running.
- The earlier conversation's last reply was `cancelled`, kept its two tool rows and the "Cancelled" note, and was not streaming.
- The new conversation had no messages.
- `obsidian dev:errors` was empty.

*Against the row*, "it keeps running" and "the button stays Stop until it ends" no longer happen: the turn is cancelled, and the button is a disabled Stop only until the CLI confirms the cancel (10 s at most, as "The chat shows a Stop button while a turn runs" specifies). "Hides that reply … saved into the earlier, now unreachable conversation" is the expected result of starting another conversation. The reply is saved there as cancelled, and the earlier conversation being unreachable is F14 (no list or switch). So the row is fixed. The requirement is renamed and widened to any running turn, with the queue rule, and the row moves to the archive.

*Found during the check, not in the row:* when the ended turn finishes after the switch, `statusLine.stop()` uses the ended turn's conversation. The status line of the new, empty conversation then showed "4% context used", the earlier conversation's context use. **Decided by Christoph (2026-12-02):** a known-gap row only; chat-queue does not fix it.

**The queue rule:** `createNewThread()` first calls `takeBack(queue.takeAll('new-conversation'))`, which logs "Queued messages taken back" at debug with the count and `trigger: 'new-conversation'` (Christoph, 2026-12-02), nothing when the queue was empty, and never the text, and then does what it does today. Queued messages, waiting or held, land in the input of the new conversation, and nothing is sent. When the ended turn's `turnEnded('cancelled')` then runs, the queue is empty, so nothing is held. One case remains: if the user queues a message in the new conversation before the CLI has confirmed the earlier cancel, that message is held when the earlier turn ends (D-c, applied literally). See Risks.

### 10. The stale baseline "Without a connection the chat sends nothing" (Christoph, 2026-12-02)

That baseline (from `baseline-settings-runtime-chat`) says a message sent without a connection adds nothing and leaves the text in the input. Since runtime-manager the code does something else, and this change touches the requirement because its scenario "Copilot is not running for a queued message" relies on what really happens: the queued message's turn fails like a typed one, which is the `not-connected` ending. The requirement is renamed "Without a running Copilot the reply says why" and describes today's behaviour; there is no code change.

What the code does (`handleSendMessage()`, after this change `runTurnFor()`; `docs/architecture.md`, "Background start"):
- While Copilot is starting, a start is queued, or a Reconnect has not yet stopped the old CLI (`runtime.waiting`), the message is shown with its reply, the reply shows `STARTING_TEXT` ("Copilot is starting…"), and `createSession()` waits; Stop or Escape cancels the wait (runtime-connection, "Chat and actions wait while Copilot is starting").
- In any other state that is not `ready`, `createSession()` throws `RuntimeNotRunning`. The user's message and the reply are already in the conversation and the input is cleared; the catch fails the turn with the error's text; no session is created. The reply's note is `Error: <text>` and a notice shows `Error: <text>`, where `<text>` is `describeRuntimeState(state).notRunning` (`src/core/runtime/state.ts`), for example:
  - stopped or failed start: "Copilot isn't running: <reason> Use Reconnect in Settings → Copilot Agents → Copilot CLI to try again."
  - no CLI found: "Copilot isn't running: <reason> Use Reconnect in Settings → Copilot Agents → Copilot CLI after installing it."
  - signed out: "Copilot isn't signed in. Run copilot login in a terminal, then use Check again in Settings → Copilot Agents → Copilot CLI."
  - CLI too old or too new, restart limit reached: the matching `notRunning` text, each saying what to do.

The literal texts stay here, not in the spec. The tests "after a failed start no session is created; the reply says why and points to Reconnect", "chat while signed out" and "a message during startup shows that Copilot is starting" already pin this; task 1.1 names the requirement.

### 11. Libraries

- **The SDK's queue** (`session.send({ mode: 'enqueue' | 'immediate' })`, experimental `session.rpc.queue.*`): rejected by D3. It is experimental, delivers into the running turn instead of starting a new one, and is neither visible nor editable in our transcript.
- **An npm queue package:** not needed. The queue is a FIFO over an array, about 60 lines of model with rules specific to this chat. An npm search (2026-12-02, "input history up arrow") found no browser-side package for a chat input queue or prompt recall, only Node terminal readers (`read` 6.0.0, `@toiroakr/read-multiline` 0.4.3), which do not run in Obsidian's renderer.
- **CodeMirror's `history()`** (`@codemirror/commands` 6.11.2, MIT, last published 2026-11-25): edit undo, not prompt history. It is not a dependency, and the input is still a `<textarea>`.

So there is no new dependency.

### 12. No ADR

The queue is a behaviour of `chat-session` alone and constrains no other capability. The one cross-cutting rule, that turns never overlap, already exists. The seam for `prompt-recall` and the CodeMirror input is a function signature, recorded here and in `prompt-recall`'s design.

## Risks / Trade-offs

- [A held queue can surprise after Reconnect or a crash: the messages wait instead of going out] → Held blocks are labelled "Held", show Play and Edit, and "Queue held" is logged at info with the reason.
- [Logical lines, not visual ones: in a long first paragraph that wraps, Up anywhere in it takes back the queue instead of moving up a visual line] → It acts only when something is queued. Edit is the alternative. The CodeMirror input (roadmap row 15) can use visual lines (`EditorView.moveVertically`), and the decision function stays the same.
- [Selections dropped on a take-back of several messages] → The block shows each selection before it is taken back. Only the first returns (D-d). Editing one message with Edit keeps its own.
- [A message queued in a new conversation during the earlier turn's unconfirmed cancel is held, although that conversation had no failed turn] → It is a short window (under 0.5 s in the dev vault, 10 s at most). The block shows Play, and nothing is lost.
- [Moving the send body may break the turn tests] → Tests first: the turn-end and hold tests are written against `handleSendMessage()` as the entry point, which stays. The move keeps every line of the body.
- [Queue lost on reload] → Known gap (new row). It matches today's behaviour for the input text.
- [A message sent in the few ms while a finished turn is still saving (the button already reads Send) is queued during that turn, not sent directly] → Accepted (Christoph, 2026-12-02): it is held if that turn did not complete and sent if it did (D-c). The window is the duration of the save.

## Migration Plan

No stored data changes, so there is no migration and no `SETTINGS_VERSION` change. Rollback is reverting the change. Nothing persists.
