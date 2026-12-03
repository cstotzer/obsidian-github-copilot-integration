# Proposal: subtle-dividers

## Why

The two transcript dividers that came with `resume-dividers` (archived `2026-12-02-resume-dividers`) are louder than what they say: a green wavy "Resumed" line and a red wavy "Copilot no longer has the earlier turns of this conversation" line. "Resumed" is good news and needs no colour; the "earlier turns" line is a caution, not an error. Christoph chose a calmer style and approved a rendered preview of it on 2026-12-03 ("Perfect!"). The chat-session spec prescribes today's green, red and wavy look, so the look cannot change without a spec delta.

## What Changes

- "Resumed" becomes a plain, informational divider: muted text with a small resume glyph, and a thin straight line in the theme's border colour on both sides. No green, no wave.
- "Copilot no longer has the earlier turns of this conversation" becomes a soft warning accent: muted text with a small warning glyph in the theme's warning tone, and a faint straight line in that tone on both sides. No red, no wave.
- Both still run across the transcript, have no marker on the reply's line, and take their colours from the theme in light and dark themes.
- CSS in `styles.css` replaces the wave mask with a straight hairline; `NoticeView` (`src/ui/chat/renderers/simple.ts`) renames the wave elements to line elements and adds a glyph element (design.md Decision 2, Proposed).
- Tests follow the new structure (`tests/transcript-view.test.cjs`) and guard the look against silent regression (`tests/chat-styles.test.cjs`).
- `docs/architecture.md` describes the dividers as straight lines with a muted or warning accent.

Unchanged: when a divider appears, its text, the saved notice and its format, the reducer, the turn events, the session manager, and every other notice (Cancelled, errors).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: the look of the two dividers in three requirements ("A session that cannot be resumed is replaced by a new one", "A resumed session is marked in the reply", "After a reset by Edit the next message starts a new session"): no longer green, red or wavy; "Resumed" is plain and informational, the "earlier turns" divider a soft warning accent; their scenarios follow.

`chat-controls` is not modified: its scenario "The next message after a reset" names only the divider's text, which stays the same.

## Impact

- **Code:** `styles.css` (the divider rules in the "Chat transcript" section), `src/ui/chat/renderers/simple.ts` (`NoticeView`). Nothing in `src/core/` changes behaviour.
- **Tests:** `tests/transcript-view.test.cjs`, `tests/chat-styles.test.cjs`.
- **Docs:** `docs/architecture.md` (the transcript line).
- **Settings (plugin-settings):** none added or changed; no migration.
- **Log output (diagnostics-logging):** none added or changed.
- **Saved data:** none; a saved `resumed` or `not-resumed` notice from before this change renders in the new look.
- **ADRs:** none. ADR 0026 and ADR 0028 say only that the "earlier turns" notice or divider exists, not how it looks.
- **Dependencies:** none.

## Known gaps

Fixes none, partly fixes none, finds none. No register row is about the dividers' look; this change comes from Christoph's review feedback.

## Out of scope

- When a divider appears, its text, the saved notice, and the other notices (Cancelled, errors).
- The user guide (`Conversations.md`, `Chat.md`, `Troubleshooting.md`) and the known-gaps row that call the divider red or wavy: updated after the merge, outside this repo.
- Draft PR 33 (`fix/transcript-selectable`), which edits other rules in `styles.css` and `tests/chat-styles.test.cjs`.
