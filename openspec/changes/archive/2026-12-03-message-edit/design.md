# Design: message-edit

## Context

See proposal.md (Why). Today:

- The SDK adapter (`src/adapters/sdk/session.ts`, `mapSessionEvent`) drops the CLI's `user.message` event; it reaches core only as `activity`. A user `ChatMessage` (`src/core/chat/types.ts`) has `id`, `role`, `content`, `timestamp` and no link to the Copilot session.
- `ChatSessionManager` (`src/core/chat-session/session-manager.ts`) keeps one open session per conversation per chat view, resumes the last recorded session lazily (ADR 0026) and falls back to a new session with the `session-not-resumed` divider. A dropped session (unconfirmed cancel) is remembered in the in-memory `fresh` set, so the next send in that view creates a new session.
- The conversation file (`src/core/conversation-history/format.ts`, format 1) validates messages and keeps unknown keys at every level; a malformed message is dropped on its own.
- `MessageView` (`src/ui/chat/message-view.ts`) gives a user message one action, Copy. Confirmation dialogs use `confirmDialog` (`src/ui/settings/confirm-modal.ts`, ADR 0014).
- Probe results (2026-12-02, CLI 1.0.117, SDK 2.0.4, the plugin's runtime with chat options; scratch scripts): P1 `history.listRewindPoints()` lists one point per user turn whose `eventId` is the `user.message` event's id; P2 the id `send()` returns is not that id; P3 `history.rewind({ eventId, mode: 'conversation' })` at turn 2 of 3 answers `success`, `eventsRemoved: 21`, and the next turn knows only turn 1; P4 the cut holds after a new CLI process and `resumeSession`; P8 while a turn runs it answers `session-busy` and changes nothing; P9 the agent's todo list is not rewound and the SDK cannot clear it.

## Goals / Non-Goals

**Goals:**
- Edit any user message: remove it and everything after it from the chat and from Copilot's memory, and put its text back into the input.
- Never leave the chat and Copilot's memory out of step: drop messages only after Copilot confirmed the cut, or reset Copilot's memory when no cut is possible.

**Non-Goals:**
- Restoring note edits, files or the todo list of removed turns.
- Rebuilding Copilot's memory for messages that cannot be rewound to.
- Any change to how a sent message runs.

## Decisions

Status: Decisions 1 to 5 carry the picks Christoph accepted on 2026-12-03 (`drafts/rewind-edit-resend.md`); everything else in them, and Decisions 6 to 11, are **Proposed**. The cross-capability decision is ADR 0028 ([docs/adr/0028-editing-a-message-rewinds-the-conversations-copilot-session-in-place.md](../../../docs/adr/0028-editing-a-message-rewinds-the-conversations-copilot-session-in-place.md), Proposed); this design does not repeat it.

### 1. Record each user message's place in the session (accepted)

- New core `TurnEvent` body `{ type: 'user-turn'; sessionId: string; eventId: string }` (`src/core/turn/events.ts`). `mapSessionEvent` maps a main-agent `user.message` to it with the event envelope's `id`; `SdkSession.on` fills `sessionId` with its own id (Proposed: the adapter knows it; core never asks the SDK). A `user.message` from a sub-agent stays unmapped (`activity`). P2: the return value of `send()` is not used.
- The queue sends one message per turn, so a turn has one user message. The chat view records the first `user-turn` of a turn on that turn's user message as `cli: { sessionId, eventId }` (core helper in `src/core/chat-session/message-edit.ts`); a later one in the same turn is ignored (Proposed: the CLI may add its own user messages, e.g. after compaction).
- The transcript reducer ignores `user-turn`; `runTurn` counts it as activity like any event.
- **Format stays 1.** `cli` is optional: a file without it is valid, and the reader treats a malformed `cli` (not an object with two non-empty strings) as absent and keeps the message (Proposed). Unknown keys are already kept at every level, so an older plugin reading and saving a newer file keeps `cli`. Nothing an older reader needs changes meaning, which is what a format bump is for (conversation-store Decision 3).

### 2. `rewindTo` on the CopilotSession port (accepted)

- `CopilotSession.rewindTo(eventId: string): Promise<RewindAnswer>` with `RewindAnswer = { outcome: string; eventsRemoved?: number; error?: string }` (`src/core/ports/copilot-session.ts`). The SDK adapter calls `sdk.rpc.history.rewind({ eventId, mode: 'conversation' })` and returns the answer's fields; an RPC error (the experimental API is gone or renamed) rejects. `SdkSessionLike` gains `rpc.history.rewind`.
- Core maps the answer (`mapRewindOutcome` in `message-edit.ts`): `success` → done; `checkpoint-cleanup-failed` and `snapshot-prune-failed` → done, with a warn; `session-busy`, every other outcome (also unknown future ones) and a rejection → failed.
- `tests/helpers/fake-session.cjs` gains `rewindTo` with a scripted answer and records its calls.

### 3. Rewind or reset is decided in core (accepted)

`editPlan(thread, messageId, { lastSessionUsable })` in `src/core/chat-session/message-edit.ts` returns `{ kind: 'rewind', sessionId, eventId, removed }` when the message has a valid `cli` and `cli.sessionId` is the conversation's last recorded session id and that session may be resumed in this view; otherwise `{ kind: 'reset', removed }`. `removed` counts the message and every later one; the dialog shows `removed - 1`. A session this view dropped after an unconfirmed cancel (`fresh`) is not usable (Proposed): it may still be busy, and the next send would start a new session anyway.

### 4. Rewind first, then drop (accepted)

`ChatSessionManager.rewindForEdit(thread, eventId)` wraps the work in `beginActivity()`, takes the open session, or resumes the last recorded one the usual way (same options as a send). It never falls back to a new session (Proposed): a resume the CLI rejects counts as a failed edit, because a new session could not be cut. `RuntimeNotRunning` is rethrown, so the chat view shows the usual "not running" text. Only a done result lets the chat view drop the messages. A failure shows "Could not edit this message: Copilot did not rewind the conversation" and changes nothing.

### 5. Reset for messages Copilot cannot rewind to (accepted, with one Proposed addition)

The plugin drops the messages and closes this view's session of the conversation. The session's id stays in `sessionIds`, so a delete still removes it. **Proposed addition:** the reset is saved on the conversation as `newSessionNext: true` (`ChatThread`, optional, format 1 as in Decision 1). `openSession` skips the resume while it is set and reports `notResumed` when the conversation still has messages, so the reply gets the existing "earlier turns" divider; `ConversationStore.recordSession` clears it. Without it, a restart, or another chat view, would resume the old session and bring the removed turns back into Copilot's memory.

### 6. Drop and save in core (Proposed)

`dropFrom(thread, messageId)` (`message-edit.ts`) removes the message and every later one, sets `updated`, and returns the removed messages. The chat view then calls `conversations.save(id)` at once, puts the edited message's `content` into the input (replacing it, focused, caret at the end; the queue's take-back helper shows the pattern) and ends the prompt-recall walk. `sessionIds` does not change. Queued messages are not touched.

### 7. Other chat views (Proposed)

`plugin.conversationEdited(id, source)` (`main.ts`, like `deleteConversation`) tells every other chat view: one that shows the conversation re-renders it; one that has a session of it closes that session (`closeSession(id, 'closed')`), so its next send resumes the cut session, or, after a reset, starts a new one (Decision 5). Before either path, the edit asks the plugin whether another view runs a turn in the conversation; if one does, the edit fails like `session-busy` (needed for a reset, which asks the CLI nothing).

### 8. The Edit icon and the dialog (Proposed)

- `MessageActions` gains `edit(message)`; `MessageView` adds a `pencil` icon button "Edit message" after Copy on a user message and gets `setEditable(editable)`. The chat view calls it for every user message view when a turn starts or ends (`setTurnRunning`).
- `src/ui/chat/edit-dialog.ts` builds the dialog text (`editDialogText({ later, reset, draft })`, testable without Obsidian) and opens it through `confirmDialog` with title "Edit message" and confirm text "Remove and edit" (warning style, ADR 0014).

### 9. The edit flow leaves `chatView.ts` (Proposed)

The flow (plan → dialog → rewind or reset → drop → save → input → other views) lives in `src/ui/chat/edit-flow.ts` with its dependencies passed in (session manager, store save, input, notices, plugin hook). `chatView.ts` wires it, keeping that file from growing (AGENTS.md: move touched code out of `chatView.ts`).

### 10. The todo list (P9)

No workaround. The chat keeps showing what the CLI reports; listed as a known gap.

### 11. Libraries considered

None needed, none added: the SDK's own RPC (`history.rewind`), Obsidian's `Modal` through the existing `confirmDialog`, and `setIcon` for the pencil. No undo or diff library is involved, since nothing in the vault is restored.

## Architecture

- `src/core/`: `turn/events.ts` (`user-turn`), `ports/copilot-session.ts` (`rewindTo`, `RewindAnswer`), new `chat-session/message-edit.ts` (record, plan, outcome mapping, drop), `chat-session/session-manager.ts` (`rewindForEdit`, `resetForEdit`, `newSessionNext`), `chat/types.ts`, `conversation-history/format.ts` and `store.ts`, `chat/transcript/reducer.ts`.
- `src/adapters/sdk/session.ts`: the `user.message` mapping and the `history.rewind` call.
- `src/ui/chat/`: `message-view.ts` (icon), new `edit-dialog.ts`, new `edit-flow.ts`.
- `main.ts` / `chatView.ts`: wiring and `conversationEdited`.
- No new port: `rewindTo` extends `CopilotSession`. No new top-level folder, so no new lint block.
- **Platforms:** the rewind is one more JSON-RPC call over the existing connection: TCP on Windows, stdio on macOS and Linux. No path or discovery differences.

## Log points

All from `chat-session`, in the session manager (where the outcome is translated), never with prompt or reply text:

| Level | Text | Details |
|---|---|---|
| info | "Conversation rewound" | conversation id, session id, messages removed, events removed |
| warn | "Rewind failed" | conversation id, session id, outcome (or `error` with the error as detail; or `busy-in-another-view`) |
| warn | "Rewind done, but Copilot could not clean up" | conversation id, session id, outcome (`checkpoint-cleanup-failed` / `snapshot-prune-failed`), error text from the answer |
| info | "Rewind not possible; session reset" | conversation id, messages removed |
| debug | "User turn recorded" | event id only |

The resume inside `rewindForEdit` keeps its existing "Session resumed" line.

## Risks / Trade-offs

- [`history.rewind` is experimental and may change or go] → an RPC error or unknown outcome is a failed edit that changes nothing; `tests-integration/session-rewind.test.cjs` pins the behaviour and AGENTS.md says to re-run it after every CLI or SDK update.
- [After compaction, an old turn's event id may no longer be a rewind point] → the edit fails cleanly with the notice; the user can still send a correction. A fallback to reset is left for `rewind-older-turns`.
- [Note edits, files and todos of removed turns stay] → the dialog says so for notes; the rest are listed as known gaps.
- [Two chat views on one conversation] → the other view closes its session and re-renders (Decision 7); a turn running there blocks the edit.
- [A reset loses all of Copilot's memory of the earlier turns] → the dialog says so before the user confirms, and the next reply shows the existing divider.

## Migration Plan

None. The conversation format stays 1; no settings change (conversations are not in `data.json`); no version bumps. Rolling back to an older plugin keeps `cli` and `newSessionNext` as unknown keys; an older plugin ignores `newSessionNext` and would resume the old session after a reset.

## Open Questions

- Whether a rewind point survives compaction in practice (Risk 2). It changes nothing here: a failed rewind is already handled; the answer informs `rewind-older-turns`.
