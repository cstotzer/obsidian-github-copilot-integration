# 0028. Editing a message rewinds the conversation's Copilot session in place

- Status: Proposed
- Date: 2026-12-03
- Capabilities: chat-controls, chat-session, conversation-history; later message-regenerate, rewind-note-edits, rewind-older-turns

## Context

A conversation only grows: a badly worded prompt or a wrong reply stays in the agent's context, and the user can only add a correction. Open product question 1 asked how to edit and resend: replay the history into a new session up to the edited prompt, or fork a saved transcript.

Since conversation-resume (ADR 0026) a conversation keeps one Copilot session across restarts and switches, and records its session ids. The Copilot CLI (1.0.117, SDK 2.0.4) offers an experimental `session.rpc.history.rewind({ eventId, mode: 'conversation' })`. Probes on 2026-12-02 showed: one rewind point per user turn, identified by the `user.message` event's id (not the id `send()` returns); a rewind removes that turn and every later one in place, with no replay and no token cost; the cut holds after a new CLI process and a resume; while a turn runs the call answers `session-busy` and changes nothing; the agent's todo list is not rewound. Christoph accepted the picks of `drafts/rewind-edit-resend.md` on 2026-12-03.

## Decision

- **Record each user message's place.** The SDK adapter maps the CLI's `user.message` event to a core turn event with its event id and session id, and each user message saves `cli: { sessionId, eventId }`. Messages saved earlier have none. The conversation format stays 1.
- **Rewind on the session port.** `CopilotSession.rewindTo(eventId)` calls `history.rewind` in `conversation` mode. Core maps the outcome: `success` is done; `checkpoint-cleanup-failed` and `snapshot-prune-failed` are done with a warning; `session-busy`, any other outcome and an RPC error are failures.
- **Rewind first, then drop.** The plugin removes the message and every later one only after Copilot confirmed the cut, resuming the conversation's last session first when needed (never falling back to a new session). A failure changes nothing.
- **Reset when no cut is possible.** A message without `cli`, or whose `cli.sessionId` is not the conversation's last session, can still be edited. The plugin drops the messages, closes the session and marks the conversation so its next message starts a new session with the existing "earlier turns" notice. Recorded session ids stay, so a delete still removes them.
- **Rely on the experimental API, pinned by a test.** `tests-integration/session-rewind.test.cjs` is re-run after every CLI or SDK update.

## Alternatives considered

- **Fork per edit** (`sessions.fork({ sessionId, toEventId })`): keeps the old branch, but every edit adds a session the conversation must record and delete, and the UI has no place for branches yet. Left for a "branch from here" feature.
- **Replay** (a new session fed the saved transcript up to the edited message, or `history.importConversation`): works for any message, but costs tokens on every edit and loses tool results and reasoning the CLI keeps. Left for `rewind-older-turns`, for messages that cannot be rewound to.
- **Drop the messages and always start a new session:** simple, but every edit loses all of Copilot's memory of the earlier turns.

## Consequences

- Editing a recent message is cheap and keeps the earlier context exactly.
- The chat and Copilot's memory never disagree: either both are cut, or neither, or Copilot's memory is reset knowingly.
- The plugin depends on an experimental CLI API; a CLI that drops it turns every edit into a failure until the plugin adapts.
- Note edits, files and todos from removed turns are not restored; `rewind-note-edits` handles note edits through the undo journal.
- Later changes (Regenerate, an "Edit an earlier message…" picker) reuse `rewindTo` and the rewind-or-reset decision.
