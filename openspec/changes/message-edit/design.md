# Design: message-edit

## Context

Each chat view has its own `ChatSessionManager` (`src/core/chat-session/session-manager.ts`), which opens a conversation's session lazily: the open one, else the last recorded one resumed, else a new one (ADR 0026). A turn runs through `runTurn` on the `CopilotSession` port (`src/core/ports/copilot-session.ts`); the SDK adapter (`src/adapters/sdk/session.ts`) maps SDK events to core `TurnEvent`s and drops `user.message` today. Conversations live in the `ConversationStore` (ADR 0025), one file each, format 1; `readMessage`/`readThread` (`src/core/conversation-history/format.ts`) keep unknown keys. User messages render in `MessageView` (`src/ui/chat/message-view.ts`) with a Copy icon. A delete reaches every chat view through `plugin.deleteConversation` (`src/main.ts`), which calls each view's `conversationDeleting`. The SDK offers the experimental `session.rpc.history.rewind({ eventId, mode })`; see proposal.md for the probe results.

**Status of decisions.** Decisions 1, 2, 3, 6 (the reset behaviour itself), 8 and 9, and the texts in Decision 10, follow the picks Christoph accepted on 2026-12-03 (section 3 "In" of the brief). Decision 5's reset after a session that can no longer be resumed (Q2), Decision 6's mechanism (Q1) and ADR 0028 were accepted by Christoph on 2026-12-03 at gate P. Everything else here is **Proposed**: Decision 4 (the plan), the rest of 5 (how the rewind opens the session), 7 (other views) and the placement details.

## Goals / Non-Goals

**Goals:** edit any sent user message; Copilot forgets that message and the later turns before the chat drops them; nothing changes when Copilot does not confirm; older messages stay editable through a reset; the per-message record survives restarts.

**Non-Goals:** see proposal.md "Out of scope". Also: no change to how a queued message is edited (chat-queue), to prompt recall, or to the title of a conversation whose first message is edited (it is derived again from the remaining messages, as today).

## Decisions

### 1. Rewind in place — ADR 0028 (accepted pick; ADR accepted by Christoph on 2026-12-03)

See [ADR 0028](../../../docs/adr/0028-editing-a-message-rewinds-the-conversations-copilot-session-in-place.md): record each user turn's CLI event id, rewind in `conversation` mode, rewind first and drop after, reset when a rewind is not possible.

### 2. `user-turn` and the saved `cli` record (accepted pick)

- `TurnEventBody` gets `{ type: 'user-turn'; eventId: string; sessionId?: string }` (`src/core/turn/events.ts`).
- `mapSessionEvent` maps `user.message` **of the main agent** (no `agentId`) with a non-empty `id` to `user-turn` with `eventId: event.id`. A sub-agent's `user.message` stays unmapped (`activity`).
- The session manager adds `sessionId: session.id` when it passes a `user-turn` on (Proposed: it is the one place that knows which session runs the turn, opened, resumed or new; the mapper stays a pure function of the event) and logs debug "User turn recorded" with the event id only.
- The chat view sets `userMessage.cli = { sessionId, eventId }` on the **first** `user-turn` of the turn and ignores later ones (the queue sends one message per turn; a second `user.message` in one turn would come from the CLI injecting a message, which is not the user's). The transcript reducer ignores `user-turn` (no item).
- `ChatMessage` gets `cli?: { sessionId: string; eventId: string }`. `readMessage` keeps it only when both are non-empty strings and drops it otherwise (spec: a malformed record means a reset).

**Why the conversation format stays 1.** The field is optional: a missing `cli` is valid and means "edit with a reset". Readers of format 1 (this and earlier versions) spread every stored message and thread, so they keep unknown keys and write them back unchanged; none rejects an extra key. A format bump would make earlier versions treat every conversation saved from now on as "saved by a newer version" (read-only, ADR 0025) for no gain. The same holds for `newSessionNext` (Decision 6).

### 3. `rewindTo` on the port and the outcome mapping (accepted pick)

- `CopilotSession.rewindTo(eventId): Promise<RewindAnswer>`, with `RewindAnswer = { outcome: string; eventsRemoved?: number; error?: string }` in core. The SDK adapter calls `this.sdk.rpc.history.rewind({ eventId, mode: 'conversation' })` and returns the fields; an RPC rejection rejects (`SdkSessionLike.rpc` gains `history.rewind`).
- Core `rewindResult(answer | error)` in the new `src/core/chat-session/message-edit.ts`:
  - `success` → `{ ok: true }`;
  - `checkpoint-cleanup-failed`, `snapshot-prune-failed` → `{ ok: true, cleanupWarning: outcome }`;
  - `session-busy`, any other outcome, a missing outcome, or a rejection → `{ ok: false, reason }` (`reason` is the outcome, or `error` with the error's message).
- `tests/helpers/fake-session.cjs` gets `rewindTo` with a configurable answer or error, and records the calls.

### 4. The plan: rewind or reset (Proposed)

Core `planEdit(thread, messageId)` returns null for an unknown or non-user message, else `{ index, removed, mode }`: `removed` is the number of messages from the edited one to the end (the dialog's N is `removed - 1`); `mode` is `{ kind: 'rewind', sessionId, eventId }` when the message has `cli` and `cli.sessionId` is the last id in `thread.sessionIds` and the thread is not marked `newSessionNext`; otherwise `{ kind: 'reset', reason: 'no-record' | 'older-session' }`. The dialog text depends on the plan (Decision 10).

### 5. The rewind opens the session without creating one (Proposed; the reset after `not-resumable` accepted by Christoph on 2026-12-03)

`ChatSessionManager.rewind(thread, eventId): Promise<RewindOutcome>` with `RewindOutcome = { kind: 'rewound', eventsRemoved?, cleanupWarning? } | { kind: 'failed', reason } | { kind: 'not-resumable' }`:

- wrapped in `beginActivity()` so a settings restart waits for it;
- refuses with `failed: 'turn-running'` while this manager runs a turn of the thread (the UI hides Edit then; this guards a race);
- uses the open session, else resumes the last recorded one with the same options as a send (`openSession` is split so a "resume only" path never falls back to `createSession`); `RuntimeNotRunning` propagates;
- a resume the CLI rejects returns `not-resumable` and logs warn "Session could not be resumed for a rewind". **Accepted by Christoph on 2026-12-03 (was Q2):** the flow then continues as a reset (Decision 6), without asking again: Copilot no longer has those turns anyway, so the reset loses nothing the user still had, and the next reply shows the red divider. Alternative: stop with a notice and let the user edit again (now planned as a reset). Rejected as an extra round trip with the same end;
- logs info "Conversation rewound" / warn "Rewind failed" / warn "Rewind cleanup failed" (log points below);
- a session resumed only for the rewind stays open for the next send, and that reply shows **no** "Resumed" divider (Proposed: the divider marks a reply that resumed; this one did not).

### 6. Reset: the next send starts a new session (accepted behaviour; mechanism accepted by Christoph on 2026-12-03)

On a reset the flow calls `ChatSessionManager.resetSession(threadId)` (the existing `dropSession` path: deny open cards as `closed`, forget, disconnect in the background) and sets `thread.newSessionNext = true` before the save. `openSession` treats `this.fresh.has(id) || thread.newSessionNext` alike: it creates a new session and does not resume. When `newSessionNext` caused the new session and the conversation holds messages before the turn's own user message and reply, it sends `session-not-resumed`, so the reply starts with the existing red divider. `ConversationStore.recordSession` deletes `newSessionNext` when it records the new id, and the save that follows writes that.

**Mechanism, options weighed (was Q1; option (a) accepted by Christoph on 2026-12-03):**
- **(a) A saved flag on the conversation, `newSessionNext` — accepted.** One optional key, holds after a restart and in every chat view, cleared at one place (`recordSession`).
- **(b) Derive it** ("no open session and the last user message has no `cli` for the last session"). Fails for conversations saved before this change: none of their messages has `cli`, and they must keep resuming their last session (ADR 0026). An edited and a never-edited old conversation look the same.
- **(c) Reuse only the manager's in-memory `fresh` set** (as after an unconfirmed cancel). Lost on restart and unknown to other views, which would then resume the session that still holds the removed turns.
- **(d) Put a marker into `sessionIds`.** Breaks the delete and the cleanup (ADR 0027), which treat every entry as a session id.

The in-memory `fresh` set is still set by `resetSession` for this view; the flag covers the rest.

A reset needs no call to the CLI: `planEdit` picks it from the saved record alone, and `resetSession` only forgets the session and disconnects in the background. So a reset edit also succeeds while Copilot is stopped (Proposed, follows from the design): the messages are dropped, the text goes into the input, `newSessionNext` is saved, and the next send starts a new session once Copilot runs. Only a rewind needs Copilot running (Decision 5).

### 7. Every chat view updates (Proposed)

After the drop and save, the flow calls `plugin.messagesRemoved(conversationId, { reset })`, which calls `messagesRemoved` on every chat view (as `deleteConversation` does): a view that shows the conversation re-renders its messages (`renderMessages`) and refreshes its title; on a reset, every view with an open session of that conversation calls `resetSession` for it. Only the editing view changes its input. A turn running in another view on the same conversation makes the CLI answer `session-busy`, so the edit fails with the notice and changes nothing.

### 8. Drop and save (accepted pick)

Core `dropFrom(thread, index)` removes `thread.messages[index…]`, sets `updated`, and returns the removed count. `sessionIds` is not touched. The flow then awaits `conversations.save(id)`; a failed save goes through the view's existing `saveFailed` (notice once per run). The text goes into the input as typed (`message.content`), replacing any draft, with `promptWalk.end()`, focus and the caret at the end; the selection chip is left as it is. The edited text is sent like any new message: current model, active note, selection chip, queue, prompt recall.

### 9. UI placement (accepted pick: icon, dialog; placement Proposed)

- `MessageView`: `MessageActions` gains `edit(message)`; user messages get a `pencil` icon "Edit" after Copy (`copilot-message-edit`). Hidden while a turn runs by a class the chat view sets on its messages container in `setTurnRunning` (`copilot-turn-running`, CSS in `styles.css`), so no per-message re-render is needed; the handler also returns early while `queue.turnRunning`.
- New `src/ui/chat/message-edit.ts` holds the flow (`editMessage(deps, thread, messageId)`): plan, dialog (`confirmDialog` from `src/ui/settings/confirm-modal.ts`, warning style), rewind or reset, drop, save, broadcast, input. `chatView.ts` only wires it, so the flow moves no new logic into `chatView.ts`.
- Core keeps the decisions: `planEdit`, `rewindResult`, `dropFrom` and `editDialogText` in `src/core/chat-session/message-edit.ts`; the SDK call stays in `src/adapters/sdk/session.ts`.

### 10. Texts (accepted picks)

- Dialog title: "Edit message". Confirm button: "Remove and edit" (warning style). Cancel: "Cancel".
- Body, rewind: "Edit this message? It and the N messages after it are removed from this conversation, and Copilot forgets them. This cannot be undone." (N = 0: "Edit this message? It is removed from this conversation, and Copilot forgets it. This cannot be undone.")
- Body, reset: the same first sentence, then "Copilot's memory of this conversation is reset." before "This cannot be undone."
- Added when the input holds text: "The text in the input is replaced."
- Always added: "The agent's note edits from these turns stay in your notes."
- Failure notice: "Could not edit this message: Copilot did not rewind the conversation". Copilot not running: the `RuntimeNotRunning` error's message, as a send shows it.

### Libraries considered

None. The SDK RPC, Obsidian's `Modal` (through the existing `confirmDialog`) and `setIcon` cover it.

## Log points

All from source `chat-session`; no prompt, reply or message text in any of them.

| Level | Text | Details | Where |
| --- | --- | --- | --- |
| debug | User turn recorded | event id | `ChatSessionManager.sendMessage`, on `user-turn` |
| info | Conversation rewound | conversation id, session id, messages dropped, events removed | the flow after the drop (messages dropped known there), through the manager's log |
| warn | Rewind failed | conversation id, session id, outcome or error | `ChatSessionManager.rewind`, where the outcome is translated |
| warn | Rewind cleanup failed | conversation id, session id, outcome, error | `ChatSessionManager.rewind` |
| info | Rewind not possible; session reset | conversation id, reason (`no-record`, `older-session`, `not-resumable`), messages dropped | the flow, on a reset |
| warn | Session could not be resumed for a rewind | conversation id, session id, error | `ChatSessionManager.rewind` (the existing "…; starting a new one" line would be wrong here) |

The existing "Session could not be resumed; starting a new one" stays as is for sends.

## Evidence

Planned code is placed next to the existing anchors below; line numbers are today's on `release/1.5` at 4bbf31a.

| Requirement | Planned code | Test |
| --- | --- | --- |
| chat-controls: The user's message offers Edit | `src/ui/chat/message-view.ts:63` (`addActions`), `src/chatView.ts` `setTurnRunning`, `styles.css` | `tests/message-view.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: Edit asks before it removes messages | `src/core/chat-session/message-edit.ts` (`editDialogText`), `src/ui/chat/message-edit.ts` | `tests/message-edit.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-controls: Edit removes the message and the ones after it … | `message-edit.ts` (`dropFrom`), `src/ui/chat/message-edit.ts`, `src/main.ts:523` (next to `deleteConversation`) | `tests/message-edit.test.cjs`, `tests/chat-turns.test.cjs`; integration `session-rewind` |
| chat-controls: An edit Copilot does not confirm changes nothing | `message-edit.ts` (`rewindResult`), `session-manager.ts:154` (`openSession` split) | `tests/message-edit.test.cjs`, `tests/chat-session-manager.test.cjs` |
| chat-controls: Editing a message Copilot cannot rewind to resets … | `message-edit.ts` (`planEdit`), `session-manager.ts:328` (`dropSession` → `resetSession`) | `tests/message-edit.test.cjs`, `tests/chat-turns.test.cjs` |
| chat-session: After a reset by Edit the next message starts a new session | `session-manager.ts:179` (`lastId`), `store.ts:237` (`recordSession`) | `tests/chat-session-manager.test.cjs`, `tests/conversation-store.test.cjs` |
| chat-session: Edits are logged without message text | `session-manager.ts`, `src/ui/chat/message-edit.ts` | `tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs` (recording Log) |
| conversation-history: A conversation records the Copilot sessions it started (reset scenario) | `store.ts:237` | `tests/conversation-store.test.cjs` |
| conversation-history: A saved message remembers its place … | `src/adapters/sdk/session.ts:124` (mapping), `src/core/turn/events.ts:116`, `src/core/chat/types.ts:23`, `format.ts:92` (`readMessage`), `src/chatView.ts:994` | `tests/sdk-session.test.cjs`, `tests/conversation-format.test.cjs`, `tests/chat-turns.test.cjs`; integration `session-rewind` |
| conversation-history: An edited conversation is saved at once | `src/ui/chat/message-edit.ts` | `tests/chat-turns.test.cjs` |

Untested without Obsidian or the CLI: that the agent really no longer knows the removed turns (integration test and UI check), the icon's look and hover (UI check, taste is human).

## Risks / Trade-offs

- [The experimental `history.rewind` changes or goes away] → every edit fails with the notice and changes nothing; `tests-integration/session-rewind.test.cjs` plus an AGENTS.md pitfall line make the re-check part of every CLI/SDK update.
- [The `user.message` event id stops matching the rewind point] → the integration test compares the recorded id with `listRewindPoints()`.
- [Rewind succeeds but the save of the dropped conversation fails] → the chat shows the dropped state and the save-failed notice; after a restart the old messages would show again while Copilot has forgotten them. Accepted: the store retries on the next save, and the next turn saves again.
- [Todos from removed turns stay] → known gap; the chat keeps showing what the CLI reports.
- [Undo notes (vault-undo) queued for the conversation may mention writes from removed turns] → they still describe real note changes, so they are kept.
- [Two views hold handles on the same CLI session] → the rewind is CLI-side, so both see it; on a reset every view drops its handle (Decision 7).

## Migration Plan

None: no settings migration (conversations are not in `data.json`), no format bump, no version bump. Rolling back the plugin leaves `cli` and `newSessionNext` in files, which an earlier version keeps and ignores; such a version would resume the old session after a reset (accepted for a downgrade).

## Platforms

No platform difference: the rewind is an RPC on the existing connection (TCP on Windows, stdio on macOS and Linux).

## Open Questions

None. Q1 (Decision 6, the saved `newSessionNext` flag) and Q2 (Decision 5, a rewind whose session can no longer be resumed continues as a reset without asking again) were accepted by Christoph on 2026-12-03.
