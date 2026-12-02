# Proposal

## Why

`chat-transcript` built the reply as a timeline, but the chat still looks like a messenger:
- the user's message is a right-aligned accent bubble;
- a reply is a bordered bubble at 85 % width;
- the line of status dots appears only when a reply has tool or sub-agent blocks (`styles.css`, `.copilot-message.assistant:has(...)`).

So a plain text reply looks exactly as it did before 1.5. The goal (Christoph, 2026-11-30) is the look of the Claude Code app's transcript: no bubbles, one full-width column, and every part of a reply on one vertical line of dots, with the line broken at each of the user's messages so each turn has its own segment. `chat-transcript` described that layout only for tool blocks. This change finishes it.

## What Changes

- **One column at full width.** No bubbles, no right alignment, no accent fill. A thin vertical line on the left runs through each reply. It breaks at each of the user's messages, so each turn gets its own segment, as in the Claude Code app (Christoph, 2026-12-01).
- **A dot for every part of a reply.** Text gets a small neutral dot. Tool, sub-agent and reasoning blocks keep their status dots. Notices get a dot too: an error, a cancel, or a neutral one.
- **The user's message** is a full-width block with a subtle background and rounded corners, and no dot. Its time shows below its text, inside the block, always.
- **Assistant text** is set at the note's text size and line height, styled like a note, not in a box.
- **The reply's footer** is one small, muted, right-aligned line. It always shows the time; in verbose it also shows the duration and tokens, as now.
- **Copy and Insert** become small icon buttons:
  - muted, with no background or border until hovered;
  - an accessible name and a tooltip, no text label, no accent (`mod-cta`) style;
  - shown only while the pointer is over the reply or keyboard focus is inside it.
- **Context and selection chips, status line, todo list:** restyled to match (muted, no heavy borders). What they show does not change.
- **Themes and motion:** theme variables only, so light, dark and community themes work. The entry animation is off under `prefers-reduced-motion`.
- **Code moves to `src/ui/chat/`:** the rendering of a message (its body, footer and Copy and Insert) moves out of `src/chatView.ts` (ADR 0011).

**Out of scope:**
- behaviour changes: queue, rewind, the input editor, permission cards;
- new settings;
- how Markdown is rendered (`markdown-stream.ts` is unchanged);
- the toolbar, the model picker, the Send/Stop button;
- what Insert inserts and where (F21 and the `getCursor` gap stay open).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - ADDED "The conversation shows as one column on a line of markers": the layout as visible behaviour (full width, a line per reply with a marker per part, broken at the user's message, which is set apart without a marker).
  - ADDED "Each message shows its time": the reply's time is always shown; the user's message time always, inside its block, at the same right edge as the reply's. Today both are visible only on hover (`opacity: 0` in `styles.css`), although the spec says both modes show them.
  - MODIFIED "The user switches the transcript between compact and verbose": the sentence on message times moves to the new requirement; its scenario "Message times in compact" now expects the reply's time without hover.
- `chat-controls`: MODIFIED "A completed reply offers Copy and Insert": they are icon buttons with an accessible name and a tooltip, visible while the pointer is over the reply or focus is inside it. The other requirements (what Copy and Insert put where, only the reply's own text) are unchanged.
- `vault-context`: no delta. The context note in the toolbar and the selection chip are restyled, but they show the same text and behave the same. The chip's close button becomes an icon button with an accessible name, and it still removes the chip.

## Settings and log output

- plugin-settings: no new or changed settings.
- diagnostics-logging: no log points added, changed or removed.

## Known gaps

- **Fixes:** none of the listed rows. None of them describes the bubble layout.
- **Adds:** one row. Verbose does not show the number of model steps, although chat-transcript's design.md (Decision 5) lists it: `ReplyTurn` has no step count. This change keeps the footer as it is ("as now") and records the gap.
- **Unchanged:** F21, the Insert `getCursor` row, and the Copy and Insert row on cancelled and failed replies. This change restyles the buttons, but they keep their behaviour.

## Impact

- `styles.css`:
  - the Message Bubbles and chat-transcript sections are rewritten;
  - the input chips, status line and todo list are restyled.
- `src/ui/chat/`:
  - new `message-view.ts`, holding a message's body, footer and actions, moved from `chatView.ts`;
  - renderers give text and notices a dot, and the text body gets Obsidian's `markdown-rendered` class.
- `src/chatView.ts`:
  - `renderMessage`, `addMessageActions` and the footer code move to `src/ui/chat/`;
  - the selection chip's close button becomes an icon button.
- `tests/`: `chat-turns.test.cjs` (Copy and Insert, message footer), `transcript-view.test.cjs` (dots per kind), new `message-view.test.cjs`.
- `docs/architecture.md` (`src/ui/chat/`, `src/chatView.ts`), `docs/known-gaps.md` (one new row), `docs/adr/0020-...` (the one-column layout as a rule for future item kinds).
- No dependencies, no SDK or CLI change, no stored-data change.
