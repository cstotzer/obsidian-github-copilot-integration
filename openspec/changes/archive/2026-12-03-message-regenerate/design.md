# Design: message-regenerate

## Context

`message-edit` (archived `2026-12-03-message-edit`, ADR 0028) built everything a regenerate needs:

- each user message records `cli: { sessionId, eventId }` (`ChatMessage.cli`, `src/core/chat/types.ts:28`);
- core `planEdit`, `rewindResult`, `dropFrom` and `editDialogText` in `src/core/chat-session/message-edit.ts`;
- `ChatSessionManager.rewind(thread, eventId)` (`src/core/chat-session/session-manager.ts:321`) and `resetSession` (`:423`); `ChatThread.newSessionNext` makes the next send start a new session with the "earlier turns" divider;
- the flow `editMessage(deps, thread, messageId)` in `src/ui/chat/message-edit.ts:45` (plan, dialog, rewind or reset, drop, save, broadcast, input) behind `MessageEditDeps`;
- `plugin.messagesRemoved(id, { reset })` (`src/main.ts:543`) and the view's `messagesRemoved` (`src/chatView.ts:755`);
- the Edit icon in `MessageView.addActions` (`src/ui/chat/message-view.ts:101`), hidden by `copilot-turn-running` on the messages container (`src/chatView.ts:1132`, `styles.css:560`).

A turn is sent through `sendText` → `runTurnFor` (`src/chatView.ts:933`, `:972`), which pushes the user message and reply, records the prompt for recall, refreshes the title and builds the prompt with the note context read now (`buildPromptWithContext`). The queue (`src/core/chat/queue.ts`) queues text typed while `queue.turnRunning`.

Architecture (ADR 0011): decisions in `src/core/chat-session/` (pure, no Obsidian), the flow and icon in `src/ui/chat/`, wiring only in `src/chatView.ts`. No port is added; the change uses `CopilotSession.rewindTo` through `ChatSessionManager.rewind` and the existing `ConversationStore`.

**Status of decisions.** Decisions 1 (the icon on the last reply), 2 (rewind + resend, no dialog for a normal regenerate, input untouched), 3 (failures as in Edit) and 4's reset behaviour follow the rewind plan Christoph accepted on 2026-12-03 (`drafts/rewind-edit-resend.md`, split row 2). Decision 10 (the divider label in orange) was accepted by Christoph on 2026-12-03 ("include, orange"). Q1, Q3, Q4, Q5, Q6 and Decision 7 were accepted by Christoph on 2026-12-03 (gate P, 10:07Z: "all picks, drop the picker command, go"). The command "Edit an earlier message…" and its picker (formerly Decision 8, with Q2 about Esc Esc) were dropped from this change by the same answer and are left for the later change `message-edit-picker`. The notice texts of Decision 3, the dialog texts of Decision 4, prompt recall recording the resent text (Decision 2), the full-strength label colour (Decision 10) and the logging of Decision 9 were accepted by Christoph on 2026-12-03 (gate P round 2, 10:14Z: "update G1"), as was the held queue after a regenerate that ends without a send (Decision 7, G1). No decision is still Proposed.

## Goals / Non-Goals

**Goals:** retry the last reply in one click; Copilot forgets the old reply before the chat drops it; nothing changes when Copilot does not confirm; replies Copilot cannot rewind to still regenerate through a reset; the "earlier turns" divider label in the warning tone.

**Non-Goals:** see proposal.md "Out of scope". Also: no change to Edit's own behaviour, dialog or texts; no new stored field and no format bump; no new key binding; no command or picker to reach an earlier message (`message-edit-picker`).

## Decisions

### 1. Which reply offers Regenerate (accepted pick: last reply only; Q4 accepted by Christoph on 2026-12-03)

Core `regenerableReplyId(thread): string | null` in new `src/core/chat-session/message-regenerate.ts`: the id of the conversation's last message when it is an `assistant` message that is not `streaming` and the message before it is a `user` message; else null.

**Q4 (accepted by Christoph on 2026-12-03): any ended last reply, not only a completed one.** Completed, cancelled, failed, inactive, interrupted and stopped-unexpectedly replies all offer it: retrying a failed or cancelled reply is the most common reason to regenerate, and Edit already covers the same message without regard to the reply's status. A reply with no text of its own (cancelled before text) offers Regenerate but still no Copy or Insert. Alternative: only completed replies. Rejected: it hides Regenerate exactly where a retry helps most.

**A conversation that ends with a user message without a reply** (only from a crash between the two pushes, or hand-edited data; `runTurnFor` always pushes both): no Regenerate (nothing to replace); Edit on that message covers it. Alternative: Regenerate on the user message. Rejected as a second placement for a rare case.

**Showing it.** `MessageView` gains `setRegenerate(offered: boolean)`, which adds or removes a `refresh-cw` icon "Regenerate" (`copilot-message-regenerate`) after Copy and Insert; on a reply without text it creates the actions row with only this icon. The chat view calls it for the id `regenerableReplyId` returns, and clears it on the previous one, after `renderMessages`, after a turn's reply `finish`es and in `messagesRemoved`. While a turn runs, `.copilot-turn-running .copilot-message-regenerate { display: none }` hides it, as for Edit, and the handler returns early while a turn runs. A streaming reply is never the regenerable id.

### 2. Regenerate = rewind + resend (accepted pick)

New `src/ui/chat/message-regenerate.ts`, `regenerateReply(deps, thread, replyId)`:

1. Return when a turn runs or `planRegenerate(thread, replyId)` is null.
2. `planRegenerate` (core) gives `{ userIndex, text, edit: EditPlan, ask: boolean }`: `edit` is `planEdit(thread, <the reply's user message id>)` (so `removed` is 2 and `mode` is rewind or reset exactly as for Edit); `text` is that message's `content` as typed; `ask` is Decision 4.
3. When `ask`: the reset dialog (Decision 4); Cancel returns. Then the plan is checked again, as Edit does.
4. The shared step `forgetFrom(deps, thread, plan.edit)` (Decision 5): rewind or reset, drop, save at once.
5. Log (Decision 9), `deps.messagesRemoved(thread.id, { reset })`, then `deps.send(text)`, then `deps.busy(false)` (Decision 7).

The input, a draft in it and the selection chip are not touched (accepted pick). `deps.send(text)` is the chat view's `sendText(text, null)`, called directly and not awaited by the flow: model, queue handling after the turn, prompt recall and title are as for any send. It does **not** go through the busy/queue check (Decision 7), so the regenerate's own resend starts its turn and is never queued behind itself. Prompt recall records the resent text again, as for any send (accepted by Christoph on 2026-12-03; recall de-duplicates nothing today either).

**`sendOrQueue` is new.** Today the queue-or-send choice sits inline in `handleSendMessage` (`src/chatView.ts:893`), which also reads and clears the input and the selection chip. That choice moves into a new private helper `sendOrQueue(text, selection)` extracted from `handleSendMessage`: it queues (`queue.add`) when a turn runs **or a regenerate is busy**, else calls `sendText`. `handleSendMessage` keeps reading and clearing the input and calls it. The regenerate does not use it.

### 3. Failures as in Edit (accepted pick; texts accepted by Christoph on 2026-12-03)

`forgetFrom` returns null and the flow stops, sending nothing, when:
- the rewind outcome is `failed` (including `session-busy` and `turn-running`): notice "Could not regenerate this reply: Copilot did not rewind the conversation";
- the rewind rejects with `RuntimeNotRunning`: the error's message, as a send shows it;
- the rewind rejects otherwise: warn "Rewind failed" (as Edit) and the same notice.

A message typed while the rewind ran is then held in the queue (Decision 7).

### 4. Replies Copilot cannot rewind to (accepted behaviour; Q1 accepted by Christoph on 2026-12-03)

When `plan.edit.mode` is `reset` (`no-record`; `older-session`, which includes a thread with `newSessionNext` set), `forgetFrom` resets as Edit does: `resetSession`, `thread.newSessionNext = true`, drop, save. The resend then runs in a new session and, when messages remain before it, its reply starts with the existing "earlier turns" divider (message-edit Decision 6, unchanged).

**Q1 (accepted by Christoph on 2026-12-03): ask when the reset loses earlier turns, else not.** `ask = mode.kind === 'reset' && edit.index > 0`. A normal regenerate loses one reply, which the user is replacing anyway; a reset makes Copilot forget the whole conversation, which the user cannot see from the icon. When the reply's message is the conversation's first, the reset loses nothing beyond the reply, so no dialog. Alternatives: (a) never ask, as for a normal regenerate. Rejected: a silent loss of all context is the kind of surprise ADR 0014's warning style exists for. (b) Always ask on a reset. Rejected: a dialog that guards nothing.

Dialog (`confirmDialog`, warning style, ADR 0014; texts accepted by Christoph on 2026-12-03): title "Regenerate reply"; body "Regenerate this reply? Copilot cannot go back to just before this message, so its memory of this conversation is reset. The reply is removed and the message is sent again. This cannot be undone."; confirm "Reset and regenerate"; cancel "Cancel". Core `regenerateDialogText()` holds the texts.

**A session that can no longer be resumed** (rewind answers `not-resumable`): continues as a reset without asking (accepted by Christoph on 2026-12-03, with Q1), as message-edit Decision 5 accepted for Edit: this is known only after the rewind was tried, Copilot no longer has those turns anyway, so the reset loses nothing the user still had, and the new reply shows the divider. The spec states it as its own requirement ("A regenerate whose session can no longer be resumed continues as a reset"), apart from the record-based reset that asks first.

### 5. One shared "forget from here" step (Q6 accepted by Christoph on 2026-12-03)

**Q6 (accepted by Christoph on 2026-12-03): extract, do not duplicate.** `editMessage`'s middle part (rewind or reset, `not-resumable` → reset, drop, save) moves into `forgetFrom(deps, thread, plan, failedNotice)` in `src/ui/chat/message-edit.ts`, returning `null` (nothing changed) or `{ reset: { reason } | null, sessionId, eventsRemoved?, dropped }`. `editMessage` keeps its dialog, logs, broadcast and input; `regenerateReply` in `src/ui/chat/message-regenerate.ts` adds its own dialog, log and send. `RegenerateDeps` is `MessageEditDeps` without `hasDraft` and `setInput`, plus `send(text)` and `busy(on)` (Decision 7). The decisions (which reply, the plan, `ask`, the dialog text) are core's, in `src/core/chat-session/message-regenerate.ts`, reusing `planEdit`.

Alternatives: (a) a copy of the flow in `message-regenerate.ts`. Rejected: the rewind/reset/drop/save order is the part that must never drift between the two. (b) One flow with a mode flag. Rejected: the two differ in dialog, log, input and send; a flag would branch at every step. The refactor of `editMessage` is guarded by the existing `tests/message-edit.test.cjs` and `tests/chat-turns.test.cjs` edit cases, run first (task 1.1).

### 6. Context of the resent message (Q5 accepted by Christoph on 2026-12-03)

**Q5 (accepted by Christoph on 2026-12-03): the context of now, as a new send.** `ChatMessage` saves only the typed `content`; the active note and selection sent with the original are not stored. The resend goes through `buildPromptWithContext(text, null)`: the conversation's note context (`contextFile` or the active note with "auto include") as it is now, and **no selection** (the chip in the input belongs to the next typed message and stays there). The user sees the same prompt text again; nothing in the chat says which note went with it, as for any message today. Alternative: store the context with each message so a regenerate can resend it. Rejected here (new stored data, format question, note content in conversation files); listed under Out and as a new known gap candidate.

### 7. No overlap while the rewind runs (accepted by Christoph on 2026-12-03)

Between the click and the resend the rewind awaits the CLI. A message the user sends in that window must not land between the drop and the resend. The flow calls `deps.busy(true)` before the rewind; while busy, `sendOrQueue` (Decision 2) queues typed text as it does during a turn (`queue.add`), and after the regenerated turn completes the queue sends it as usual. The regenerate icon and Edit are hidden while busy (the chat view sets `copilot-turn-running` for it too).

**How the resend gets past the busy state.** The flow calls `deps.send(text)` (`sendText(text, null)`, which bypasses `sendOrQueue`'s check) **before** `deps.busy(false)`, in the same synchronous run: `sendText` → `runTurnFor` calls `setTurnRunning(true)` and `queue.turnStarted()` before its first `await`, so by the time `busy(false)` runs, `queue.turnRunning` is already true and there is no tick in which a typed message could slip past the queue. The flow does not await the turn. On every early return (no plan, Cancel, failed rewind, not running) `busy(false)` runs without a send. This keeps chat-session "Chat turns do not overlap".

**A regenerate that ends without a send holds the queue (G1, accepted by Christoph on 2026-12-03, gate P round 2, 10:14Z: "update G1").** Text typed in the busy window is `queue.add`ed while `queue.turnRunning` is false. When the regenerate then ends without a send (failed rewind including `session-busy`, `RuntimeNotRunning`, any other rejection), that text would sit in the queue neither held nor behind a running turn: never sent automatically, and without Play (Play needs held). So it ends as after any turn that does not complete: a non-empty queue becomes **held**, each held message shows Play, and nothing is sent automatically. When the regenerate does send, nothing changes: the queued text is sent after the regenerated turn completes.

How: core `ChatQueue` (`src/core/chat/queue.ts`) gains `hold(reason)`: when the queue is non-empty, not held and no turn runs, it becomes held and logs the existing info "Queue held" with `{ count, reason }`; otherwise it does nothing. The chat view's `busy(false)` handler calls `queue.hold('regenerate-failed')` when, after `busy(false)`, `queue.turnRunning` is false, then re-renders the queue. Because a resend sets `turnRunning` before `busy(false)` (above), this check is true exactly when the regenerate ended without a send. A queue that was already held before the click stays held unchanged (chat-controls "Queued messages stay"); a Cancel in the reset dialog cannot leave typed text behind (the dialog is modal, and `busy(true)` comes after it), and `hold` on an empty queue does nothing. Alternative: send the queued text at once when the regenerate fails. Rejected: no other non-completed ending sends queued messages; the user decides with Play.

### 8. (Dropped) The command "Edit an earlier message…"

Dropped from this change by Christoph on 2026-12-03 ("drop the picker command"), with Q2 (Esc Esc). The command, its picker (`SuggestModal`), `editableMessages`/`filterEditable` and the Esc Esc idea are left for the later change `message-edit-picker`. The number is kept so the other decisions keep theirs.

### 9. Logging (accepted by Christoph on 2026-12-03)

The flow logs through `deps.log` (the chat view's `chat-session` log, as Edit): info "Reply regenerated" after the drop and save of a rewind; info "Rewind not possible; session reset" (with reason, messages dropped) on a reset, the same line Edit logs. `ChatSessionManager.rewind` keeps its warn "Rewind failed", warn "Rewind cleanup failed" and warn "Session could not be resumed for a rewind". "Conversation rewound" is Edit's line and is not logged for a regenerate. A regenerate that ends without a send while messages are queued logs the existing queue line info "Queue held" from `ChatQueue.hold` with reason `regenerate-failed` (Decision 7); no new line.

### 10. The "earlier turns" divider label (accepted by Christoph on 2026-12-03: include, orange)

Christoph, 2026-12-03 09:52Z: "include, orange". `styles.css` (`.copilot-transcript-divider.is-not-resumed`, `:1048`) gains `--copilot-divider-label: var(--color-orange, var(--text-warning, var(--text-muted)));` and a rule `.copilot-transcript-divider.is-not-resumed .copilot-transcript-divider-label { color: var(--copilot-divider-label); }`. Full strength, not mixed with transparent (accepted by Christoph on 2026-12-03): the label is small text and must stay readable in light and dark themes; the line (45%) and glyph (80%) stay as they are. No colour literal, no red. The "Resumed" divider is unchanged.

### Libraries considered

`setIcon` (icon, used through `RenderContext.setIcon`), the existing `confirmDialog` (`src/ui/settings/confirm-modal.ts`, reset dialog). Nothing new.

## Log points

All from source `chat-session`; no prompt, reply or message text in any of them.

| Level | Text | Details | Where | New? |
| --- | --- | --- | --- | --- |
| info | Reply regenerated | conversation id, session id, events removed (when known) | `src/ui/chat/message-regenerate.ts`, after drop and save | new |
| info | Rewind not possible; session reset | conversation id, reason (`no-record`, `older-session`, `not-resumable`), messages dropped | `src/ui/chat/message-regenerate.ts` (and Edit's flow, unchanged) | reused |
| warn | Rewind failed | conversation id, session id, reason or error | `ChatSessionManager.rewind`; the flow for an unexpected rejection | reused |
| warn | Rewind cleanup failed | conversation id, session id, outcome, error | `ChatSessionManager.rewind` | reused |
| warn | Session could not be resumed for a rewind | conversation id, session id, error | `ChatSessionManager.rewind` | reused |
| info | Queue held | count, reason `regenerate-failed` | `ChatQueue.hold` (`src/core/chat/queue.ts`), called by the chat view when a regenerate ends without a send and messages are queued | reused (new reason) |

Each gets a regenerate case with the recording Log in `tests/message-regenerate.test.cjs` (the reused manager lines are already tested in `tests/chat-session-manager.test.cjs`; the regenerate cases check that the flow produces them and adds no text). "Queue held" with reason `regenerate-failed` gets a `hold` case in `tests/chat-queue.test.cjs` and a chat-view case in `tests/chat-turns.test.cjs`.

## Evidence

Line numbers are today's on `release/1.5` at 73ec5fa.

| Requirement | Planned code | Test |
| --- | --- | --- |
| chat-controls: The last reply offers Regenerate | `src/core/chat-session/message-regenerate.ts` (`regenerableReplyId`); `src/ui/chat/message-view.ts:101` (`setRegenerate`); `src/chatView.ts:689` (`renderMessages`), turn end, `:755`; `styles.css:560` | `tests/message-regenerate.test.cjs`, `tests/message-view.test.cjs`, `tests/chat-turns.test.cjs`, `tests/chat-styles.test.cjs` |
| chat-controls: Regenerate replaces the last reply with a new one | `message-regenerate.ts` (`planRegenerate`); `src/ui/chat/message-regenerate.ts`; `src/ui/chat/message-edit.ts:56` (`forgetFrom`); `src/chatView.ts:893` (`handleSendMessage`; new helper `sendOrQueue` extracted from it, busy state; the resend calls `sendText` directly, `:933`) | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs`; integration `session-rewind` (rewind then a new turn) |
| chat-controls: A regenerate Copilot does not confirm changes nothing | `src/ui/chat/message-regenerate.ts`, `forgetFrom`; `src/core/chat/queue.ts` (`hold`), the chat view's `busy(false)` handler (held queue after no send) | `tests/message-regenerate.test.cjs`, `tests/chat-queue.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: Regenerating a reply Copilot cannot rewind to resets … | `message-regenerate.ts` (`ask`, `regenerateDialogText`), `forgetFrom` | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: A regenerate whose session can no longer be resumed continues as a reset | `forgetFrom` (`not-resumable` → reset, no dialog) | `tests/message-regenerate.test.cjs`, `tests/message-edit.test.cjs` (`forgetFrom` cases) |
| chat-session: A resumed session is marked in the reply ("earlier turns" label) | `styles.css:1048` | `tests/chat-styles.test.cjs` |
| chat-session: Regenerates are logged without message text | `src/ui/chat/message-regenerate.ts` | `tests/message-regenerate.test.cjs` (recording Log) |
| conversation-history: An edited conversation is saved at once (regenerate) | `forgetFrom` (save before `send`) | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs` |

Untested without Obsidian or the CLI: that the agent really forgot the old reply and kept earlier turns (UI check; the mechanism is covered by `tests-integration/session-rewind.test.cjs`), the icon's and the label colour's look in light and dark (UI check, taste is human); a session Copilot can no longer resume (hard to produce by hand; covered by the fake-deps cases). No new integration test: regenerate is a rewind followed by an ordinary send, which `session-rewind.test.cjs` already does (rewind at turn 2 of 3, then a new turn).

## Risks / Trade-offs

- [The same conversation in two chat views] → the second view still offers Regenerate while the first runs a turn; the CLI answers `session-busy`, the notice shows and nothing changes (as Edit, known gap extended).
- [Note edits and todos from the old reply stay] → the new reply may make the same edit again. **Q3 (accepted by Christoph on 2026-12-03): no dialog, also when the old reply applied note edits.** A repeated write does not necessarily show a card: a rewind keeps the Copilot session, and session approvals live per session in core (`PermissionBroker`), so an earlier "Allow for this session" still covers the repeated write and it runs without a card (a reset starts a new session and a new broker, so there it asks again). The user who regenerates sees the new reply's tool calls in the transcript, as for any agent write. A dialog on every regenerate after a write would make the one-click retry a two-click one for the common "rewrite that paragraph" case, where the repeated write is what the user wants. Alternative: a dialog only when the reply has a succeeded `vault_create_note`/`vault_edit_note` call. Rejected for now; can be added if the UI check shows confusion.
- [The resend uses the context of now] → a regenerate after switching notes sends another note than the original (Decision 6; known gap candidate).
- [The save of the dropped conversation fails] → as Edit: the save-failed notice; the resend still runs and its turn saves again.
- [`history.rewind` changes] → every regenerate fails with the notice; the existing AGENTS.md pitfall and `session-rewind.test.cjs` cover it.

## Migration Plan

None: no settings migration, no conversation format change, nothing new stored, no version bump.

## Platforms

No platform difference: the rewind is an RPC on the existing connection (TCP on Windows, stdio on macOS and Linux); the icon and the dialog are Obsidian UI.

## Open Questions

None. Q1 and Q3 to Q6 and Decision 7 were accepted by Christoph on 2026-12-03; Q2 (Esc Esc) was dropped with the picker command (`message-edit-picker`).
