# Proposal: message-edit

## Why

A conversation only grows. When a prompt was badly worded or a reply went wrong, the user can only add a correction, and the wrong turns stay in the agent's context for the rest of the conversation. Claude Code (Esc Esc) and ChatGPT (edit in place) both let the user go back. The Copilot CLI can now do this cheaply: the experimental `history.rewind` in `conversation` mode cuts a session back to just before one of its user turns, in place, with no replay and no token cost (probed 2026-12-02 on CLI 1.0.117, SDK 2.0.4). This answers open product question 1 (roadmap row 13): rewind in place. Christoph accepted the picks of `drafts/rewind-edit-resend.md` on 2026-12-03.

## What Changes

- **Edit a message.** Each user message gets an Edit (pencil) icon next to Copy. It is hidden while a turn runs in that conversation in this view. Messages waiting in the queue stay queued.
- **Confirm first.** Edit always asks: "Edit this message? It and the N messages after it are removed from this conversation, and Copilot forgets them. This cannot be undone." The dialog also says that the agent's note edits from these turns stay in the notes, and, when the input holds a draft, that the draft is replaced. The confirm button is "Remove and edit" in the warning style (ADR 0014).
- **Rewind first, then drop.** The plugin rewinds the conversation's Copilot session to just before the message (resuming the session first when it is not open in this view). Only after a successful rewind does it remove the message and every later message, save the conversation at once and put the message's text into the chat input, focused, with the caret at the end. A failed rewind shows "Could not edit this message: Copilot did not rewind the conversation" and changes nothing; Copilot not running gives the usual "not running" text. Another chat view showing the same conversation shows the shorter conversation.
- **The edited text is a new message.** It is sent like any other: current model, active note, selection chip, queue, prompt recall.
- **Each user message records where it is in the Copilot session.** The SDK adapter maps the CLI's `user.message` event to a new core turn event, and the user message saves the session id and that event id. The conversation file format stays 1.
- **Messages Copilot cannot rewind to.** A message saved before this change, or one from an earlier session of the conversation, can still be edited. The dialog then says that Copilot's memory of this conversation is reset. The plugin removes the messages, does not resume the old session again, and the next message starts a new session with the existing notice "Copilot no longer has the earlier turns of this conversation".
- **ADR 0028 (Proposed):** "Editing a message rewinds the conversation's Copilot session in place."
- **Integration test** `tests-integration/session-rewind.test.cjs`, re-run after every CLI or SDK update (AGENTS.md pitfall).
- **Logging** (`chat-session`): info "Conversation rewound"; warn "Rewind failed"; warn for a rewind whose cleanup failed; info "Rewind not possible; session reset"; debug when a user turn's event id is recorded. No prompt or reply text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-controls`: new requirements "A user message offers Edit", "Edit asks before it removes messages", "Edit rewinds Copilot's memory before it removes messages", "Edit puts the message's text into the input", "Editing a message Copilot cannot rewind to resets Copilot's memory".
- `chat-session`: new requirements "A user message records its place in the Copilot session" and "Rewinds are logged without content". "Chat turns do not overlap" and "Each conversation has its own session" are unchanged and get baseline tests.
- `conversation-history`: new requirement "An edited conversation is saved at once and shown in every chat view"; "A conversation records the Copilot sessions it started" is unchanged (a rewind or reset records no session and removes none).

Settings: none (`plugin-settings` unchanged; conversations are not in `data.json`, so no settings migration). Log output: the `chat-session` lines above; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **Open product question 1 / roadmap row 13** ("Edit and resend: new session replaying history up to the edited prompt, or fork a saved transcript?"): answered and fixed for edit: rewind in place. Regenerate stays open for `message-regenerate`.
- **Found, not fixed:** the agent's todo list keeps todos created in removed turns; the SDK has no call to clear it (probe P9). The chat keeps showing what the CLI reports.
- **Found, not fixed:** the agent's note edits from removed turns stay in the notes (fixed later by `rewind-note-edits`).
- **Found, not fixed:** messages sent before this change, or from an earlier session of the conversation, can only be edited with a reset of Copilot's memory (fixed later by `rewind-older-turns`).

## Out of scope

- A Regenerate icon on the last reply, and a command or picker "Edit an earlier message…" (`message-regenerate`).
- Undoing the agent's note edits from removed turns through the undo journal (`rewind-note-edits`).
- Rebuilding Copilot's memory for older messages with `history.importConversation` (`rewind-older-turns`).
- Branching a conversation from a message with `sessions.fork`, and keeping old branches.
- Deleting one turn in the middle (the CLI only cuts a suffix).
- Files changed by MCP tools in removed turns, and the CLI's file-restoring rewind mode (the plugin does not track file changes).
- Clearing the agent's todo list.

## Impact

- **Code:** `src/core/chat/types.ts` (`ChatMessage.cli`, a thread marker for "start a new session next"); `src/core/turn/events.ts` (`user-turn`); `src/core/ports/copilot-session.ts` (`rewindTo`); `src/adapters/sdk/session.ts` (map `user.message`, call `history.rewind`); new `src/core/chat-session/message-edit.ts` (rewind-or-reset decision, outcome mapping, the drop); `src/core/chat-session/session-manager.ts` (rewind, reset, user-turn recording and logs); `src/core/conversation-history/store.ts` and `format.ts` (read the new keys); `src/core/chat/transcript/reducer.ts` (ignores `user-turn`); `src/ui/chat/message-view.ts` (Edit icon), new `src/ui/chat/edit-dialog.ts`; `src/chatView.ts` (edit flow; moved out where it fits); `src/main.ts` (other views re-render); `styles.css` if needed.
- **Tests:** `tests/sdk-session.test.cjs`, `tests/chat-session-manager.test.cjs`, new `tests/message-edit.test.cjs`, `tests/conversation-format.test.cjs`, `tests/conversation-store.test.cjs`, `tests/message-view.test.cjs`, `tests/chat-turns.test.cjs`, `tests/transcript-reducer.test.cjs`, `tests/helpers/fake-session.cjs` (`rewindTo`); new `tests-integration/session-rewind.test.cjs`.
- **Docs:** ADR 0028 (Proposed), `docs/adr/README.md`, `docs/architecture.md`, AGENTS.md (pitfall line).
- **Dependencies:** none. Relies on the SDK's experimental `history.rewind`.
