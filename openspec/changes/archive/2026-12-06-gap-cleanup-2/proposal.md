# Proposal: gap-cleanup-2

## Why

Three gaps from the known-gaps register each leave the user with a wrong or confusing result:

- a reply whose images or embedded notes load after its text ends off screen, because only user messages keep a view at the end while they grow;
- a reply whose chat view is closed while it streams is saved as completed, so the conversation shows a cut-off reply as finished;
- an editor action whose model returns no response shows the CLI's chat wording "No response was returned. Send your message again to retry." as "Copilot error: …", which tells the user to send a message when there is none to send.

## What Changes

- **(a) Replies follow late growth.** The chat watches every shown message for growth, replies as well as user messages, with the rule user messages already have: while the chat shows the end, growth keeps it at the end; a user who scrolled up is not pulled back down. A message drawn again stops being watched under its old element.
- **(b) Closing a chat view cancels its turn the way Stop does, and the reply is saved as cancelled.** The closing view denies its open approval cards, cancels its running turn, waits for the turn to end (2 seconds at most), then closes its sessions. The reply keeps its text, is marked as cancelled, and its running tool blocks read "cancelled: chat closed". Only the closing view is touched; other chat views keep running. When the plugin unloads, each view runs the same sequence (design.md Decision 11), so the reply is saved as cancelled there too, or loads as interrupted if Obsidian quits before the turn has ended; it is never saved as completed. A Reconnect runs the same order but ends the turn the way Stop does: the view stays open, running blocks read "cancelled: turn stopped" and the "Request aborted" notice shows, as today.
- **(b, found) Leaving a conversation closes its session after its turn has ended.** A switch or a new conversation today closes the session right after the cancel. A probe against CLI 1.0.117 shows that the CLI then never confirms the cancel (`session.idle` does not arrive), so the turn ends only after 10 seconds, and a message typed in the new conversation meanwhile is queued and then held. The session is now closed once the turn has ended (design.md Decision 6; Q6, accepted by Christoph at gate P).
- **(c) An editor action with no response says so in its own words.** The SDK adapter carries `session.error`'s `errorType` and `errorCode` to the core turn result. When an action or inline edit fails because Copilot returned no response, it shows the existing notice "Copilot's reply was empty. Nothing changed." instead of "Copilot error: …". Every other failure keeps "Copilot error: …". The chat is unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: MODIFIED "The reply streams into the chat" (the chat keeps showing the end while a reply grows, also when its embeds load late, and never pulls a user who scrolled up); MODIFIED "Closing the chat view ends its sessions" (the reply is saved as cancelled, its running blocks read "cancelled: chat closed", other views are untouched, the same on unload); MODIFIED "Starting another conversation ends the running turn" and "Switching to an earlier conversation ends the running turn" (the session closes once the turn has ended; Q6).
- `editor-actions`: MODIFIED "An empty reply from an editor action changes nothing and says so" (also when Copilot returned no response) and "A failed or cancelled editor action changes nothing" (that failure shows the empty-reply notice, not the error).
- `conversation-history`: MODIFIED "A reply saved while it ran shows as interrupted" (its example "because the chat view closes" no longer holds: a closed view now saves the reply as cancelled; the interrupted case remains for a quit before the turn has ended).

## Out of scope

- Background chats (feature idea 14) and anything that keeps a turn running after its view closes.
- The chat's handling of a no-response error; a notice of its own for any other `errorType` (rate limits, authentication, quota).
- Scroll behaviour other than late growth: the 40 px follow rule, scrolling on send or reopen.
- The wording of running tool blocks after a switch (they keep "cancelled: turn stopped"; only cards say "cancelled: conversation switched").
- Copy and Insert on cancelled replies; `![[Note]]` in a user message; editor-actions F5, F17, F19, F20.
- The user guide and the known-gaps register, which are updated after the merge.
- **Findings:** anything this change finds in the areas it touches (chat scrolling, closing a chat view, turn errors, editor-action notices) is fixed inside it (Christoph, pick 6: no new known gaps). Something outside these areas, or that would take the change past about 18 tasks, is a stop for Christoph, not a register row.

## Settings and log output

- **plugin-settings:** no setting is added, renamed or removed; no migration. Conversations keep their stored format (a reply's `turn.status` already allows `cancelled`).
- **diagnostics-logging:** one new info line and one changed info line, no message or note text:
  - `chat-session` info `Chat closed during a turn` with the conversation id, whether the turn ended within the time limit, and whether a close or an unload caused it. A Reconnect logs no such line.
  - `editor-actions` info `Action reply empty, nothing inserted` now also for the no-response failure, with the action name, the model and the error type. That failure no longer logs the `editor-actions` error line `Copilot SDK error:`.
  - No log point for (a).

## Known gaps

From the PM register (`known-gaps.md`); the register is updated after the merge.

- **Fixes (chat-session):** "A reply whose embeds (images, notes) load after its text is shown can leave the view short of the bottom: replies follow new content only within 40 px of the end, and late growth gets no scroll. User messages keep a view at the end (user-message-markdown, `pinned` and a `ResizeObserver`)." Status after merge: fixed.
- **Fixes (chat-session):** "A reply whose chat view is closed while it streams is saved with status `completed` instead of cancelled, so the conversation shows a cut-off reply as finished." Status after merge: fixed.
- **Fixes (editor-actions, no register row; Christoph at gate V of gap-cleanup-1, 2026-12-05 22:00Z):** an editor action whose model returns no response shows the CLI's chat wording "No response was returned. Send your message again to retry." Status after merge: fixed.
- **Settles (editor-actions):** "A completed reply that is empty after trimming changes nothing and shows no notice." Archived as fixed; its human check is still owed. The no-response case can be triggered reliably (design.md Decision 9), so VERIFY sees the empty-reply notice in the dev Obsidian (task 5.3). Status after merge: check done.
- **Found and fixed (chat-session):** closing a session right after its cancel stops the CLI from confirming it; a switch or new conversation then holds the turn for 10 seconds and holds messages typed meanwhile (design.md Decision 6). Status after merge: fixed (Q6, accepted by Christoph at gate P).
- **Found and fixed (chat-session):** a message drawn again under the same id stays watched under its old element (design.md Decision 1). Status after merge: fixed.

## Impact

- Core: `src/core/runtime/manager.ts` (tells `beforeStop` whether the plugin unloads or the CLI restarts), `src/core/turn/` (`events.ts`: `errorType`/`errorCode` on the `error` event; `run-turn.ts`: the fields and `replyEmpty` on `TurnResult`), `src/core/chat/` (`run-state.ts`: the `ChatClosed` abort reason; `turn-messages.ts`: the reply's cancel cause), `src/core/chat/transcript/` (`reducer.ts`, `ending.ts`: running blocks of a closed chat), `src/core/chat-session/session-manager.ts` (deny without closing), `src/core/actions/run.ts` (`isNoResponse`).
- Adapters: `src/adapters/sdk/session.ts` (maps `errorType`, `errorCode`).
- UI: `src/ui/chat/message-list.ts` (observer), `src/ui/chat/chat-view.ts` and `chat-views.ts` (`onClose` and `resetSessions` share one close sequence, which knows its cause), `src/main.ts` (passes the cause), `src/ui/chat/send-flow.ts` (the running turn's end as a promise; the save starts before the UI updates), `src/ui/chat/conversations.ts` (`leave`), `src/ui/editor/editor-actions.ts` (notice).
- Tests: unit tests per group; one new opt-in integration test (`tests-integration/no-response.test.cjs`).
- Docs: `docs/architecture.md`; `AGENTS.md` (re-run the no-response integration test after every CLI update).
- No new dependency, no ADR, no SDK or CLI change.
