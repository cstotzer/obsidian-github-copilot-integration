# Design: conversation-resume

## Context

- `ChatSessionManager` (`src/core/chat-session/session-manager.ts`) is per chat view. `getOrCreateSession(thread)` returns the open session for the conversation, or creates one through `ChatRuntime.createSession()` with the current model, system message, plugin tools, sub-agents and hidden built-in agents, then calls `onSessionCreated(threadId, sessionId)`. The chat view passes that to `ConversationStore.recordSession()`, which appends the id to `thread.sessionIds` once (`conversation-store`, Decision 8).
- Sessions leave the manager in four ways. `closeSession(id)` is used for a model change and for leaving a conversation; the chat view calls it with `void`, so its `disconnect()` can still be running when the next message is sent. `closeAll()` is used when the view closes, on unload and before a client restart or Reconnect (`resetSessions()`). `forgetAllSessions()` is used when the CLI died. `dropSession(id)` is used when the CLI did not confirm a cancel. `disconnect()` keeps the session on disk; nothing calls `deleteSession()`.
- `RuntimeManager.createSession()` (`src/core/runtime/manager.ts`) waits while Copilot starts, throws `RuntimeNotRunning` otherwise, and maps a failure through `afterRequestFailed()`. That turns a failure while signed out into `RuntimeNotRunning` and passes other errors on. The `CopilotRuntime` port and the SDK adapter already have `resumeSession(sessionId, options)`, built with the same config as `createSession` (`src/adapters/sdk/copilot-runtime.ts:314`): a new permission broker, the endings sink, tools, agents, the managed ask rules and the pre-tool hook.
- SDK v2 `ResumeSessionOptions` extends the same base as create (`model`, `systemMessage`, `tools`, `agents`, `permissions`, …). `continuePendingWork` defaults to false, so pending work is treated as interrupted. `allowTranscriptRecovery` defaults to true. `resumeSession` throws when the session does not exist.
- The CLI keeps sessions in `~/.copilot/session-state` with no pruning seen. On the maintainer's machine there are 518 sessions, the oldest from Feb 2026. The plugin's sessions share that store with the terminal `copilot`.
- Transcript notices (`NoticeItem`, `src/core/chat/transcript/items.ts`) are saved with a reply. Saved notices accept any `notice` string (`saved.ts`), and the renderer gives kinds it does not know the neutral marker (`simple.ts`).

## Goals / Non-Goals

**Goals:**
- Resume in one place, the session manager, for every way a conversation loses its open session.
- Keep the SDK adapter as it is.
- Make a failed resume invisible except for one saved line.

**Non-Goals:**
- Sharing one CLI session between two chat views.
- Reading the CLI's history to rebuild a transcript.
- `continuePendingWork`.
- Deleting sessions.

## Decisions

All decisions are **Proposed**. The product decisions behind them (picks 1–6 of `drafts/conversation-resume.md`) were accepted by Christoph on 2026-12-02.

### 1. Resume lives in `getOrCreateSession`, lazily — ADR 0026

`getOrCreateSession(thread)` with no open session takes the last id of `thread.sessionIds`. If there is one, and the conversation is not marked fresh (Decision 4), it calls `runtime.resumeSession(id, options)` with the same `SessionOptions` it builds for a create. Otherwise it creates a session. Everything else that sets up a session is shared by both paths: the todo tracker, the plugin tool names and the debug line. So switch, restart, model change, Reconnect, settings restart and crash all resume without code of their own, and only sending a message opens a session.

The decision that a conversation resumes its last session, and keeps its CLI sessions until the conversation is deleted, constrains `conversation-delete`, tabs (row 12) and editor actions. It goes in [ADR 0026](../../../docs/adr/0026-a-conversation-resumes-its-last-copilot-session.md).

Alternatives:
- Resume when the conversation is shown (switch, view open). Rejected: it opens sessions for conversations the user only looks at, and does CLI work at load.
- Pick the session from the CLI's `listSessions()`. Rejected: it needs the plugin to tag its sessions, and the recorded ids are already the truth.

### 2. `ChatRuntime.resumeSession` on the runtime manager

`RuntimeManager.resumeSession(sessionId, options, signal?)` behaves like `createSession`: it waits while Copilot starts, throws `RuntimeNotRunning` when not running or after shutdown, and maps a failure through `afterRequestFailed()`. `ChatRuntime` gains it. The SDK adapter is unchanged.

### 3. Fallback: any resume error except "not running" and abort creates a new session

When the resume throws `RuntimeNotRunning` or an `AbortError`, the error passes on, as for a create. A signed-out CLI is reported as not running. Any other error means the session cannot be resumed: for example "session not found", or a CLI that rejects the model. Then the manager logs the warning (Log points), creates a session as for a new conversation, records it through `onSessionCreated`, and marks the turn as not resumed (Decision 5). If that create fails too, the turn fails as today (`A session that cannot be created fails the turn and is retried`). The next message tries the resume again, because the old id is still the last one.

There is no check for "the session exists" before resuming (`listSessions`). The resume itself is the check, so it costs no extra round trip.

### 4. A dropped session is not resumed in that view

`dropSession(id)` (cancel not confirmed) adds the conversation to an in-memory `fresh` set. The next `getOrCreateSession` for it creates a session and clears the mark. After a restart the set is empty, so a later resume of that session is fine; by then the CLI has finished the turn or treats it as interrupted. The other ways of losing a session (`closeSession`, `closeAll`, `forgetAllSessions`) leave the session resumable.

### 5. The "earlier turns" line is a turn event and a saved notice

`sendMessage()` gets from `getOrCreateSession` whether a resume fell back, and then emits a core `TurnEvent` `{ type: 'session-not-resumed', at }` through `onEvent` before `runTurn` starts. The transcript reducer adds a `NoticeItem` with kind `not-resumed` and the text "Copilot no longer has the earlier turns of this conversation" at the root of the reply. That makes it the reply's first item. It is saved with the reply like other notices and gets the neutral marker. `NoticeKind` gains `not-resumed`. There is no format bump: saved notices already accept any kind.

Alternative: an Obsidian notice (toast). Rejected: it is gone after a few seconds and is not in the saved conversation, where the missing context matters later.

### 6. Wait for a closing session before resuming it

`closeSession()` and `closeAll()` put each session's `disconnect()` promise in a per-conversation `closing` map while it runs. `getOrCreateSession` awaits the conversation's pending close, if any, before it resumes. A model change (`void closeSession`) followed at once by a message therefore never resumes a session the CLI is still disconnecting. A failed disconnect is logged as today and does not block the resume. `forgetAllSessions()` does not disconnect, so it adds nothing.

### 7. Resumed sessions are not recorded again; todos are read once

`onSessionCreated` is called only for a created session. A resumed session's id is already the last recorded one. The store would ignore it anyway (`recordSession` deduplicates), but not calling it keeps the save away from the send path. After a resume the manager reads the todo list once (`TodoTracker.changed()`), so a list the session still has shows again (proposal: "What a resumed session does not bring back").

### 8. Approvals and interrupted work

The SDK adapter builds a new `PermissionBroker` for every session, created or resumed, so "Allow for this session" approvals start empty. This needs no code; a test pins it. `continuePendingWork` stays at its default (false): a card that was open when the session was left is not shown again, and the CLI treats that call as interrupted.

## Log points

All are under source `chat-session`.

| Level | Text | Details | Redaction |
|---|---|---|---|
| info | `Session resumed` | `conversation`, `session`, `model` | ids only, no message text |
| warn | `Session could not be resumed; starting a new one` | `conversation`, `session`, the error | the error passes through the logger's redaction as a detail |
| debug | `Session created` (existing) | gains `resumed: true` on the resume path | unchanged |

No other log points change.

## Risks / Trade-offs

- [The CLI rejects a changed model, system message or tool list on resume.] → The integration test "resume with another model" pins it, and Decision 3 falls back to a new session with the line, so the message still runs.
- [A resumed session replays its earlier events to the new event handler.] → `SdkSession` subscribes per turn in `runTurn`, after the resume has resolved. An integration case checks that the first turn after a resume shows only that turn's events.
- [The CLI store grows without bound, now on purpose (F18).] → Recorded in ADR 0026. `conversation-delete` deletes a conversation's sessions with it.
- [Two chat views showing one conversation each resume the same CLI session.] → Out of scope and recorded as a known gap. It needs a plugin-wide session registry, which tabs (row 12) will bring.
- [A resume after a crash finds a damaged transcript.] → `allowTranscriptRecovery` stays on (the SDK default). If recovery fails, Decision 3 falls back.
- [The fallback hides a CLI bug that rejects every resume.] → The warn line is logged with the error each time. The saved notice makes it visible in the conversation.

## Migration Plan

There is no data migration. Conversations saved before this change keep their `sessionIds`, and their next message resumes the last one. If it is gone, they fall back with the line. Rollback: an older plugin version ignores nothing new, because `not-resumed` notices are plain notices to it, and it creates new sessions as before.

## Platforms

Nothing differs by platform. Resume is one SDK request over the same connection: TCP on Windows, stdio on macOS and Linux. The CLI's session folder lies under the user's `~/.copilot` (or `COPILOT_HOME`) on every OS.
