# 0028. Editing a message rewinds the conversation's Copilot session in place

- Status: Accepted
- Date: 2026-12-03
- Capabilities: chat-controls, chat-session, conversation-history; later message-regenerate, rewind-note-edits, rewind-older-turns

## Context

A conversation's last Copilot session holds every turn the user and the agent had (ADR 0026). To edit an earlier message, Copilot must forget that message and every turn after it, or the agent keeps answering from the removed turns. Open product question 1 asked whether to replay the history into a new session or to fork a saved transcript.

The SDK (2.0.4, CLI 1.0.117) has an experimental `session.rpc.history.rewind({ eventId, mode })`. Probes on 2026-12-02 with the plugin's own runtime and chat session options showed:

- `history.listRewindPoints()` lists one point per user turn; its `eventId` is the id of that turn's `user.message` event. The id `send()` returns is a different id.
- `rewind` in `conversation` mode at turn 2 of 3 answers `outcome: success` with `eventsRemoved`; the next turn knows only turn 1. The cut holds after a new CLI process and `resumeSession`.
- While a turn runs, `rewind` answers `session-busy` and changes nothing.
- The agent's todo list is not rewound, and there is no call to clear it.
- The plugin never sets `trackFileChanges`, so `conversation-and-files` mode is not available and files are never restored by the CLI.

Christoph accepted the picks of `message-edit` on 2026-12-03, and this ADR with them on 2026-12-03 at gate P.

## Decision

- **Record where each message is.** The SDK adapter maps the main agent's `user.message` event to a core turn event `user-turn` carrying the event id. The chat saves it with the user's message as `cli: { sessionId, eventId }`. Messages saved earlier have none. The conversation file format stays 1.
- **Rewind in place, in `conversation` mode.** `CopilotSession.rewindTo(eventId)` calls `history.rewind` with `mode: 'conversation'`. Core maps the outcome: `success` is success; `checkpoint-cleanup-failed` and `snapshot-prune-failed` count as success with a warning; `session-busy`, every other outcome and an RPC error (the experimental call is gone or renamed) count as failed.
- **Rewind first, then drop.** The plugin removes messages from the conversation only after a successful rewind. A failed rewind changes nothing in the conversation. When the session is not open in the view, it is resumed first, as for a send.
- **Reset when a rewind is not possible.** When the edited message has no `cli`, its `cli.sessionId` is not the conversation's last recorded session, or that session can no longer be resumed, the plugin still removes the messages, drops the session (its id stays recorded, so deleting the conversation deletes it), and marks the conversation so that its next message starts a new session with the "earlier turns" divider. The mark is a saved flag on the conversation (`newSessionNext`, accepted by Christoph on 2026-12-03), so it holds after a restart and in every chat view, and it is cleared when the new session is recorded. A rewind whose session can no longer be resumed continues as this reset without asking the user again (accepted by Christoph on 2026-12-03).

## Alternatives considered

- **A new session per edit, replaying the kept turns as text.** Costs tokens on every edit, loses tool results and reasoning the CLI keeps, and duplicates the CLI's own history.
- **Fork per edit (`sessions.fork({ sessionId, toEventId })`).** Works in the probe and would keep the old branch, but every edit adds a session to the store and to the conversation's recorded ids, and the plugin has no UI for branches. Kept as a feature idea for "branch from here".
- **`history.truncate`.** Also works in the probe, but is lower-level; `rewind` takes the user turn's event id the plugin records and answers with a structured outcome (busy, cleanup failures) the plugin can map.
- **Always reset (drop the session) on edit.** Simple, but every edit would lose all earlier turns too.

## Consequences

- An edit costs no tokens and keeps the earlier turns in Copilot's memory.
- The plugin depends on an experimental SDK call. `tests-integration/session-rewind.test.cjs` checks it and must be re-run after every CLI or SDK update; if the call goes away, every edit fails with a notice and changes nothing, and messages remain editable only by a later change.
- The agent's todo list and its note edits from removed turns are not undone (known gaps; `rewind-note-edits` for notes).
- Messages without a usable `cli` can only be edited with a reset until `rewind-older-turns` rebuilds Copilot's memory with `history.importConversation`.
- `message-regenerate` can reuse `rewindTo` and the same flow.
