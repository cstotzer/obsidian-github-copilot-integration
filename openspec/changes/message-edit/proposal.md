# Proposal: message-edit

## Why

A conversation only grows. When a prompt was badly worded or a reply went wrong, the user can only add a correction, and the wrong turns stay in the agent's context and in the transcript. Claude Code (Esc Esc) and ChatGPT (edit in place) both let the user go back. The Copilot CLI can do this cheaply: the experimental `history.rewind` cuts a session back to just before one of its user turns, in place, with no replay and no token cost (probed on 2026-12-02 with CLI 1.0.117 and SDK 2.0.4). This answers open product question 1 ("Edit and resend: new session replaying history, or fork a saved transcript?"): rewind in place. Christoph accepted the picks of `prompts/message-edit-proposal.md` on 2026-12-03.

## What Changes

- **Edit on the user's messages.** Each user message offers an Edit (pencil) icon next to Copy, hidden while a turn runs in that conversation. Queued messages stay queued.
- **It asks first.** A dialog says that the message and the N messages after it are removed from the conversation, that Copilot forgets them, and that this cannot be undone; that a draft in the input will be replaced, when there is one; and that the agent's note edits from those turns stay in the notes. The confirm button "Remove and edit" uses the warning style (ADR 0014). It always asks.
- **Rewind first, then drop.** Copilot's session is cut back to just before that message (resumed first when it is not open in this view). Only after Copilot confirms are the message and every later message removed from the chat and the saved conversation. Then the message's text goes into the chat input, focused, with the caret at the end. Sending it is an ordinary send. Every chat view that shows the conversation updates.
- **A failed rewind changes nothing.** The chat shows a notice "Could not edit this message: Copilot did not rewind the conversation" and logs a warning; Copilot not running gives the usual "not running" text.
- **Messages Copilot cannot rewind to.** A message sent before this change, or in an earlier session of the conversation, has no place in the conversation's last session. Edit is still offered; the dialog says that Copilot's memory of this conversation is reset. The messages are removed, the session is dropped (its id stays recorded, so deleting the conversation still deletes it), and the next message starts a new session, whose reply starts with the existing "Copilot no longer has the earlier turns of this conversation" divider.
- **Per-message record.** Every user message sent from now on saves where it is in Copilot's session (session id and the CLI's event id). The conversation file format stays 1.
- **Logging** (`chat-session`): info "Conversation rewound" (conversation id, session id, messages dropped, events removed); warn "Rewind failed" (outcome or error, ids); warn for a rewind that worked but whose cleanup did not; info "Rewind not possible; session reset"; debug when a message's event id is recorded (event id only). No prompt or reply text.
- **ADR 0028 (accepted by Christoph on 2026-12-03):** "Editing a message rewinds the conversation's Copilot session in place."

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-controls`: new requirements "The user's message offers Edit", "Edit asks before it removes messages", "Edit removes the message and the ones after it and returns its text to the input", "An edit Copilot does not confirm changes nothing", "Editing a message Copilot cannot rewind to resets Copilot's memory".
- `chat-session`: new requirements "After a reset by Edit the next message starts a new session" and "Edits are logged without message text".
- `conversation-history`: "A conversation records the Copilot sessions it started" (a reset by Edit keeps the recorded ids); new requirements "A saved message remembers its place in Copilot's session" and "An edited conversation is saved at once".

Settings: none (`plugin-settings` unchanged). Log output: the `chat-session` lines above; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **Open product question 1 / roadmap row 13** ("Edit and resend"): answered and fixed for editing: rewind in place.
- **Found, not fixed:** the agent's todo list from removed turns stays after a rewind; the CLI does not rewind it and the SDK has no call to clear it (probe P9).
- **Found, not fixed:** the agent's note edits from removed turns stay in the notes (follow-up `rewind-note-edits`).
- **Found, not fixed:** a message sent before this change, or in an earlier session of the conversation, can be edited only with a reset of Copilot's memory (follow-up `rewind-older-turns`).

## Out of scope

- A Regenerate icon on the last reply, and a command or picker "Edit an earlier message…" (`message-regenerate`).
- Undoing the agent's note edits from removed turns through the undo journal (`rewind-note-edits`).
- Rebuilding Copilot's memory for older messages with `history.importConversation` (`rewind-older-turns`).
- Branching a conversation from a message with `sessions.fork` (feature idea); keeping old branches.
- Deleting one turn in the middle (the CLI only cuts a suffix).
- Files changed by MCP tools in removed turns.
- Editing a queued message (it already has Edit, chat-queue).

## Impact

- **Code:** `src/core/turn/events.ts` (`user-turn`), `src/core/chat/types.ts` (`ChatMessage.cli`, `ChatThread.newSessionNext`), `src/core/ports/copilot-session.ts` (`rewindTo`), new `src/core/chat-session/message-edit.ts` (plan, outcome mapping, drop), `src/core/chat-session/session-manager.ts` (rewind, reset), `src/core/conversation-history/format.ts` and `store.ts` (read `cli`, clear the reset flag), `src/adapters/sdk/session.ts` (`user.message` mapping, `history.rewind`), `src/ui/chat/message-view.ts` (Edit icon), new `src/ui/chat/message-edit.ts` (dialog and flow), `src/chatView.ts` and `src/main.ts` (wiring, other views); `styles.css` if the icon needs it.
- **Tests:** `tests/sdk-session.test.cjs`, `tests/chat-session-manager.test.cjs`, `tests/conversation-format.test.cjs`, `tests/conversation-store.test.cjs`, `tests/message-view.test.cjs`, `tests/chat-turns.test.cjs`, new `tests/message-edit.test.cjs`, `tests/helpers/fake-session.cjs`; new `tests-integration/session-rewind.test.cjs`.
- **Docs:** ADR 0028 (Accepted), `docs/adr/README.md`, `docs/architecture.md`, an AGENTS.md pitfall line (re-run the rewind integration test after every CLI or SDK update).
- **Dependencies:** none. Relies on the SDK's experimental `history.rewind`.
