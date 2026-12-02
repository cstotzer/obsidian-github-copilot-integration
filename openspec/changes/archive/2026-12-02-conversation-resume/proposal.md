# Proposal: conversation-resume

## Why

You can switch back to an earlier conversation and type into it, but the next message starts a fresh Copilot session. The transcript shows the earlier turns, but the model sees none of them. The same happens to the current conversation after an Obsidian restart, a model change, a Reconnect or a Copilot crash (chat-session gap "Sessions are not resumed", F18). Each conversation already records the ids of its Copilot sessions (`conversation-store`), and the CLI keeps sessions on disk until they are deleted. So the chat can continue where the conversation left off. Christoph decided product question 8 on 2026-12-02: saved conversations **resume** their sessions; deleting them comes with deleting the conversation (`conversation-delete`).

## What Changes

- **Resume on the next message.** When a conversation has no open session in the chat view and recorded sessions before, its next message resumes the conversation's last recorded Copilot session instead of creating one, so the model knows the earlier turns. This covers switching to an earlier conversation, an Obsidian restart, a model change, a Reconnect, a settings restart of Copilot and a Copilot crash. Only viewing a conversation opens nothing.
- **Current settings apply.** A resumed session gets what a new one gets: the conversation's current model, the current system message ("Agents can change notes"), plugin tools, sub-agents and tool permission rules. Changing the model therefore keeps the earlier turns.
- **Fallback.** When the session cannot be resumed (the CLI no longer has it, it was made on another machine, or the CLI rejects the resume), the chat starts a new session as today and the reply shows one neutral line: "Copilot no longer has the earlier turns of this conversation." The message is never blocked by a failed resume. A failure to create the new session fails the turn as today.
- **Not resumed:** a session the plugin dropped because the CLI did not confirm a cancel (it may still be busy); its conversation's next message in that view starts a new session, as today.
- **What a resumed session does not bring back.** Work interrupted when the session was left stays interrupted: an approval card that was open is not shown again. "Allow for this session" approvals start empty, so the first covered call asks again. The todo list is read once after a resume, so it shows again when the session still has one.
- **Logging.** `chat-session` info "Session resumed" (conversation and session ids) and warn "Session could not be resumed; starting a new one" (ids and the error). The existing debug line "Session created" is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "Each conversation has its own session" (a conversation with recorded sessions resumes its last one); "The user picks the model per conversation" (the next message resumes the session with the new model); new requirements "A continued conversation resumes its last session", "A session that cannot be resumed is replaced by a new one".
- `conversation-history`: "A conversation records its Copilot sessions" is replaced by "A conversation records the Copilot sessions it started": every new session is still recorded and never deleted, a resumed one is not recorded twice, and the old requirement's "never resumes" and its model-change scenario go.

Settings: none (`plugin-settings` unchanged). Log output: two new `chat-session` lines (info, warn); the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **"Sessions are not resumed"** (chat-session) and the chat part of **F18**: fixed for chat. Editor actions keep their own sessions (F18 editor-actions row, unchanged).
- **F18** retention ("every chat thread stays in the CLI's session store … never deleted"): unchanged, now on purpose: sessions are kept so that they can be resumed. `conversation-delete` deletes a conversation's sessions with it.
- The status line and todos after a reload (chat-session gap): the todo list comes back from a resumed session; the context indicator still fills only after the first turn.
- Found (new row): the same conversation open in two chat views can resume the same Copilot session in both. For tabs (roadmap row 12).

## Out of scope

- Editor actions' sessions (F18 editor-actions row).
- Rebuilding a transcript from the CLI's session events, or reading sessions the plugin did not record.
- Continuing interrupted work after a resume (`continuePendingWork`).
- Deleting CLI sessions, a retention limit (`conversation-delete`).
- One session open in two chat views at once (tabs, row 12).
- Choosing which recorded session to resume; only the last one is resumed.

## Impact

- **Code:** `src/core/runtime/manager.ts` (`resumeSession`, waits and fails like `createSession`); `src/core/chat-session/session-manager.ts` (`ChatRuntime.resumeSession`, resume-or-create in `getOrCreateSession`, the not-resumed notice, the dropped-session rule, log lines, todo read after resume); `src/core/turn/events.ts` and `src/core/chat/transcript/reducer.ts` (a `session-not-resumed` event and its notice); `src/core/chat/transcript/items.ts` (`NoticeKind` `not-resumed`). The SDK adapter already has `resumeSession`; no SDK or `build.js` change.
- **Tests:** `tests/chat-session-manager.test.cjs`, `tests/runtime-manager.test.cjs`, `tests/transcript-reducer.test.cjs`, `tests/chat-turns.test.cjs`; new integration cases in `tests-integration/` (resume keeps the earlier turns, resume with another model, resume of an unknown id).
- **Docs:** ADR 0026 (a conversation resumes its last Copilot session; sessions are kept until the conversation is deleted); `docs/architecture.md`.
- **Dependencies:** none.
