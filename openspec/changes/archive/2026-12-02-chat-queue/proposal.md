# Proposal: chat-queue

## Why

Today the chat input does nothing while the agent works: Enter and Send are ignored until the turn has ended (requirement "Chat turns do not overlap"; `handleSendMessage` returns early while `abortController` is set). With tool calls, approval cards and sub-agents, a turn now takes minutes, so the user has to keep the next thought in their head or in another note. Claude Code and Copilot Chat in VS Code let the user type while the agent works: the message waits in a queue that the user can see and take back. It was decided on 2026-11-30 (research note on a Claude Code-style chat, decision D3) that the plugin holds that queue itself and sends the next message only after the turn has ended.

## What Changes

- **Enter while a turn runs queues the message.** While a turn runs, also during a cancel the CLI has not confirmed yet, Enter adds the trimmed input to a queue and clears the input. An empty input queues nothing. Shift+Enter is unchanged. The button stays Stop, and clicking it still cancels. Turns never overlap.
- **Queued messages are shown.** Each queued message is a grey, muted block below the running reply and above the input, in the conversation's column (ADR 0020). It is marked as queued and has an Edit button. Queued messages are not part of the saved conversation until they are sent.
- **Sent one by one after a completed turn.** When a turn completes, the first queued message is sent as its own turn, through the same path as a typed message. It gets its own user message and reply, the active note is read when it is sent, and it takes the undo notes. Its selection chip is the one attached when it was queued.
- **Held after any other ending.** After a cancelled turn (Stop, Escape, a cancel the CLI did not confirm), a failed or inactive turn, a lost runtime, or "Copilot isn't running", nothing more is sent automatically. The queued messages stay in order as held blocks, each with **Play** (send this one now, only while no turn runs) and **Edit**. Playing one does not restart automatic sending for the others.
- **Up and Edit take messages back.** With the caret on the input's first line and no selection, Up moves all queued messages into the input, in order, joined by a blank line, before any text already there. Edit moves one. `prompt-recall` extends Up later.
- **Starting another conversation ends the running turn (known gap folded in).** The code already cancels the running turn and closes the session when the user starts a new conversation, but the spec says so only for an open approval card. The requirement now covers any running turn, and queued messages move into the input, as with Up.
- **Send path shared.** The send logic moves out of the input read, so a typed, a queued and a played message share one path.
- **Logging.** New `chat-session` lines (design.md, Logging). None of them logs a message's text.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: Enter while a turn runs queues the message ("The user sends a message from the chat input"). The "Send right after cancel" scenario queues the message and holds it when the cancelled turn ends ("Chat turns do not overlap"). New requirements cover the queue: shown as queued, sent one by one after a completed turn, held after any other ending and sent then only by Play, taken back with Up and Edit, and logged without message text. "Starting another conversation denies open approval cards" is renamed "Starting another conversation ends the running turn" and covers any running turn and the queue. The stale baseline "Without a connection the chat sends nothing" is renamed "Without a running Copilot the reply says why" and describes what the code has done since runtime-manager (no code change); the queue's "not running" scenario relies on it.

Settings: none (`plugin-settings` unchanged). Log output: new `chat-session` debug and info lines (design.md, Logging). The `diagnostics-logging` spec is unchanged.

Known gaps (`docs/known-gaps.md`), updated in this change's docs tasks:
- **Fixes:** the `conversation-history` row "Starting a new conversation while a reply streams hides that reply: it keeps running, is saved into the earlier, now unreachable conversation, and the button stays Stop until it ends." Checked on 2026-12-02 in the code and the dev vault (design.md, Decision 9). The turn is cancelled, the reply is saved as cancelled with the earlier conversation, and the button reads Send again once the CLI confirms the cancel. The row moves to the archive as fixed (tool-permissions behaviour, specified by chat-queue). The earlier conversation being unreachable is F14.
- **Adds:** "Queued messages are not saved: closing the chat view or reloading the plugin drops them" (`chat-session`, open).
- **Adds (found while checking the gap above):** after the user starts a new conversation while a turn runs, the status line of the new, empty conversation shows the earlier conversation's context use once that turn ends (`chat-session`, open). It is recorded only; this change does not fix it (design.md, Decision 9).

## Out of scope

- Steering the running turn, "send now", the SDK's `send({ mode: 'enqueue' | 'immediate' })` and the experimental `session.rpc.queue.*` RPCs (D3). Revisit only if the SDK's queue API leaves experimental.
- Saving the queue across reloads (the new known-gap row).
- Editing or reordering queued messages in place: take back, edit, queue again.
- Prompt history with Up and Down (`prompt-recall`, the next change).
- Rewind and edit-and-resend of an earlier prompt (`chat-controls`), the `/` and `@` menus and the CodeMirror input (roadmap row 15).
- The editor-actions gap F19 (an open diff review takes Enter and Escape from the whole window); `inlineDiffView.ts` is not touched.
- A runtime status inside the chat view (F6 rest) and session errors passed to the chat (F8 rest).
- No ADR: the queue stays inside `chat-session`.

## Impact

- **Code:** new `src/core/chat/queue.ts` (queue model, pure), `src/core/chat/input-keys.ts` (what Up does, pure), `src/ui/chat/queued-messages.ts` (the queued blocks); `src/chatView.ts` (Enter while running, the shared send path, the turn-end rule, Up, Edit and Play, `createNewThread`); `styles.css`.
- **Tests:** new `tests/chat-queue.test.cjs`; `tests/chat-turns.test.cjs` (the `createChat` fake and new view cases); `tests/queued-messages.test.cjs` on the fake DOM.
- **Docs:** `docs/architecture.md` (`src/chatView.ts`, `src/core/chat/`, `src/ui/chat/` entries), `docs/known-gaps.md`. The `chat-session` row of `docs/product-spec.md` does not describe the chat input, so it stays.
- **Dependencies:** none.
