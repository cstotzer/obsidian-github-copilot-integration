# Proposal

## Why

Two small defects show up when a chat turn ends:

1. When the user starts a new conversation while a reply runs, the running turn is cancelled (chat-queue). When that turn ends, the chat view puts the status line into its idle state with the *ended turn's* conversation (`statusLine.stop(model, contextUse.get(currentThread.id))` in `src/chatView.ts`). The new, empty conversation's status line then shows the earlier conversation's context use, for example "4% context used". The idle status line should always describe the conversation on screen.
2. The `chat-session` info line "Turn ended: …, N denied" counts every tool completion the CLI ends with code `denied` (`TurnStats.count` in `src/core/chat-session/session-manager.ts`). The plugin's own refusals (a write refused before its card, a refused rule) and cancelled approval cards reach the CLI as `denied` too, so they inflate the count, although their blocks show "refused", "failed" or "cancelled". A reader of the log takes "denied" to mean the user (or the policy) said no.

## What Changes

- At the end of a turn the status line shows the idle state of the conversation that is current when the turn ends: its model and, once known, its context use, or no context use. The context use the ended turn reported stays recorded for the ended turn's conversation (the chat has no way back to it yet, F14).
- The "Turn ended" info line counts as denied only the calls whose block shows them as denied: denied by the user or denied by policy (ADR 0023 endings `denied-user`, `denied-policy`). The plugin's refusals are no longer counted as denied; a separate refused count is added (wording in design.md, Decision 3, Proposed). A cancelled call and a call the CLI ended as `denied` with no known ending are not counted as denied either.
- The counts are taken from the endings the turn already knows (`permission-resolved` and `tool-ending` events), never from text matching.
- Tests first, against the current code, for the touched baseline requirements ("The chat shows a status line", scenario "Idle after a turn"; "Chat turns are logged without their content"), then the fixes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "Chat turns are logged without their content" now names refused calls next to denied ones in the turn's end line (MODIFIED). Two ADDED requirements: "The idle status line describes the conversation on screen" (also when a turn of another conversation ends, with a scenario for a new conversation during a running turn) and "The turn log counts a call as its block shows it" (denied only when shown as denied, by the user or by policy; refused only when shown as refused; failed and cancelled count as neither). "The chat shows a status line" is unchanged.

Settings: none (`plugin-settings` unchanged). Log output: the existing `chat-session` info line "Turn ended" changes its denied count and gains a refused count (design.md, Logging). No new log points; nothing new needs redaction. The `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo, updated after the merge):
- **Fixes:** *chat-session:* "After a new conversation is started while a turn runs, the status line of the new, empty conversation shows the earlier conversation's context use once that turn ends: the ended turn's `statusLine.stop()` uses its own conversation." (found in chat-queue, 2026-12-02, design.md Decision 9). New status: fixed by turn-end-fixes.
- **Fixes:** *chat-session:* "The `chat-session` info line 'Turn ended: …, N denied' counts every call the CLI ends with code `denied`, so a refusal by the plugin (a write refused before its card, a refused hook) counts as denied, though its block shows it as refused or failed." (found in tool-block-outcomes, 2026-12-01). New status: fixed by turn-end-fixes.
- **Finds:** none yet; anything found while applying is added here and in `tasks.md`.

## Out of scope

- Context use and todos after a reload (separate known gap, with session resume F18).
- Any other status-line or turn-log change (for example counting failed or cancelled calls in the "Turn ended" line, or changing the debug "Turn events" line).
- The transcript's `finish()` fallback for cards still open when a turn ends.
- The view's `ReplyTranscript.counts()` / `toolCounts()` helper (unused for the log line) stays as it is.
- No ADR: both fixes stay inside `chat-session` and follow ADR 0015 and ADR 0023.

## Impact

- **Code:** `src/chatView.ts` (the turn end's status-line call), `src/core/chat-session/session-manager.ts` (`TurnStats`, `logTurnEnd`).
- **Tests:** `tests/chat-session-manager.test.cjs` (the "Turn ended" line with the recording Log), `tests/chat-turns.test.cjs` (a status-line fake for the new-conversation case).
- **Docs:** none; `docs/architecture.md` describes the turn log without its counts, and no structure changes.
- **Dependencies:** none.
