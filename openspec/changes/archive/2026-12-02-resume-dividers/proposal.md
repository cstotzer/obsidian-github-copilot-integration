# Proposal: resume-dividers

## Why

Review feedback on `conversation-resume` (PR #28): after a switch, a restart or a model change, nothing in the chat says that the conversation continued in its earlier Copilot session, and when it could not, the "earlier turns" line looks like any other muted note and is easy to miss. Christoph asked for a wavy divider: green with "Resumed" when the session was resumed, red with the existing text when it was not.

## What Changes

- **Resumed divider.** When a message resumes the conversation's last Copilot session, the reply starts with a divider across the transcript: a wavy line on both sides of the label "Resumed", in the theme's green. It shows only on the message that resumed the session, not on later ones, and it is saved with the conversation.
- **Not-resumed divider.** The line "Copilot no longer has the earlier turns of this conversation" becomes the same kind of divider, in the theme's red, instead of a neutral muted line with a marker.
- Both use the theme's colour variables, so they follow light and dark themes and custom themes. Neither has a marker on the reply's line.
- Saved conversations that already hold the "earlier turns" line show it as the red divider.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "A session that cannot be resumed is replaced by a new one" (the line becomes a red divider); new requirement "A resumed session is marked in the reply".

Settings: none (`plugin-settings` unchanged). Log output: none; the existing "Session resumed" info line is unchanged.

Known gaps (register kept outside this repo): none fixed or found. This refines the `conversation-resume` change in the same PR.

## Out of scope

- Dividers for other notices (cancelled, compaction, errors).
- Showing which model or session was resumed in the divider.
- Any change to when a session is resumed.

## Impact

- **Code:** `src/core/turn/events.ts` (`session-resumed`), `src/core/chat-session/session-manager.ts` (emit it after a resume), `src/core/chat/transcript/items.ts` and `reducer.ts` (notice kind `resumed`), `src/ui/chat/renderers/simple.ts` (dividers), `styles.css`.
- **Tests:** `tests/chat-session-manager.test.cjs`, `tests/transcript-reducer.test.cjs`, `tests/transcript-view.test.cjs`, `tests/transcript-saved.test.cjs`, `tests/chat-turns.test.cjs`.
- **Docs:** `docs/architecture.md` (one line on the dividers). No ADR: the decision stays inside the transcript renderer.
- **Dependencies:** none.
