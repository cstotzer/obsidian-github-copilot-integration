# Design

## Context

See proposal.md for the motivation. The layout rule (one column, one line of markers, quiet message actions) is decided in [ADR 0020](../../../docs/adr/0020-the-chat-transcript-is-one-column-on-a-line-of-markers.md), which builds on [ADR 0019](../../../docs/adr/0019-chat-transcript-as-a-timeline-of-typed-items.md). This design implements it.

### Today

- **`src/chatView.ts` builds each message.**
  - `renderMessage()` creates `.copilot-message.user|.assistant`. A reply holds a `TranscriptView` in `.copilot-message-transcript` and a `.copilot-message-starting` status line. A user message holds `.copilot-message-content` with `textContent`.
  - Each message has a footer `.copilot-message-timestamp`: the time and `.copilot-message-meta` (duration and tokens, verbose only).
  - `addMessageActions()` adds two text buttons, "Copy" and "Insert into document" (the latter `mod-cta`).
  - `updateMessageContent()` ends the streaming look and adds the buttons.
  - The view keeps `messageElements` and `replyViews` maps.
- **`styles.css`, "Message Bubbles":**
  - `max-width: 85%`, padding, radius, an entry animation;
  - the user's message: `align-self: flex-end`, `--interactive-accent` fill;
  - a reply: `--background-secondary` with a border;
  - the footer and the actions: `opacity: 0` until `:hover`, so both message times are hover-only today, against the chat-session spec.
- **`styles.css`, "Chat transcript":**
  - tool, sub-agent, fold and reasoning blocks draw their own line segment (`::before`) and an absolutely placed `.copilot-transcript-dot` on `--background-secondary`, the bubble colour;
  - text and notices have no dot;
  - `.copilot-message.assistant:has(…)` widens a reply with blocks to 100 %.
- **Renderers** (`src/ui/chat/renderers/`):
  - `TextView` puts a `MarkdownStream` into `.copilot-message-content`;
  - `NoticeView` writes a span with `is-error|is-cancelled|is-info`;
  - status icons come from `STATUS_ICONS` in `blocks.ts`.
- **Tests:** `tests/chat-turns.test.cjs` calls `chat.addMessageActions()` and `chat.renderMessage()` on the fake DOM and finds the buttons by `copilot-message-action-btn`. `tests/helpers/fake-dom.cjs` records `setIcon` and attributes. CSS itself is not tested.

### Constraints

- ADR 0011: Obsidian UI belongs in `src/ui/`. A file this change touches moves there.
- Theme variables only (Obsidian's CSS variables). No colour literals.
- **Platform differences: none.** The layout is CSS and DOM; hover, focus and tooltips behave the same on Windows, macOS and Linux. Font sizes come from the theme, so the line height of the first line, which places the text marker, follows it on every OS.

## Goals / Non-Goals

**Goals:**

- One layout for every reply, whether it has blocks or not.
- One marker element per row, so a test on the fake DOM can check that every item kind has a marker.
- Message rendering (body, footer, actions) in `src/ui/chat/`, out of `chatView.ts`.
- The existing renderer and chat-view tests stay green. Class names may change; behaviour does not.

**Non-Goals:**

- Changing what a block shows, how it expands, or how Markdown renders.
- The toolbar, the input row, the model picker, the Send/Stop button.
- A step count in verbose (known gap added; see proposal).
- Virtual scrolling, sticky turn headers, a jump-to-turn control.

## Decisions

### 1. The layout rules

The column:

- `.copilot-chat-messages` stays the scroll container and holds the messages directly, as now.
- **One line segment per reply** (Christoph, 2026-12-01: break the line at each user message, as in the Claude Code app). It is 1 px of `--background-modifier-border`, at the centre of a fixed gutter, from the middle of the first row's marker to the middle of the last row's marker. So the line never runs past the first or last dot, and a reply with one row shows its dot without a line.
- **How it is drawn** (changed during apply): every row but the last draws the piece from its marker to the next row's marker (`.copilot-transcript-entry:not(:last-child)::before`). Every marker sits at the same height in its row (`--copilot-first-line`, the height of a line of note text, halved), so the pieces join exactly. A single `.copilot-message.assistant::before` cannot end at the last marker in CSS: the last row's height is not known.
- The user's message breaks the line: it lies between two replies, and no line is drawn across it.
- **Alternative:** one line for the whole conversation, with the user's message beside it (the first draft). It was rejected by Christoph: the turns are harder to tell apart.
- Gutter: `--copilot-gutter: var(--size-4-5)` (20 px), set on `.copilot-chat-messages`. Every row has `padding-left: var(--copilot-gutter)`.

Messages:

- `.copilot-message` has no `max-width`, padding, border or fill, and `align-self: stretch`. The `:has(…)` widening rule goes.
- **The user's message** (`.copilot-message.user`):
  - the full width of the column, gutter included (no line runs there);
  - `--background-secondary`, `--radius-m`, padding `--size-4-2 --size-4-3`, `--text-normal`;
  - `white-space: pre-wrap`, so the line breaks the user typed with Shift+Enter show;
  - its footer holds only the time, always visible, right-aligned inside the block (Christoph, 2026-12-01: as in the Claude Code app; a time hidden until hover left an empty line in the block);
  - no marker.
- **A reply** (`.copilot-message.assistant`) is a column of rows. Rows are separated by `--size-4-2`. A turn starts after `--size-4-4` of space above the user's message.

Markers:

- Every row of a reply has one `.copilot-transcript-dot` element, absolutely placed on the line (`left: 0`, width = gutter).
- The marker's background is `--background-primary`, so the line is hidden behind the icon.
- Its top aligns it with the middle of the row's first line.
- What each kind shows:

| Row | Marker | Colour |
|---|---|---|
| text | a 6 px filled circle (`is-text`, no icon) | `--text-faint` |
| tool, sub-agent, fold | `STATUS_ICONS[status]`, as now | as now (green, error, orange, faint) |
| reasoning | `brain`, as now | `--text-muted` |
| notice: error, inactive, stopped-unexpectedly | `x` (`is-failed`) | `--text-error` |
| notice: cancelled, interrupted | `square` (`is-stopped`) | `--text-faint` |
| notice: info (compaction) | the text circle (`is-text`) | `--text-faint` |
| render error line (`keyed-list.ts`) | `x` (`is-failed`) | `--text-error` |

- Nested items (a sub-agent's work) keep their own line: their entries get the same `::before` rule and gutter.
- The per-block `::before` segments go.

Text:

- `.copilot-message-content` also gets Obsidian's `markdown-rendered` class, so headings, lists, tables, code and callouts look as they do in a note.
- `font-size: var(--font-text-size)`, `line-height: var(--line-height-normal)`, first and last child margins 0.
- `.copilot-message-starting` ("Copilot is starting…") is a muted text row with the neutral marker.

Footer:

- `.copilot-message-footer` is one line: `display: flex`, `justify-content: flex-end`, `flex-wrap: wrap`, gap `--size-2-3`.
- `--font-ui-smaller`, `--text-faint`.
- Order: the actions, then `.copilot-message-time`, then `.copilot-message-meta` (verbose, when not empty).
- On a reply the time is always visible.
- On a user message the footer holds only the time, always visible. A reply's footer has `padding-right: var(--size-4-3)`, the user block's padding, so the two times end at the same right edge.
- In a narrow sidebar the meta wraps to a second line rather than cutting.

Copy and Insert (Decision 3):

- `.copilot-message-actions` sits at `opacity: 0`.
- It shows on `.copilot-message:hover` and `.copilot-message:focus-within`.
- It stays in the tab order while hidden (opacity, not `display: none`), so Tab reaches it and `:focus-within` shows it.

The input area, status line and todo list:

- **Selection chip:** no border, `--background-secondary`, `--radius-m`, `--text-muted`. Its close button is a `clickable-icon` with `setIcon('x')` and `aria-label` "Remove selection", replacing the `×` character. The label text is unchanged.
- **Context note in the toolbar:** muted as now; one line with an ellipsis instead of wrapping.
- **Status line:** no `border-top`, separated by spacing; padding aligned with the gutter, so its spinner sits under the line.
- **Todo list:** rows start at the gutter, with no other change.

Motion:

- The entry animation `copilot-message-in` stays (opacity and 8 px), with `animation: none` under `@media (prefers-reduced-motion: reduce)`.
- Spinners keep turning there: they show state, not decoration.
- The opacity transitions of the footer and actions use `--anim-duration-fast` and are also off under reduced motion.

### 2. The class-name plan

| Today | After | Why |
|---|---|---|
| `.copilot-chat-messages` | same; sets `--copilot-gutter` | scroll container |
| `.copilot-message.user` / `.assistant` | same | role; themes may target it |
| `.copilot-message-content` (user message) | `.copilot-message-prompt` | the user's text is plain, not Markdown; `-content` stays for Markdown |
| `.copilot-message-content` (in `TextView`) | same, plus `markdown-rendered` | note styles |
| `.copilot-message-transcript` | same | |
| `.copilot-message-timestamp` | `.copilot-message-footer` holding `.copilot-message-time` | it holds more than the time |
| `.copilot-message-meta` | same, inside the footer | |
| `.copilot-message-actions` | same, inside the footer | |
| `.copilot-message-action-btn` (+ `mod-cta` on Insert) | `.copilot-message-action-btn.clickable-icon`, no `mod-cta` | Obsidian's icon-button look; tests find the buttons by this class |
| `.copilot-transcript-dot` on four kinds | on every row; new modifier `is-text` | one marker per row |
| `.copilot-transcript-{tool,subagent,fold,reasoning}::before` | `.copilot-transcript-entry:not(:last-child)::before` | every row draws the piece to the next marker, in every list |
| `.copilot-message.assistant:has(…)` | removed | every reply is full width |
| `.copilot-chat-selection-dismiss` (span, `×`) | same class on a `clickable-icon` element with an icon | quiet icon button |

Classes not listed keep their names.

### 3. Copy and Insert as icon buttons

- Two `<button>`s with class `clickable-icon copilot-message-action-btn`:
  - `setIcon(btn, 'copy')`, `aria-label` "Copy";
  - `setIcon(btn, 'file-input')`, `aria-label` "Insert into note".
- No text.
- Obsidian shows an element's `aria-label` as its tooltip, so no `title` is set.
- "Insert into note" replaces "Insert into document", matching the spec's word for the target. The Notice texts of `insertIntoDocument` are unchanged (out of scope).
- `clickable-icon` gives the theme's muted colour, no background, and a hover background. That is the quiet look the brief asks for, and it follows community themes.
- `mod-cta` is dropped. ADR 0014's one-call-to-action rule covers the settings tab. ADR 0020 says message actions are never a call to action.
- When they show is unchanged: a finished reply with `content` (chat-transcript Decision 6).

**Alternative:** a single "…" menu with Copy and Insert. It is one click more for the two actions people use most, and harder to reach by keyboard. Rejected.

### 4. Where the code goes

New module `src/ui/chat/message-view.ts`:

```ts
interface MessageActions { copy(text: string): void; insert(text: string): void }

class MessageView {
  readonly el: HTMLElement;
  constructor(message: ChatMessage, ctx: RenderContext, actions: MessageActions);
  setStarting(text: string): void;  // the reply's "Copilot is starting…" row
  finish(message: ChatMessage): void; // ends the streaming look, sets the meta, adds Copy and Insert
  render(items): void;              // passes the reply's items to its TranscriptView
  destroy(): void;
}
```

- It owns the reply's `TranscriptView`, the footer, the actions and the user's message.
- It takes the time and meta formatting from `format.ts`. `replyMeta()` moves there as `formatReplyMeta(turn)`.
- `chatView.ts` keeps one `Map<string, MessageView>` in place of `messageElements` and `replyViews`.
- `chatView.ts` passes `actions`:
  - `copy`: `navigator.clipboard.writeText` and the "Copied to clipboard" notice;
  - `insert`: the existing `insertIntoDocument`, which stays in the view because it uses the workspace (F21).
- `ChatMessage` comes from `src/core/chat/types.ts`, so no core change.
- `renderMessages()` and the send flow call `new MessageView(...)`; `updateMessageContent()` calls `setStarting()` or `finish()`.

Renderers:

- `TextView` adds a dot (`is-text`) and `markdown-rendered`.
- `NoticeView` adds a dot by kind (table in Decision 1).
- `keyed-list.ts`'s error line gets a dot.

**Alternative:** leave `renderMessage` in `chatView.ts` and change only its classes. Less movement, but AGENTS.md asks to move touched code into the target structure. The renderer tests also need a module they can load without the whole view.

### 5. Tests

- **Baseline first.** Before the move, run the existing chat-view tests for Copy, Insert, "only the reply's own text", "a reply with only a note shows no Copy or Insert" and the message time, against the current code, and confirm they are green.
- **New `tests/message-view.test.cjs`** (fake DOM):
  - a finished reply has a footer with the time and two `copilot-message-action-btn` buttons with icons `copy` and `file-input`, `aria-label` "Copy" and "Insert into note", no text and no `mod-cta`;
  - a streaming reply has none, and `finish()` adds them;
  - a reply with only a notice gets none;
  - a user message has `.copilot-message-prompt`, a footer with only the time, and no dot;
  - the meta is empty in compact and holds duration and tokens when known.
- **`tests/transcript-view.test.cjs`:** each kind (text, tool, sub-agent, fold, reasoning, notice of each sort) renders exactly one `copilot-transcript-dot` in its row, with the modifier from the table. The error line has one too.
- **`tests/chat-turns.test.cjs`:** the Copy and Insert tests reach the buttons through the `MessageView` the chat view created. They assert the same clipboard text and insert position as now.
- **`tests/chat-styles.test.cjs`** (new, reads `styles.css`) checks the parts of the layout that would silently regress:
  - the chat sections hold no colour literal (`#…`, `rgb(`, `hsl(`);
  - there is no `max-width: 85%`, and no `align-self: flex-end` under `.copilot-message`;
  - a `prefers-reduced-motion` block turns off `copilot-message-in`;
  - `.copilot-message-actions` is revealed by both `:hover` and `:focus-within`.

  The look itself is checked by hand (tasks group 4).

### 6. Heading sizes in replies

Decided during apply from screenshots (Christoph, 2026-12-01).
- Before the heading rule, a reply with an h1, h2 and h3 is screenshotted in the sidebar (light theme).
- If the theme's note headings are too large next to the chat's other text, one rule scales them under `.copilot-message-content.markdown-rendered` (for example, h1 to h3 at most 1.2em). Otherwise the theme's sizes stay.
- The same reply is screenshotted again. Both screenshots go to the human with the decision (tasks 3.4 and 4.9).

### 7. Libraries

None. The change is CSS, Obsidian's `setIcon` and Lucide icon names Obsidian ships (`copy`, `file-input`, `x`, `square`).

### 8. Log points

No log points. The change adds, changes or removes none. The existing render-error log in `keyed-list.ts` and the Markdown fallback warn are unchanged.

## Risks / Trade-offs

- **The note text size in a narrow sidebar is larger than today's UI size.** Long replies take more scrolling.
  → It is the reference look. The manual check includes a narrow sidebar. Tool rows stay at `--font-ui-small`.
- **`markdown-rendered` brings the theme's note styles, including margins and heading sizes,** that may look large in a chat.
  → First and last child margins are reset. Heading sizes are decided from the screenshots during apply (Decision 6).
- **Hidden actions are harder to discover.**
  → The tooltip and the hover reveal are the reference behaviour. Keyboard users reach them with Tab, and `:focus-within` shows them.
- **A community theme that styled `.copilot-message-timestamp` or the bubbles** loses that.
  → Accepted: these are plugin-internal classes, and the plan above names every change.
- **The marker's first-line alignment depends on the theme's line height.**
  → It is computed from `--line-height-normal` and the row's font size. The light, dark and narrow manual checks cover the default theme. A community theme is checked once by a human.

## Migration Plan

- No data change, no settings version.
- The change ships in the next 1.5 pre-release.
- Rollback is a revert of the change. Saved conversations are untouched.
