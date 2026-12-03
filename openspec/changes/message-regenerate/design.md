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

Architecture (ADR 0011): decisions in `src/core/chat-session/` (pure, no Obsidian), the flows, icon and picker in `src/ui/chat/`, the command in `src/main.ts`, wiring only in `src/chatView.ts`. No port is added; the change uses `CopilotSession.rewindTo` through `ChatSessionManager.rewind` and the existing `ConversationStore`.

**Status of decisions.** Decisions 1 (the icon on the last reply), 2 (rewind + resend, no dialog for a normal regenerate, input untouched), 3 (failures as in Edit), 4's reset behaviour and 8 (the command and its picker running Edit) follow the rewind plan Christoph accepted on 2026-12-03 (`drafts/rewind-edit-resend.md`, split row 2). Decision 10 (the divider label in orange) was accepted by Christoph on 2026-12-03 ("include, orange"). Everything else is **Proposed**, including all of Q1 to Q6 below.

## Goals / Non-Goals

**Goals:** retry the last reply in one click; Copilot forgets the old reply before the chat drops it; nothing changes when Copilot does not confirm; replies Copilot cannot rewind to still regenerate through a reset; reach any sent message for Edit without scrolling; the "earlier turns" divider label in the warning tone.

**Non-Goals:** see proposal.md "Out of scope". Also: no change to Edit's own behaviour, dialog or texts; no new stored field and no format bump; no new key binding.

## Decisions

### 1. Which reply offers Regenerate (accepted pick: last reply only; Q4 Proposed)

Core `regenerableReplyId(thread): string | null` in new `src/core/chat-session/message-regenerate.ts`: the id of the conversation's last message when it is an `assistant` message that is not `streaming` and the message before it is a `user` message; else null.

**Q4 (Proposed): any ended last reply, not only a completed one.** Completed, cancelled, failed, inactive, interrupted and stopped-unexpectedly replies all offer it: retrying a failed or cancelled reply is the most common reason to regenerate, and Edit already covers the same message without regard to the reply's status. A reply with no text of its own (cancelled before text) offers Regenerate but still no Copy or Insert. Alternative: only completed replies. Rejected: it hides Regenerate exactly where a retry helps most.

**A conversation that ends with a user message without a reply** (only from a crash between the two pushes, or hand-edited data; `runTurnFor` always pushes both): no Regenerate (nothing to replace); Edit on that message, or the picker, covers it. Alternative: Regenerate on the user message. Rejected as a second placement for a rare case.

**Showing it.** `MessageView` gains `setRegenerate(offered: boolean)`, which adds or removes a `refresh-cw` icon "Regenerate" (`copilot-message-regenerate`) after Copy and Insert; on a reply without text it creates the actions row with only this icon. The chat view calls it for the id `regenerableReplyId` returns, and clears it on the previous one, after `renderMessages`, after a turn's reply `finish`es and in `messagesRemoved`. While a turn runs, `.copilot-turn-running .copilot-message-regenerate { display: none }` hides it, as for Edit, and the handler returns early while a turn runs. A streaming reply is never the regenerable id.

### 2. Regenerate = rewind + resend (accepted pick)

New `src/ui/chat/message-regenerate.ts`, `regenerateReply(deps, thread, replyId)`:

1. Return when a turn runs or `planRegenerate(thread, replyId)` is null.
2. `planRegenerate` (core) gives `{ userIndex, text, edit: EditPlan, ask: boolean }`: `edit` is `planEdit(thread, <the reply's user message id>)` (so `removed` is 2 and `mode` is rewind or reset exactly as for Edit); `text` is that message's `content` as typed; `ask` is Decision 4.
3. When `ask`: the reset dialog (Decision 4); Cancel returns. Then the plan is checked again, as Edit does.
4. The shared step `forgetFrom(deps, thread, plan.edit)` (Decision 5): rewind or reset, drop, save at once.
5. Log (Decision 9), `deps.messagesRemoved(thread.id, { reset })`, then `deps.send(text)`.

The input, a draft in it and the selection chip are not touched (accepted pick). `send` is the chat view's `sendOrQueue(text)`: through `sendText(text, null)` when no turn runs, so model, queue handling, prompt recall and title are as for any send; queued when a turn runs (Decision 7). Prompt recall records the resent text again, as for any send (Proposed; recall de-duplicates nothing today either).

### 3. Failures as in Edit (accepted pick; texts Proposed)

`forgetFrom` returns null and the flow stops, sending nothing, when:
- the rewind outcome is `failed` (including `session-busy` and `turn-running`): notice "Could not regenerate this reply: Copilot did not rewind the conversation";
- the rewind rejects with `RuntimeNotRunning`: the error's message, as a send shows it;
- the rewind rejects otherwise: warn "Rewind failed" (as Edit) and the same notice.

### 4. Replies Copilot cannot rewind to (accepted behaviour; Q1 Proposed)

When `plan.edit.mode` is `reset` (`no-record`, `older-session`), `forgetFrom` resets as Edit does: `resetSession`, `thread.newSessionNext = true`, drop, save. The resend then runs in a new session and, when messages remain before it, its reply starts with the existing "earlier turns" divider (message-edit Decision 6, unchanged).

**Q1 (Proposed): ask when the reset loses earlier turns, else not.** `ask = mode.kind === 'reset' && edit.index > 0`. A normal regenerate loses one reply, which the user is replacing anyway; a reset makes Copilot forget the whole conversation, which the user cannot see from the icon. When the reply's message is the conversation's first, the reset loses nothing beyond the reply, so no dialog. Alternatives: (a) never ask, as for a normal regenerate. Rejected: a silent loss of all context is the kind of surprise ADR 0014's warning style exists for. (b) Always ask on a reset. Rejected: a dialog that guards nothing.

Dialog (`confirmDialog`, warning style, ADR 0014): title "Regenerate reply"; body "Regenerate this reply? Copilot cannot go back to just before this message, so its memory of this conversation is reset. The reply is removed and the message is sent again. This cannot be undone."; confirm "Reset and regenerate"; cancel "Cancel". Core `regenerateDialogText()` holds the texts.

**A session that can no longer be resumed** (rewind answers `not-resumable`): continues as a reset without asking (Proposed), as message-edit Decision 5 accepted for Edit: Copilot no longer has those turns anyway, so the reset loses nothing the user still had, and the new reply shows the divider.

### 5. One shared "forget from here" step (Q6 Proposed)

**Q6 (Proposed): extract, do not duplicate.** `editMessage`'s middle part (rewind or reset, `not-resumable` → reset, drop, save) moves into `forgetFrom(deps, thread, plan, failedNotice)` in `src/ui/chat/message-edit.ts`, returning `null` (nothing changed) or `{ reset: { reason } | null, sessionId, eventsRemoved?, dropped }`. `editMessage` keeps its dialog, logs, broadcast and input; `regenerateReply` in `src/ui/chat/message-regenerate.ts` adds its own dialog, log and send. `RegenerateDeps` is `MessageEditDeps` without `hasDraft` and `setInput`, plus `send(text)` and `busy(on)` (Decision 7). The decisions (which reply, the plan, `ask`, the dialog text, the picker list) are core's, in `src/core/chat-session/message-regenerate.ts`, reusing `planEdit`.

Alternatives: (a) a copy of the flow in `message-regenerate.ts`. Rejected: the rewind/reset/drop/save order is the part that must never drift between the two. (b) One flow with a mode flag. Rejected: the two differ in dialog, log, input and send; a flag would branch at every step. The refactor of `editMessage` is guarded by the existing `tests/message-edit.test.cjs` and `tests/chat-turns.test.cjs` edit cases, run first (task 1.1).

### 6. Context of the resent message (Q5 Proposed)

**Q5 (Proposed): the context of now, as a new send.** `ChatMessage` saves only the typed `content`; the active note and selection sent with the original are not stored. The resend goes through `buildPromptWithContext(text, null)`: the conversation's note context (`contextFile` or the active note with "auto include") as it is now, and **no selection** (the chip in the input belongs to the next typed message and stays there). The user sees the same prompt text again; nothing in the chat says which note went with it, as for any message today. Alternative: store the context with each message so a regenerate can resend it. Rejected here (new stored data, format question, note content in conversation files); listed under Out and as a new known gap candidate.

### 7. No overlap while the rewind runs (Proposed)

Between the click and the resend the rewind awaits the CLI. A message the user sends in that window must not land between the drop and the resend. The flow calls `deps.busy(true)` before the rewind and `deps.busy(false)` right after `send` has started (also on every early return). While busy, `handleSendMessage` queues the typed text as it does during a turn (`queue.add`), and after the regenerated turn completes the queue sends it as usual. The regenerate icon and Edit are hidden while busy (the chat view sets `copilot-turn-running` for it too). This keeps chat-session "Chat turns do not overlap".

### 8. The command "Edit an earlier message…" (accepted pick; placement Proposed)

- `main.ts`: `addCommand({ id: 'edit-earlier-message', name: 'Edit an earlier message…' })`, no default hotkey. It acts on the active chat view, else the first one; with none it shows the notice "Open the chat to edit a message" (it does not open the chat: there would be nothing to edit).
- The view's `openEditPicker()`: while a turn runs (or busy), notice "You can edit a message once the reply has ended"; with no user message, notice "This conversation has no message to edit"; else opens the picker.
- Core `editableMessages(thread)` returns the user messages newest first as `{ id, firstLine, content, timestamp }` (`firstLine`: the first non-blank line, trimmed); `filterEditable(list, query)` keeps the ones whose content contains every typed word, ignoring case (as `filterSummaries`).
- New `src/ui/chat/message-picker.ts`: `MessagePickerModal extends SuggestModal` (as `HistoryModal`), placeholder "Find a message", empty text "No message matches", each row the first line (one line, ellipsis by CSS) and its time (`formatTime`). Choosing calls the view's `editSentMessage(message)`, so Edit runs unchanged, dialog included.

**Library: Obsidian `SuggestModal`** (recorded): same as the conversation history, so the look and keys match. `FuzzySuggestModal` was considered: fuzzy matching on long prompts ranks oddly and would differ from the history picker. Rejected.

**Q2 (Proposed): no Esc Esc.** Escape in the input already stops a turn (`onInputKeydown` → `handleAbort`, `src/chatView.ts:357`), the plugin's document handler aborts running requests on every Escape (`src/main.ts:200`), and Obsidian uses Escape to close popups, suggesters and modals. A double Escape that stops a reply and then, a moment later, opens a picker would be a surprise, and telling "Escape after Stop" from "Escape Escape" needs a timing rule the user cannot see. The command can get a hotkey in Obsidian's settings. Left out; listed as a feature idea.

### 9. Logging (Proposed)

The flow logs through `deps.log` (the chat view's `chat-session` log, as Edit): info "Reply regenerated" after the drop and save of a rewind; info "Rewind not possible; session reset" (with reason, messages dropped) on a reset, the same line Edit logs. `ChatSessionManager.rewind` keeps its warn "Rewind failed", warn "Rewind cleanup failed" and warn "Session could not be resumed for a rewind". "Conversation rewound" is Edit's line and is not logged for a regenerate. The picker adds no log point (UI only, no error to translate).

### 10. The "earlier turns" divider label (accepted by Christoph on 2026-12-03: include, orange)

Christoph, 2026-12-03 09:52Z: "include, orange". `styles.css` (`.copilot-transcript-divider.is-not-resumed`, `:1048`) gains `--copilot-divider-label: var(--color-orange, var(--text-warning, var(--text-muted)));` and a rule `.copilot-transcript-divider.is-not-resumed .copilot-transcript-divider-label { color: var(--copilot-divider-label); }`. Full strength, not mixed with transparent (Proposed): the label is small text and must stay readable in light and dark themes; the line (45%) and glyph (80%) stay as they are. No colour literal, no red. The "Resumed" divider is unchanged.

### Libraries considered

Obsidian `SuggestModal` (picker, used), `FuzzySuggestModal` (rejected, Decision 8), `setIcon` (icon, used through `RenderContext.setIcon`), the existing `confirmDialog` (`src/ui/settings/confirm-modal.ts`, reset dialog). Nothing new.

## Log points

All from source `chat-session`; no prompt, reply or message text in any of them.

| Level | Text | Details | Where | New? |
| --- | --- | --- | --- | --- |
| info | Reply regenerated | conversation id, session id, events removed (when known) | `src/ui/chat/message-regenerate.ts`, after drop and save | new |
| info | Rewind not possible; session reset | conversation id, reason (`no-record`, `older-session`, `not-resumable`), messages dropped | `src/ui/chat/message-regenerate.ts` (and Edit's flow, unchanged) | reused |
| warn | Rewind failed | conversation id, session id, reason or error | `ChatSessionManager.rewind`; the flow for an unexpected rejection | reused |
| warn | Rewind cleanup failed | conversation id, session id, outcome, error | `ChatSessionManager.rewind` | reused |
| warn | Session could not be resumed for a rewind | conversation id, session id, error | `ChatSessionManager.rewind` | reused |

Each gets a regenerate case with the recording Log in `tests/message-regenerate.test.cjs` (the reused manager lines are already tested in `tests/chat-session-manager.test.cjs`; the regenerate cases check that the flow produces them and adds no text).

## Evidence

Line numbers are today's on `release/1.5` at 73ec5fa.

| Requirement | Planned code | Test |
| --- | --- | --- |
| chat-controls: The last reply offers Regenerate | `src/core/chat-session/message-regenerate.ts` (`regenerableReplyId`); `src/ui/chat/message-view.ts:101` (`setRegenerate`); `src/chatView.ts:689` (`renderMessages`), turn end, `:755`; `styles.css:560` | `tests/message-regenerate.test.cjs`, `tests/message-view.test.cjs`, `tests/chat-turns.test.cjs`, `tests/chat-styles.test.cjs` |
| chat-controls: Regenerate replaces the last reply with a new one | `message-regenerate.ts` (`planRegenerate`); `src/ui/chat/message-regenerate.ts`; `src/ui/chat/message-edit.ts:56` (`forgetFrom`); `src/chatView.ts:893` (`sendOrQueue`, busy) | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs`; integration `session-rewind` (rewind then a new turn) |
| chat-controls: A regenerate Copilot does not confirm changes nothing | `src/ui/chat/message-regenerate.ts`, `forgetFrom` | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: Regenerating a reply Copilot cannot rewind to resets … | `message-regenerate.ts` (`ask`, `regenerateDialogText`), `forgetFrom` | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: The user picks an earlier message to edit from a list | `message-regenerate.ts` (`editableMessages`, `filterEditable`); `src/ui/chat/message-picker.ts`; `src/chatView.ts` (`openEditPicker`); `src/main.ts:282` (next to the delete command) | `tests/message-regenerate.test.cjs`, new `tests/message-picker.test.cjs` (SuggestModal stub as `tests/conversation-list-ui.test.cjs`), `tests/chat-turns.test.cjs` |
| chat-session: A resumed session is marked in the reply ("earlier turns" label) | `styles.css:1048` | `tests/chat-styles.test.cjs` |
| chat-session: Regenerates are logged without message text | `src/ui/chat/message-regenerate.ts` | `tests/message-regenerate.test.cjs` (recording Log) |
| conversation-history: An edited conversation is saved at once (regenerate) | `forgetFrom` (save before `send`) | `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs` |

Untested without Obsidian or the CLI: that the agent really forgot the old reply and kept earlier turns (UI check; the mechanism is covered by `tests-integration/session-rewind.test.cjs`), the icon's and the label colour's look in light and dark (UI check, taste is human). No new integration test: regenerate is a rewind followed by an ordinary send, which `session-rewind.test.cjs` already does (rewind at turn 2 of 3, then a new turn).

## Risks / Trade-offs

- [The same conversation in two chat views] → the second view still offers Regenerate while the first runs a turn; the CLI answers `session-busy`, the notice shows and nothing changes (as Edit, known gap extended).
- [Note edits and todos from the old reply stay] → the new reply may make the same edit again. **Q3 (Proposed): no dialog, also when the old reply applied note edits.** Every agent write asks for approval by default (tool-permissions), so a repeated edit shows a card before it happens; a dialog on every regenerate after a write would make the one-click retry a two-click one for the common "rewrite that paragraph" case. Alternative: a dialog only when the reply has a succeeded `vault_create_note`/`vault_edit_note` call. Rejected for now; can be added if the UI check shows confusion.
- [The resend uses the context of now] → a regenerate after switching notes sends another note than the original (Decision 6; known gap candidate).
- [The save of the dropped conversation fails] → as Edit: the save-failed notice; the resend still runs and its turn saves again.
- [`history.rewind` changes] → every regenerate fails with the notice; the existing AGENTS.md pitfall and `session-rewind.test.cjs` cover it.

## Migration Plan

None: no settings migration, no conversation format change, nothing new stored, no version bump.

## Platforms

No platform difference: the rewind is an RPC on the existing connection (TCP on Windows, stdio on macOS and Linux); the picker and icon are Obsidian UI.

## Open Questions

All Proposed, for gate P:

1. Q1 (Decision 4): reset regenerate asks only when earlier turns would be lost. Pick: yes.
2. Q2 (Decision 8): Esc Esc to open the picker. Pick: leave out (feature idea).
3. Q3 (Risks): dialog when the old reply made note edits. Pick: no dialog.
4. Q4 (Decision 1): which replies. Pick: any ended last reply, also without text; nothing when the conversation ends with a user message.
5. Q5 (Decision 6): context of the resend. Pick: the note context of now, no selection, chip untouched.
6. Q6 (Decision 5): placement. Pick: shared `forgetFrom` extracted from `editMessage`; new `src/ui/chat/message-regenerate.ts`; decisions in new `src/core/chat-session/message-regenerate.ts`.
7. Decision 7: queue typed text while the rewind runs (busy state). Pick: yes.
