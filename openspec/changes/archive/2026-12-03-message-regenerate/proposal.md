# Proposal: message-regenerate

## Why

`message-edit` lets the user go back to any sent message, but retrying a reply that went wrong is still clumsy (today: Edit the last message, confirm a dialog, press Enter on the unchanged text). ChatGPT's "Regenerate" does it in one click. Everything needed exists: each user message records where it is in Copilot's session, `ChatSessionManager.rewind` cuts the session back in place (ADR 0028), and the reset path handles messages Copilot cannot rewind to. This change adds the Regenerate entry point of the rewind plan Christoph accepted on 2026-12-03 (split row 2). Reaching an old message in a long conversation without scrolling (a picker command) is left for a later change, `message-edit-picker` (Christoph, 2026-12-03: "drop the picker command").

## What Changes

- **Regenerate on the last reply.** The conversation's last reply offers a Regenerate icon after Copy and Insert, in the same quiet style, when the reply has ended (completed, cancelled, failed or ended otherwise; also a reply with no text of its own). It is hidden while a turn runs in that view and while the reply streams. Older replies do not offer it.
- **Regenerate = rewind + resend.** Copilot forgets the reply's user message and the reply (the existing rewind), both are removed from the chat and the saved conversation at once, every chat view updates, and the same text is sent again through the normal send path with the current model and the current note context. The input and any draft in it stay as they are. No dialog for a normal regenerate.
- **Failures as in Edit.** A rewind Copilot does not confirm changes nothing and shows a notice, and a message typed while it waited is held in the queue with Play; Copilot not running shows the usual "not running" text; a session that can no longer be resumed continues as a reset.
- **Replies Copilot cannot rewind to** (sent before message-edit, in an earlier session, or after a reset): Regenerate resets Copilot's memory of the conversation as Edit does and resends; the new reply starts with the existing "earlier turns" divider. When the conversation has earlier turns, Regenerate asks first (a reset loses far more than one reply; Q1, accepted by Christoph on 2026-12-03).
- **The "earlier turns" divider's label** takes the same orange warning tone as its hairline and glyph (Christoph, 2026-12-03, "include, orange"; was a known gap).
- **Logging** (`chat-session`): new info "Reply regenerated" (conversation id, session id, events removed); the rewind log points of `ChatSessionManager.rewind` and the info "Rewind not possible; session reset" are reused. No prompt or reply text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-controls`: new requirements "The last reply offers Regenerate", "Regenerate replaces the last reply with a new one", "A regenerate Copilot does not confirm changes nothing", "Regenerating a reply Copilot cannot rewind to resets Copilot's memory".
- `chat-session`: "A resumed session is marked in the reply" (the "earlier turns" divider's label in the warning tone; scenario "A calm look"); new requirement "Regenerates are logged without message text".
- `conversation-history`: "An edited conversation is saved at once" also covers a regenerate.

Settings: none (`plugin-settings` unchanged). Log output: the `chat-session` line above; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **Roadmap row 13 / FR-5** ("edit an earlier prompt and resend it, regenerate a reply, and copy a reply or insert it into a note"): **partly fixed → fixed for regenerate**; deleting one turn in the middle stays impossible (the CLI cuts only a suffix).
- **chat-session, "earlier turns" divider label colour** (muted grey text next to a warning-toned line and glyph): **fixed** (orange).
- **chat-session, same conversation in two chat views** (the second view still offers Edit while the other runs a turn; fails safely with `session-busy`): **still open, extended**: Regenerate inherits it and fails the same safe way.
- **chat-controls, messages Copilot cannot rewind to reset Copilot's memory**: **still open, extended** to Regenerate (follow-up `rewind-older-turns`).
- **chat-controls, the agent's note edits and todo list from removed turns stay**: **still open, extended** to a regenerated reply (follow-up `rewind-note-edits`; no SDK call clears todos).
- **Found:** the active note and selection sent with a message are not saved with it, so a regenerate resends with the context of now (design.md Decision 6). Recorded as a new known gap candidate.

## Out of scope

- Undoing the agent's note edits from removed turns through the undo journal (`rewind-note-edits`).
- Rebuilding Copilot's memory for older messages with `history.importConversation` instead of a reset (`rewind-older-turns`).
- Branching a conversation from a message with `sessions.fork` (feature idea); keeping old replies or variants ("< 1/2 >"; not planned).
- Deleting one turn in the middle (the CLI cuts only a suffix); clearing todos from removed turns (no SDK call).
- Regenerating with a different model picked in place (the current model is used).
- The command "Edit an earlier message…" and its picker (the active chat view's user messages, newest first, filtered by typed words, running the existing Edit flow), including the idea of Esc Esc on an empty input to open it: a later change, `message-edit-picker` (Christoph, 2026-12-03: "drop the picker command").
- Saving the note context or selection with each message so a regenerate can resend it.

## Impact

- **Code:** new `src/core/chat-session/message-regenerate.ts` (which reply offers it, the plan, the reset dialog text); `src/ui/chat/message-edit.ts` (the shared "forget from here" step extracted from `editMessage`); new `src/ui/chat/message-regenerate.ts` (the flow); `src/ui/chat/message-view.ts` (`MessageActions.regenerate`, the icon); `src/core/chat/queue.ts` (`hold`, so text typed during a regenerate that ends without a send is held); `src/chatView.ts` (wiring, which message is last, the new `sendOrQueue` helper and the busy state); `styles.css` (the icon's hide rule, the divider label).
- **Tests:** `tests/message-view.test.cjs`, `tests/message-edit.test.cjs`, new `tests/message-regenerate.test.cjs`, `tests/chat-turns.test.cjs`, `tests/chat-styles.test.cjs`. No new integration test (rewind and send are covered by `tests-integration/session-rewind.test.cjs`).
- **Docs:** `docs/architecture.md` (the new modules). No ADR (ADR 0028 covers the mechanism).
- **Dependencies:** none.
