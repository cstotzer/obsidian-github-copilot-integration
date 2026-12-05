# Design: gap-cleanup-2

## Context

See proposal.md for why. Three fixes, read at `release/1.5` `58c2e3e`:

- **(a)** `MessageList` (`src/ui/chat/message-list.ts`) keeps a `pinned` flag that only a move up away from the end clears (`nextPinned`, :23-27), and one `ResizeObserver` (:70-76) that scrolls a pinned list to its end and lays out the context labels of every view. `show()` observes only user messages (:143). A reply follows new content only through `scrollToBottom()` after a render (:159, :165), which checks `isNearBottom` (40 px) at that moment; an image or note embed that loads later grows the reply with no render, so nothing scrolls. `renderAll()` disconnects the observer (:97) and observes again through `show()`. `show()` destroys a message's earlier view (:137) but does not unobserve its element.
- **(b)** `CopilotChatView.onClose` (`src/ui/chat/chat-view.ts:268-288`) saves the held conversations (:275-276), then awaits `sessionManager.closeAll()` (:279; denies the cards with `closed`, then disconnects every session), then aborts the turn (:282). The turn is still `running` in `runTurn` (`src/core/turn/run-turn.ts`) while the session disconnects; the CLI ends the turn and `runTurn` sees `session.idle` in phase `running`, which is a completed turn (:199-201). `SendFlow.runTurnFor` (`src/ui/chat/send-flow.ts`) then finishes the reply as completed and saves it. `Conversations.leave` (`src/ui/chat/conversations.ts:141-156`) uses the order deny, abort, close (`void closeSession`), so a switch saves the reply as cancelled.
- **(c)** `mapBody` maps `session.error` to `{ type: 'error', message }` only (`src/adapters/sdk/session.ts:122`); the core event has no other field (`src/core/turn/events.ts:119`). `runTurn` ends the turn as `failed` with the message (`run-turn.ts:196-198`); `TurnResult` has `status`, `text`, `error`, `cancelConfirmed`, `runtimeLost`. `EditorActions.run` shows `Copilot error: <message>` for every failure (`src/ui/editor/editor-actions.ts:216-218`) and the empty-reply notice only for a completed empty reply (`:250-256`, `completedReplyText` in `src/core/actions/run.ts`). The SDK's `ErrorData` has `errorType: string` (required) and `errorCode?: string` (`node_modules/@microsoft/copilot-sdk/dist/generated/session-events.d.ts:2706-2722`).

## Goals / Non-Goals

**Goals:** a pinned chat stays at the end whatever grows; a closed view's reply is never saved as completed and its turn ends in milliseconds when the CLI answers; the CLI's no-response failure is recognised from its fields, never its text, and only the editor actions act on it.

**Non-Goals:** a turn that outlives its view; a change to the 40 px follow rule; a notice for any other error type; a change to the chat's error display.

## Decisions

### Decision 0 (Accepted). What Christoph accepted

Christoph accepted the brief's picks 1 to 6 on 2026-12-05 in the BRIEF thread at 22:19Z ("all ok then, brief accepted"):

1. **Replies follow late growth (Accepted).** `MessageList` observes reply views as well as user messages, with the same pinned rule; a user who scrolled up is not pulled down.
2. **Closing a view cancels its turn the way a switch does (Accepted).** Deny the open cards, abort the turn, close the sessions; save once the turn has ended, waiting only a short time; the reply keeps its text and is cancelled; running tool blocks show a cancel reason; only the closing view; a two-view test; background chats out of scope. *Deviation, accepted by Christoph on 2026-12-05 (gate P):* the sessions close after the turn has ended (at most `CLOSE_WAIT_MS` = 2,000 ms), not right after the abort, because a probe on CLI 1.0.117 shows that closing right away stops the CLI from confirming the cancel (Decision 3).
3. **The no-response type reaches the editor action (Accepted).** The adapter maps `errorType` (and `errorCode`); `runTurn` carries it; the editor action shows the empty-reply notice for the no-response type and logs it; every other failure keeps "Copilot error: …"; the chat is unchanged; an integration test pins the values.
4. **Finding the value (Accepted).** Match on `errorType` and, when present, `errorCode`; never on the message text. The value was found by triggering the case (Decision 9), so the integration test runs the real case and a unit test uses the recorded payload.
5. **The owed empty-reply check (Accepted).** The case triggers reliably (5 of 5 runs), so VERIFY runs it in the dev Obsidian (task 5.3).
6. **No new known gaps (Accepted).** Two findings are planned as tasks (Decisions 1 and 6).

At gate P, Christoph accepted the review's picks on 2026-12-05 at 22:44Z: the deviation in pick 2 (Decision 3), Decisions 1 to 10 as proposed (Q1 to Q6), and the review's findings F1 to F4 fixed in this change (Decisions 3 and 11, the Texts table, the editor-actions delta). Each decision below marked Accepted is accepted by Christoph on 2026-12-05 (gate P), including the order F2 asked for in Decision 3. Decision 11 (unload, and the save after a destroyed view) designs the fixes of F1 and F3 that Christoph asked for. At the gate P re-review, Christoph accepted Decision 11 as written (Q7) with the review's finding F5 applied (a Reconnect keeps Stop's wording; the stop's cause is passed to `beforeStop`), on 2026-12-05 at 22:53Z: Decision 11 is accepted by Christoph on 2026-12-05 (gate P).

### Decision 1 (Q1, Accepted). Every shown message is observed, for as long as it is shown

**Pick:** `show()` observes every message's element, reply or user message, from the moment it is shown. It stops being observed when its view is replaced (`show()` of the same id unobserves the old element before destroying it, a fix of the found leak), when `renderAll()` disconnects the observer before drawing again, and on `detach()` (view closing). Not only the streaming reply and the last one: a reopened conversation (`renderAll()` then a forced scroll) has replies whose images load after the scroll, which is the same gap, and any reply's embed can load late after a re-render.

**The callback:** scrolls to the end while `pinned`, as today. `layoutContext()` runs only for user-message views whose element is among the callback's resized entries (a user message's labels depend only on its own width), instead of every view on every resize. A user message resized by a window resize is among the entries, so the labels still follow.

**Cost:** one `ResizeObserver` with one target per shown message. The browser batches resize notifications to at most one callback per frame; while a reply streams, its growth gives one callback per frame, which does one `scrollTop` write when pinned. The per-callback work no longer grows with the number of messages (only resized entries are touched), so a long conversation costs about what a short one does. No measurement code is added.

**Alternative:** observe only the streaming reply and the last reply. Rejected: misses reopened conversations and costs the same bookkeeping.

### Decision 2 (Accepted). The late-growth rule goes into "The reply streams into the chat"

No chat-session requirement describes how replies follow new content; "A long message with embeds" sits in "The user's message is rendered as Markdown", which is about rendering a user message. The delta MODIFIES "The reply streams into the chat" with one sentence and three scenarios (late embeds, a reopened conversation, a user who scrolled up). The 40 px rule stays unspecified, as before (out of scope).

### Decision 3 (Q2, Accepted). The close order and its time limit

`onClose` stops what watches the view, then runs the view's shared close sequence `endSessions('close')` (Decision 11; `resetSessions(cause)` before an unload or a restart runs the same sequence), then destroys the view. In this order (F2, accepted by Christoph on 2026-12-05 (gate P): no await between the deny and the abort, and the safety-net save only after the abort):

1. `context.stop()`, the reviews unsubscribed, `messageList.detach()` (as today; `onClose` only).
2. `sessionManager.denyAllOpenPermissions('closed')` (new: today's first half of `closeAll()`, without the disconnect): every open card of the view is denied as closed.
3. In the same synchronous block: `const ended = this.sendFlow.whenTurnEnded()`, then `run.abortTurn(new ChatClosed())` (close and unload; a restart aborts with `sendFlow.abort()` instead, Stop's abort, Decision 11). `whenTurnEnded()` resolves after `runTurnFor` has finished the reply and saved it (immediately when no turn runs). The abort puts `runTurn` into its `ending` phase synchronously (the signal's listener), so from here a `session.idle` is a confirmed cancel and the reply can only end `cancelled`. The cancel waits on no disk I/O.
4. Start the safety-net save of the held conversations (`onClose`: always, as today; on unload and on a restart: only when a turn was running), without awaiting it before step 5. It is called after the abort but before the turn can end (that needs at least a later event), so it is queued before `runTurnFor`'s own save. If Obsidian quits before `runTurnFor`'s save, this save stands and the reply loads as interrupted (conversation-history, Decision 5 below).
5. Wait for `ended` or `CLOSE_WAIT_MS` (2,000 ms), whichever comes first, together with the safety-net save.
6. `await sessionManager.closeAll()` (denies again, a no-op, and disconnects).
7. Log `Chat closed during a turn` when a turn was running, on a close or an unload only (Log points; a restart logs nothing new).
8. `onClose` only: destroy the message views, the status line and the input (as today), and set `statusLine` to `null`.

**Why the sessions close after the turn (deviation from the brief's order):** a probe against CLI 1.0.117 (scratch script outside the repo, 3 runs, `claude-sonnet-5.5`) called `session.abort()` and then `session.disconnect()` at once, mid-reply: in all 3 runs the CLI sent `assistant.idle` and `session.shutdown` within 7 ms but **never `session.idle`**, which is what `runTurn` waits for. The turn would end only at `ABORT_CONFIRM_MS` (10 s), unconfirmed. Without the disconnect the CLI confirms a cancel in milliseconds (`tests-integration/turn-lifecycle.test.cjs`, run 2026-12-05: "confirm time 6 ms").

**Why 2,000 ms:** about 300 times the observed confirm time, so a slow machine still confirms; short enough that closing a pane or unloading never waits noticeably. Obsidian does not await view closes on unload (`main.ts:591`, and the brief), so a longer wait buys nothing.

**When the limit runs out:** the sessions close and the view is destroyed; `runTurn` is already ending as cancelled and its own 10 s confirm timer ends the turn unconfirmed; `runTurnFor` then finishes the reply as cancelled and saves it, after the view's message views are gone (Decision 11 shows that this save still runs). When Obsidian quits first, step 4's save stands (interrupted). The reply is never saved as completed in either case.

**How the save knows the view closed:** it does not need to. `runTurnFor`'s own save after `finishReply` is the save; the abort reason `ChatClosed` on the turn's signal tells `finishReply` the cause (Decision 4).

**Reuse of the cancel path:** the turn ends through the same `runTurn` cancel (`startEnding('cancelled')`), `finishReply` and save as Stop and a switch. `leave()` itself is not reused: it also takes the queue back into the input, ends the prompt walk and accepts reviews, and a close must not accept reviews (turn-review, Decision 9).

**Replies saved before this change** as `completed` but cut off load unchanged; no migration.

**Two views:** each view has its own `ChatSessionManager` and `ChatRunState` (`chat-view.ts:77`), so `onClose` only touches its own; a two-view test (task 3.4) pins it.

### Decision 4 (Q3, Accepted). Running blocks of a closed chat read "cancelled: chat closed"

**Pick:** reuse the existing ending `CANCELLED.closed` (`src/core/chat/transcript/ending.ts:68`): reason "cancelled: chat closed", detail "The chat was closed." Cards denied by a close already show it. `ReplyOutcome` (`reducer.ts`) gains `cause?: 'chat-closed'`; `replyOutcome(result, signal.reason)` (`turn-messages.ts`) sets it when the reason is a `ChatClosed` (checked by name, like `isRuntimeLost`); `finish()` uses `CHAT_CLOSED_WHILE_RUNNING` instead of `TURN_ENDED_WHILE_RUNNING` for running tools and sub-agents then. The reply's note stays "Cancelled".

`ChatClosed` lives in `src/core/chat/run-state.ts` next to `abortTurn`, with `isChatClosed()`. **Not** the switch's wording: "conversation switched" would be wrong for a close, and the switch's running blocks keep "cancelled: turn stopped" (out of scope).

### Decision 5 (Accepted). conversation-history: "interrupted" is for a quit, not a close

"A reply saved while it ran shows as interrupted" names "the chat view closes" as an example. After this change a close saves the reply as cancelled, so the delta names a quit as the example and adds a scenario for a closed view. `readMessage` (`src/core/conversation-history/format.ts:109-139`) is unchanged.

### Decision 6 (Q6, Accepted, new). Leaving a conversation closes its session once its turn has ended

**Found:** `leave()` closes the session right after the abort (`void closeSession`, `conversations.ts:153`), so by the probe in Decision 3 the CLI never confirms the cancel; the turn ends after 10 s. Meanwhile the view's run state still has a turn, so the new conversation's button stays disabled and a message typed in it is queued, then held when the turn ends not completed ("Chat turns do not overlap"). `deleting()` (`:100-112`) closes at once as well.

**Pick:** `leave()` denies and aborts as today, then closes the session once the left turn has ended: `void this.deps.turnEnded().then(() => this.deps.sessions().closeSession(id, 'left'))`, where `turnEnded` is `SendFlow.whenTurnEnded()`; with no running turn it closes at once, as today. `deleting()` awaits that same promise before its own `closeSession` and `whenClosed`, so a deleted conversation's session is still closed before the store deletes it. The bound is `runTurn`'s own 10 s confirm timer; with the CLI's usual confirm it is milliseconds. Spec: the two switch requirements say "close the conversation's session once the turn has ended".

**Why in this change:** the switch is the cancel path (b) copies (brief), the root cause is the same, and Christoph asked for findings in these areas to be fixed here. Two tasks (3.5, and its share of 1.2).

### Decision 7 (Q4, Accepted). Field names, and what counts as "no response"

- Core `error` event (`events.ts`): `{ type: 'error'; message: string; errorType?: string; errorCode?: string }`. The adapter sets `errorType` when `data.errorType` is a non-empty string and `errorCode` when `data.errorCode` is one; a sub-agent's `session.error` stays unmapped.
- `TurnResult` (`run-turn.ts`): `errorType?: string`, `errorCode?: string` from the event that failed the turn, and `replyEmpty?: true` when the main agent sent at least one `message` event and every one had empty content, and no text was streamed. Set on the `failed` result only.
- **No response** (`isNoResponse(result)` in `src/core/actions/run.ts`): `status === 'failed'`, `errorType === 'query'`, `errorCode` absent, `replyEmpty === true`, not `runtimeLost`. Any other combination, an unknown or missing `errorType`, or an `errorCode`, keeps today's "Copilot error: …".
- Only `EditorActions` reads it. The chat's `replyOutcome` and its error note are unchanged.

**Why `replyEmpty` as well:** the SDK documents `errorType` "query" as a general category ("Category of error (e.g., … "query")") and says other terminal query failures may carry codes or none. Matching "query" alone could turn a network or server failure into "the reply was empty". The no-response case is the one in which the model answered with an empty message first (Decision 9's event order).

### Decision 8 (Accepted). The editor action's notice and log

In `EditorActions.run`, after `runTurn`: when `isNoResponse(result)`, no error notice and no `Copilot SDK error:` line; in the `finally` block, the empty-reply branch runs for `completedReplyText(result) === ''` **or** `isNoResponse(result)`: the same notice and the info line, which gains `errorType` for the no-response case. Nothing is inserted, no diff opens.

### Decision 9 (Q4 evidence, Accepted). The no-response values, and how they were found

A scratch script outside the repo (`CopilotClient` on the installed CLI 1.0.117, protocol 4, stdio, a session with no tools, a system message asking for no output, prompt "Output nothing at all. Your entire reply must be empty."), run on 2026-12-05:

| Model | Runs | `session.error` data (stack dropped) | Before it |
| --- | --- | --- | --- |
| `auto` | 3 of 3 | `{"errorType":"query","message":"No response was returned. Send your message again to retry."}` | main-agent `assistant.message` with `content` "" and 0 `toolRequests` |
| `claude-sonnet-5.5` | 2 of 2 | same | same |

No `errorCode` in any run; `session.idle` follows the error. The message is the CLI's fixed text; it sits in the native runtime (`~/.copilot/pkg/darwin-arm64/1.0.117/prebuilds/darwin-arm64/runtime.node`), not in the JavaScript bundle, so the source could not be read for the type. The integration test (task 4.4) runs this case and asserts the event order and fields; the unit tests use the recorded payload.

### Decision 10 (Q5, Accepted). No ADR

Carrying `errorType`/`errorCode` is a mapping in the adapter under ADR 0019; the close order and the observer stay inside chat-session and follow ADR 0011's layers. Nothing constrains another capability. The AGENTS.md pitfall (task 4.4) records the one CLI dependency: re-run the no-response integration test after every CLI update.

### Decision 11 (F1, F3 and F5, Accepted). Unload and restart run the same close sequence, and the turn's save survives a destroyed view

Accepted by Christoph on 2026-12-05 (gate P), with F5 (the restart cause) applied.

**Unload today:** `RuntimeManager.shutdown()` runs `beforeStop` → `ChatViews.resetSessions()` → `CopilotChatView.resetSessions()` for every view still in the workspace (`src/main.ts:426`, `src/ui/chat/chat-views.ts:142-144`, `src/ui/chat/chat-view.ts:462-466`, `src/core/runtime/manager.ts:369-399`). It calls `sessionManager.closeAll()` first and `sendFlow.abort()` after it: the order (b) fixes, plus Stop's "Request aborted" notice. Obsidian closes the plugin's views on unload as well, so `onClose` can run before, after or alongside it; `ChatViews.list()` reads the workspace leaves, so whether a closing view is still listed depends on Obsidian's unload order. A stop before a restart runs the same `beforeStop` (`RuntimeManager.reconnect()` and `stop()` → `stopStep()` → `runBeforeStop()`). A settings restart waits for running turns (`beginActivity`, `onSettingsSettled`), so it normally finds none; a user-triggered Reconnect does not wait, and runtime-connection "Reconnect restarts the connection with the current settings" cancels the running chat turns (F5).

**Pick: one sequence, run once per view at a time.** `CopilotChatView.endSessions(by: 'close' | 'unload' | 'restart')` holds steps 2 to 7 of Decision 3. `onClose` calls `endSessions('close')`; `resetSessions(cause)` calls `endSessions(cause)` and no longer calls `closeAll()` then `sendFlow.abort()`. While a sequence runs, a second call returns the same promise, so the order runs once, the sessions close once and one log line at most is written. A call after it has settled runs again and finds nothing to do (no card, no turn, an empty session manager).

**The cause (F5).** `RuntimeManagerOptions.beforeStop?: (cause: 'unload' | 'restart') => Promise<void>`: `shutdown()` passes `'unload'`, `stopStep()` (used by `stop()` and `reconnect()`) passes `'restart'`. `main.ts` passes it to `ChatViews.resetSessions(cause)`, which passes it to each view's `resetSessions(cause)`. Each path then words the end of the turn as follows:

| Path | Abort | Running blocks | "Request aborted" notice | Log line `Chat closed during a turn` |
| --- | --- | --- | --- | --- |
| Close (`onClose`) | `run.abortTurn(new ChatClosed())` | "cancelled: chat closed" | no | yes, `by: 'close'` |
| Unload (`'unload'`) | `run.abortTurn(new ChatClosed())`: the view closes too | "cancelled: chat closed" | no | yes, `by: 'unload'` |
| Restart (`'restart'`: Reconnect, a stop) | `sendFlow.abort()`, as Stop: no `ChatClosed` reason | "cancelled: turn stopped" | yes, as today | no (nothing new logged; runtime-connection already logs the restart) |

All three use the same order: deny the cards, abort, wait up to `CLOSE_WAIT_MS` for the turn, then close the sessions. On a restart this order means the CLI confirms the cancel before the sessions close and before `stopStep()` stops the CLI, so the reply is saved as cancelled; the view stays open. When an unload's `onClose` and `resetSessions('unload')` join one sequence, the first call's cause decides the log line's `by`.

**Unload in either order:**

| Order | What happens | Last save written | Reply loads as |
| --- | --- | --- | --- |
| `beforeStop` first (the view is still listed) | `resetSessions` runs the sequence: deny, abort, wait for the turn (≤ 2 s), close. `shutdown()` awaits `beforeStop`, so the CLI still runs and confirms the cancel; `runTurnFor` saves the reply as cancelled before the CLI stops. A later `onClose` joins the running sequence or runs an empty one; its safety-net save writes the conversation as it is then (cancelled). | `runTurnFor`'s, or `onClose`'s later one with the same reply | cancelled |
| `onClose` first (the view is no longer listed) | `onClose` runs the sequence; `beforeStop` does not see the view, so the CLI can stop during the wait. No `session.idle` comes; `runTurn`, already ending as cancelled, ends at its 10 s confirm timer, and `runTurnFor` saves the reply as cancelled. | `runTurnFor`'s | cancelled, if the Obsidian process still runs then |
| Both at once | The second call joins the first sequence. | as above | cancelled |
| Obsidian quits before the turn has ended | Only the safety-net save (step 4) was written. | the safety-net save | interrupted |

**Which save wins:** the conversation store writes one file's saves in call order, a waiting write takes the newer text, and each save takes the conversation's text when it is called (`ConversationStore.save`/`enqueue`). The safety-net save is called in the same block as the abort, before the turn can end; `runTurnFor`'s is called after `finishReply`. So the last write holds the cancelled reply whenever `runTurnFor`'s save runs.

**Never completed:** a reply is saved as completed only when `runTurn` sees `session.idle` in phase `running`. After step 3 the phase is `ending` with status `cancelled`: a `session.idle` and the confirm timer both end it as cancelled, and a later `RuntimeLost` cannot reach it, because the turn's signal is already aborted. The safety-net save holds a reply that was still running, which loads as interrupted.

**F3: the turn's save after the view is destroyed.** When the 2 s wait runs out, step 8 destroys the view before the turn has ended. Read at `58c2e3e`, the calls `runTurnFor` makes after the turn (`src/ui/chat/send-flow.ts:270-279`) are safe then: `renderReply`, `updateMessageContent` and `refreshRegenerate` look the reply up in `MessageList.views`, which `destroy()` cleared, so they only reach `scrollToBottom`, which reads and sets the scroll position of the list's (detached) element; `statusLine()?.stop` is skipped once step 8 sets `statusLine` to `null`. Nothing pins that, so the save no longer depends on it: `runTurnFor` runs `finishReply`, sets `updated` and **starts** `deps.save` before the UI updates, and awaits the save after them. A UI update that throws can no longer drop the save; what is written is unchanged, because the save takes the text when it is called and `finishReply` has already run. Tests: task 3.2 (a throwing `renderReply` after the turn still saves the reply), task 3.3 (the time-out goes through the real `onClose` destroy and the reply is saved as cancelled), task 3.6 (unload).

## Texts

| Where | Text |
| --- | --- |
| Running tool or sub-agent block of a closed chat | row "cancelled: chat closed", detail "The chat was closed." (existing `CANCELLED.closed`) |
| Editor action, no response | `Copilot's reply was empty. Nothing changed.` (existing) |
| Editor action, any other failure | `Copilot error: <message>` (existing, unchanged) |

## Log points

| Source | Level | Text | Details | Redaction | Test |
| --- | --- | --- | --- | --- | --- |
| `chat-session` (the view's `host.log('chat-session')`) | info | `Chat closed during a turn` | `{ conversation: <id>, ended: <boolean, the turn ended within CLOSE_WAIT_MS>, by: 'close' \| 'unload' }` (Decision 11; not written on a restart) | ids only; no message text | tasks 3.3, 3.6 |
| `editor-actions` | info | `Action reply empty, nothing inserted` (existing) | `{ action, model }`, plus `errorType` for the no-response case | no reply, prompt, note or error message text | task 4.3 |
| `editor-actions` | error | `Copilot SDK error:` (existing) | not logged any more for the no-response case | — | task 4.3 |

No log point for (a).

## Libraries considered

None needed. Reused: `ResizeObserver` (already used), `CANCELLED.closed`, `completedReplyText`, the abort-reason pattern of `RuntimeLost`.

## Evidence table (baseline requirements this change touches)

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| chat-session: a growing user message keeps a pinned view at the end; scrolled up, it is not pulled down | `message-list.ts:62-77, 143` | `message-list.ts` `attach`, `show` | `chat-turns.test.cjs:2884, 2895`, `message-list.test.cjs:140`; task 1.1 adds a direct `MessageList` case |
| chat-session: closing a view denies cards, closes sessions, cancels the turn | `chat-view.ts:268-288` | `chat-view.ts` `onClose` (Decision 3) | `chat-turns.test.cjs:1665` (asserts today's order; rewritten in task 3.3), `:1598`, `:1624` |
| chat-session: closing the view ends its sessions "including when the plugin unloads" | `chat-view.ts:462-466` `resetSessions` (close, then abort), `chat-views.ts:142`, `main.ts:426` | `chat-view.ts` `endSessions`, shared by `onClose` and `resetSessions` (Decision 11) | none for the turn's saved status on unload; task 3.6 adds it |
| runtime-connection: Reconnect cancels running chat turns and closes the chat sessions before the old CLI stops | `manager.ts` `reconnect`, `stopStep`, `runBeforeStop`; `main.ts:426`; `chat-view.ts:462-466` | `manager.ts` passes the cause to `beforeStop`; `endSessions('restart')` (Decision 11, F5) | `runtime-manager.test.cjs:130` (order only); task 3.6 adds the cause and the Reconnect-during-a-reply case |
| chat-session: Stop marks the reply cancelled, running tools stopped | `send-flow.ts` `runTurnFor`, `turn-messages.ts` `finishReply`, `reducer.ts` `finish` | same, with the cause (Decision 4) | `chat-turns.test.cjs:1302` |
| chat-session: a new conversation or switch cancels the turn, the reply stays cancelled | `conversations.ts:141-156` | `conversations.ts` `leave`, `deleting` (Decision 6) | `chat-turns.test.cjs:1681, 1706, 1765, 2656, 2671, 2999` (`:1681` asserts the close right after the deny; rewritten in task 3.5); task 1.2 checks the cancelled status of the switch case |
| editor-actions: a failed action shows "Copilot error: …" and changes nothing | `editor-actions.ts:216-218` | same, except no-response | `chat-turns.test.cjs:4179` (notice text not asserted); task 1.3 adds it |
| editor-actions: a completed empty reply shows the empty-reply notice | `editor-actions.ts:250-256` | same branch, also for no-response | `chat-turns.test.cjs:4132, 4166` |
| chat-session: `session.error` fails the turn with its message | `session.ts:122`, `run-turn.ts:196-198` | same, plus the fields | `sdk-session.test.cjs`, `turn-runner.test.cjs:126` |

## Architecture (ADR 0011)

- Core: `src/core/runtime/manager.ts` (the `beforeStop` cause), `src/core/turn/` (event and result fields), `src/core/chat/` (`ChatClosed`, the cause), `src/core/chat/transcript/` (`finish`), `src/core/chat-session/session-manager.ts` (`denyAllOpenPermissions`), `src/core/actions/run.ts` (`isNoResponse`). No port changes shape except the optional event fields.
- Adapters: `src/adapters/sdk/session.ts` (mapping).
- UI: `src/ui/chat/` (observer, close order and `endSessions`, `whenTurnEnded`, the save before the UI updates in `runTurnFor`, `leave`), `src/ui/editor/editor-actions.ts` (notice).
- Platform: nothing differs between Windows, macOS and Linux; the probe ran on macOS (stdio). The close order does not depend on the transport.

## Risks / Trade-offs

- [The CLI's other no-response text, "No response was returned because static system messages and tool definitions exceed this model's context budget.", may share `errorType` "query" and an empty message] → It would show "the reply was empty"; for an editor action with no tools that budget is not reached in practice. The integration test pins today's case; a CLI update re-checks it (AGENTS.md).
- [A later CLI sends an `errorCode` for no response] → The action shows "Copilot error: …" again, today's behaviour; the integration test fails and says so.
- [Observing every message costs layout work in very long conversations] → Only resized entries are touched (Decision 1); VERIFY scrolls a long conversation and checks the console.
- [The deferred close in `leave()` keeps a session open a few milliseconds longer] → It is forgotten only when the close runs; a send in that conversation meanwhile is queued anyway, because the turn has not ended.
- [On unload the CLI stops while a closed view waits for its turn (the view is no longer listed)] → The turn ends at its 10 s confirm timer as cancelled and is saved then; if Obsidian quits sooner, the reply loads as interrupted (Decision 11).
- [Obsidian quits after step 4 of the close and before the turn has ended] → The reply loads as interrupted, as today; never as completed.

## Migration Plan

No settings migration; no stored-format change. Rollback is reverting the PR.

## Open Questions

None. Q7 (Decision 11) was accepted by Christoph on 2026-12-05 (gate P), with F5 applied.
