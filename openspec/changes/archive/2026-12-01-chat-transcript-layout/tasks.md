# Tasks

## 1. Baseline tests and the move of message rendering to `src/ui/chat/`

- [x] 1.1 Run the existing chat-view tests that cover the requirements this change touches against the current code, and record them here as green:
  - in `tests/chat-turns.test.cjs`: "Copy puts the reply's Markdown source on the clipboard; Insert puts it at the cursor", "Insert without an open note", "a reply with only a note shows no Copy or Insert; a reply with text does", and the message-time assertion;
  - in `tests/transcript-view.test.cjs`: all tests.

  Verify: `node --test tests/chat-turns.test.cjs tests/transcript-view.test.cjs` passes.

  Done 2026-12-01 against the code before the move: 74 tests, 74 pass, 0 fail.
- [x] 1.2 Move `renderMessage`, `addMessageActions`, the footer and the finish branch of `updateMessageContent` from `src/chatView.ts` into `src/ui/chat/message-view.ts` (`MessageView`, design.md Decision 4), with no change to classes or look yet. Move `replyMeta` to `src/ui/chat/format.ts` as `formatReplyMeta`. The chat view keeps one `Map<string, MessageView>` and passes `copy` and `insert` callbacks.

  Verify: the tests of 1.1 pass, retargeted only where they called `chat.addMessageActions` or `chat.renderMessage` (same assertions); `npm run lint` passes (ADR 0011 rules).

  Done 2026-12-01. `chatView.renderMessage(message)` now returns a `MessageView` (it stays as the seam tests stub); `showMessage()` adds it to the list and the `messageViews` map. `replyItems` moved to `message-view.ts` with it. Retargeted: the Copy/Insert test builds the reply with the real `chat.renderMessage(message).el` instead of `chat.addMessageActions`; the note-only test reads `.el`; the verbose test uses `messageViews`. The `renderMessage` stubs in `chat-turns`, `settings-plugin` and `settings-baseline` return a `MessageView`-shaped object (`el` holds what `appendChild` received before), and the fixtures set `messageViews` in place of `messageElements`/`replyViews`; assertions unchanged.
- [x] 1.3 Update `docs/architecture.md`: `src/ui/chat/` lists `message-view.ts`, and the `src/chatView.ts` entry no longer renders messages.

  Verify: the file names `message-view.ts` and no longer says the chat view renders messages.
- [x] 1.4 `npm test`, `npm run typecheck`, `npm run lint` and `npm run build:release` pass.

  Done 2026-12-01: `npm test` 724/724, typecheck, lint and build:release clean.

## 2. Markers on every row; Copy and Insert as icon buttons (tests first)

- [x] 2.1 Write the failing tests first.
  - `tests/transcript-view.test.cjs`: every kind renders exactly one `copilot-transcript-dot` in its row with the modifier from design.md Decision 1. That covers text (`is-text`), tool, sub-agent, fold, reasoning, the notices (error and inactive: `is-failed`; cancelled and interrupted: `is-stopped`; compaction: `is-text`) and the render-error line (`is-failed`).
  - New `tests/message-view.test.cjs`:
    - icon buttons `copy` and `file-input` with `aria-label` "Copy" and "Insert into note", no text, no `mod-cta`;
    - none while streaming, and `finish()` adds them;
    - none for a reply with only a notice;
    - a user message has `.copilot-message-prompt`, a footer with only `.copilot-message-time`, and no dot;
    - a reply's footer holds `.copilot-message-time` and the meta.

  Verify: the new tests fail for the expected reason (missing dot, text buttons) and the old ones still pass.

  Done 2026-12-01: 9 new tests failed (no dot, no `markdown-rendered`, text buttons, no `.copilot-message-footer`/`-prompt`), the 24 old ones in both files passed. "A reply with only a notice has no Copy or Insert" passed already, as before.
- [x] 2.2 Implement:
  - `TextView` adds the `is-text` dot and `markdown-rendered` on `.copilot-message-content`;
  - `NoticeView` adds a dot by kind (using `STATUS_ICONS`);
  - the error line in `keyed-list.ts` gets a dot;
  - `MessageView` renders the footer (`.copilot-message-footer` holding the actions, `.copilot-message-time` and `.copilot-message-meta`), the icon buttons and `.copilot-message-prompt`;
  - in `chatView.ts`, the selection chip's close button becomes a `clickable-icon` with `setIcon('x')` and `aria-label` "Remove selection".

  Verify: the tests of 2.1 pass. The Copy and Insert behaviour tests (clipboard text, insert position, only the reply's own text) pass unchanged.

  Done 2026-12-01. `NoticeView` takes the `RenderContext` for `setIcon`; `not-saved` notices get the neutral `is-text` marker like compaction. `KeyedList` takes an optional `setIcon` for the error line's `x` and leaves the marker without an icon when `setIcon` itself throws. `MessageView` keeps its starting row and actions as fields (no `querySelector`). Retargeted, same assertions: the first test of `transcript-view.test.cjs` reads the tool row's dot (the first dot is now the text marker), and the note-only test in `chat-turns.test.cjs` finds `copilot-message-time` instead of `copilot-message-timestamp`.
- [x] 2.3 Add a row to `docs/known-gaps.md`: verbose shows no model step count, although chat-transcript's design.md (Decision 5) lists it, because `ReplyTurn` has no step count. Owner: chat-session; status open; found while proposing chat-transcript-layout.

  Verify: the row is there.
- [x] 2.4 `npm test` and `npm run build:release` pass.

  Done 2026-12-01: `npm test` 734/734, typecheck, lint and build:release clean.

## 3. The layout in `styles.css`

- [x] 3.1 Write `tests/chat-styles.test.cjs` (reads `styles.css`, design.md Decision 5) first. It checks that:
  - the Chat View and chat-transcript sections hold no `#hex`, `rgb(` or `hsl(` literal;
  - no `max-width: 85%` and no `align-self: flex-end` sits under `.copilot-message`;
  - the `.copilot-message.assistant:has(` rule is gone;
  - a `@media (prefers-reduced-motion: reduce)` block sets `animation: none` for the message entry;
  - `.copilot-message-actions` is revealed under both `:hover` and `:focus-within`.

  Verify: the test fails on today's CSS for the bubble rules.

  Done 2026-12-01: on the old CSS 4 of 5 failed (bubble rules, the `:has` rule, no reduced-motion block, no `:focus-within` reveal); the colour-literal test passed already.
- [x] 3.2 Rewrite "Message Bubbles" as the one-column layout (design.md Decision 1):
  - `--copilot-gutter` on the messages;
  - the line segment per reply, from the first marker to the last, broken at each user message;
  - `.copilot-message` without a bubble;
  - the user's message as a full-width block, pre-wrap, with its time always shown inside the block, right-aligned with the reply's time;
  - the reply's footer right-aligned with the time always visible;
  - the actions hidden until hover or focus-within;
  - reduced motion.

  Verify: `tests/chat-styles.test.cjs` passes.

  Done 2026-12-01. Changed during apply (design.md Decision 1, "How it is drawn"): the line is not one `.copilot-message.assistant::before`, whose end CSS cannot place at the last marker. Every row but the last draws the piece from its marker to the next one (`.copilot-transcript-entry:not(:last-child)::before`); all markers sit at half of `--copilot-first-line` (`--font-text-size` × `--line-height-normal`), so the pieces join. `--copilot-gutter`, `--copilot-row-gap` and `--copilot-first-line` are set on `.copilot-chat-messages`. The user's time is hidden until hover (changed by 3.6: always shown); the reply's time is always shown.
- [x] 3.3 Rewrite the chat-transcript section:
  - remove the per-block `::before` segments and the `:has` rule;
  - place `.copilot-transcript-dot` on every row, on `--background-primary`, aligned with the first line;
  - add `is-text` as a 6 px circle in `--text-faint`;
  - nested lists draw their own line.

  Verify: `tests/chat-styles.test.cjs` and `npm test` pass.

  Done 2026-12-01. The markers sit on `--background-primary` above the line (`z-index: 1`). Tool, sub-agent, fold and reasoning rows get `min-height: var(--copilot-first-line)`, notices and the error line that line height, so their first line has the text row's height. "Copilot is starting…" draws the neutral circle as its `::before`.
- [x] 3.4 Restyle to match, without changing what they show:
  - `.copilot-message-content` at `--font-text-size` and `--line-height-normal`, first and last margins 0;
  - the selection chip without a border, on `--background-secondary` and `--radius-m`;
  - the toolbar context note on one line with an ellipsis;
  - the status line without `border-top`, aligned with the gutter;
  - the todo list starting at the gutter.

  - heading sizes (design.md Decision 6): before adding a heading rule, send "Reply with an h1, an h2, an h3 and a paragraph under each", take `obsidian dev:screenshot path=headings-before.png`. Add the rule only if the headings look too large next to the chat text. Then take `headings-after.png` and record the decision here.

  Verify: `tests/chat-styles.test.cjs` passes, `grep -n 'mod-cta' src/ui/chat` finds nothing, and both heading screenshots exist.

  Done 2026-12-01 in the dev vault (`data-engineering-wiki-main`, dark theme, Claude Sonnet 5.5), through `obsidian eval` (fill `.copilot-chat-input`, click `.copilot-chat-send`) and `obsidian dev:screenshot`. `dev:errors`: none. Screenshots in `screenshots/headings-before.png` and `screenshots/headings-after.png`. Decision: the rule is added. Before it, the note headings were 25.9 / 23.4 / 21.1 px next to 16 px text, the h1 dominated the sidebar and its marker sat above the heading's middle. After it (h1 1.2em, h2 1.1em, h3–h6 1em under `.copilot-message-content.markdown-rendered`): 19.2 / 17.6 / 16 px, and the marker lines up with the h1. `grep -n 'mod-cta' src/ui/chat` finds nothing.
- [x] 3.5 `npm test` and `npm run build:release` pass.

  Done 2026-12-01: `npm test` 739/739, typecheck, lint and build:release clean.

- [x] 3.6 The user's time always shown (Christoph, 2026-12-01, after the screenshots of group 4; design.md Decision 1):
  - `tests/chat-styles.test.cjs` first: no rule sets `opacity: 0` on `.copilot-message-time`, and the reply's `.copilot-message-footer` has `padding-right: var(--size-4-3)`, the user block's right padding;
  - in `styles.css`, remove the user time's `opacity: 0`, its hover rule and its reduced-motion transition, and give the reply's footer that right padding.

  Verify: `tests/chat-styles.test.cjs` and `npm test` pass; in the dev vault the user's time has opacity 1 without hover, and its right edge and the reply's time's right edge differ by at most 1 px.

  Done 2026-12-01: the two new tests failed first, then passed; `npm test` 743/743, lint and build:release clean. Dev vault (light theme, after build and reload): the user's time has opacity 1 without hover and sits below the prompt inside the block; both times end at x = 1533 px. Screenshot `screenshots/user-time.png`.

## 4. Manual checks in the dev vault

Through the Obsidian CLI (AGENTS.md, Manual checks in Obsidian).

Before any check, confirm the open vault is the dev vault: `obsidian eval code="app.vault.getName()"`. If it is not, stop and ask.

The loop: `npm run build` → `obsidian plugin:reload id=copilot-agents` → act → `obsidian dev:errors` and `obsidian dev:console level=error` show nothing new → `obsidian dev:screenshot path=<file>`.

Record each result here with the date, the model and the screenshot file. The class names below are design.md Decision 2.

Run 2026-12-01 in the dev vault `data-engineering-wiki-main` (confirmed with `app.vault.getName()`), Claude Sonnet 5.5, dark theme (theme setting "system", macOS in dark mode), after `npm run build` and `obsidian plugin:reload id=copilot-agents`, in a new conversation. Prompts were sent through `obsidian eval` (fill `.copilot-chat-input`, click `.copilot-chat-send`). Screenshots are in `screenshots/`. Obsidian must be in front for `dev:screenshot` (`open -a Obsidian`): a hidden window returns the last painted frame. `dev:errors` showed nothing new; the only entry was the Insert crash from 10:17:02, fixed in `b325504`.

- [x] 4.1 **Text-only reply.** Send "Answer in two short paragraphs: what is a vault?".
  - Expected: no `.copilot-message` has a computed `max-width` below 100 % or `align-self: flex-end`. The user's message is a block with a background and no dot. The reply's text row has one `.copilot-transcript-dot.is-text`. The reply's `.copilot-message-time` is visible (computed `opacity` 1) without hover.
  - Screenshot `text-only.png`.

  Done: both messages have `max-width: none` and `align-self: stretch`, and are as wide as the column (418 of 450 px, minus the 16 px padding on each side). The user's message has background `--background-secondary` (#282828) and no dot. The reply's one text row has one `.copilot-transcript-dot.is-text`. The reply's time has opacity 1 without hover (the user's had 0 then; changed by 3.6: always shown).
- [x] 4.2 **Denied tool call and sub-agent.** Send "Read the file notes.md, then use a sub-agent to summarise what you found."
  - Expected: the tool row's dot has `is-denied`; the sub-agent row has a dot and its nested items sit on their own line; every top-level row of the reply has exactly one dot (count of `.copilot-transcript-dot` children per row through `eval`). The reply's line segment ends at the reply: no line is drawn across the user's message (the computed `::before` of `.copilot-message.user` is `none`, and the last row's `::before` of the reply is `none`).
  - Screenshot `tool-subagent.png`.

  Partly done, open for the human. Live: the tool row (`glob`) has one dot `is-denied` and draws its line piece; the last row (text) has `::before` `none`; `.copilot-message.user::before` is `none`. A live sub-agent cannot be produced today: every tool request is denied (ADR 0009) and the model, told tools are unavailable, refuses the `task` tool (two prompts tried). The sub-agent row was checked instead on a synthetic reply rendered through the view's own `renderMessage()` (DOM only, not saved, removed after): text, denied tool, succeeded sub-agent (expanded) with glob, failed view and text, then text. Every top-level row has exactly one dot; the nested rows' dots sit 20 px (one gutter) right of the top-level ones, on their own line; the last row of each list draws no line piece. `tool-subagent.png` shows the synthetic reply. Accepted by the human (Christoph, 2026-12-01) on the synthetic sub-agent check; a live check follows once tools are allowed.
- [x] 4.3 **Cancelled reply.** Send a long request and run Stop after the first paragraph streams.
  - Expected: the cancel notice row has a dot with `is-stopped`; no Copy or Insert on a reply without text.
  - Screenshot `cancelled.png`.

  Done: Stop after the third paragraph: a text row (`is-text`) and the "Cancelled" notice row with one dot `is-stopped`; Copy and Insert present, since the reply has text. Stop before any text: only the notice row (`is-stopped`), no Copy or Insert. `cancelled.png` shows both.
- [x] 4.4 **Copy and Insert.**
  - With the pointer away: the actions have computed `opacity` 0.
  - Dispatch `mouseover` on the reply, or focus its Copy button with `el.focus()`: `opacity` 1.
  - The buttons have no text, `aria-label` "Copy" and "Insert into note", and no `mod-cta`.
  - Click Copy: `navigator.clipboard.readText()` returns the reply text.
  - Screenshot `actions-focus.png`.

  Done: with the pointer away the actions have opacity 0. After `focus()` on Copy, `:focus-within` matches and opacity is 1 once the 0.14 s transition ends (0 when read right after `focus()`). `mouseover` was not used: a synthetic event does not set `:hover`. The buttons have no text, `aria-label` "Copy" and "Insert into note", icons `lucide-copy` and `lucide-file-input`, no `mod-cta`, `tabIndex` 0. Copy: `navigator.clipboard.readText()` equals the reply's `content`.
- [x] 4.5 **Compact and verbose.** Run the command "Toggle verbose transcript".
  - Expected: the reply footer shows the time, duration and tokens on one right-aligned line. In compact, only the time.
  - Screenshots `compact.png`, `verbose.png`.

  Done: compact shows the time only (next to the hidden actions); verbose shows "10:22:47" and "4.8 s · in 23k · out 211" on one line, `justify-content: flex-end`, flush right. Verbose was switched back to compact afterwards.
- [x] 4.6 **Light and dark theme.** `obsidian eval code="app.setTheme('moonstone')"` and `'obsidian'`; switch back to the original theme afterwards.
  - Expected: no colour is hard-coded (compare the user block background with `getComputedStyle(document.body).getPropertyValue('--background-secondary')`).
  - Screenshots `light.png`, `dark.png`.

  Done. Dark (theme setting "system", macOS dark): the user block is `--background-secondary` (#282828), the markers `--background-primary` (#1C1C1C), the line `--background-modifier-border` (#333333); `dark.png`. Light (switched by the human to "moonstone", since `app.setTheme()` from `eval` changes a stored setting, which AGENTS.md rules out): user block #f6f6f6 = `--background-secondary`, markers #ffffff = `--background-primary`, line #e4e4e4 = `--background-modifier-border`, text marker #ababab = `--text-faint`; `light.png`.
- [x] 4.7 **Narrow sidebar.** Resize the right sidebar to about 280 px: `app.workspace.rightSplit.setSize(280)`, then restore the old size.
  - Expected: no horizontal scrollbar on `.copilot-chat-messages` (`scrollWidth <= clientWidth`); the verbose meta wraps instead of overflowing; the dots stay on the line.
  - Screenshot `narrow.png`.

  Done, with the width set on the view instead of the split: `.copilot-chat-view` got an inline `width: 280px` (removed afterwards), because `rightSplit.setSize()` saves into the workspace layout. Verbose on: `.copilot-chat-messages` `scrollWidth` 256 = `clientWidth` 256, no element past the view's right edge, every row's dot at its row's left edge, and the footer wraps the meta to a second right-aligned line (43.6 px high).
- [x] 4.8 **Reduced motion.** Emulate `prefers-reduced-motion` through the dev tools protocol if the CLI offers it; otherwise mark not verified. New messages appear without the slide-in.

  Done: `obsidian dev:cdp method=Emulation.setEmulatedMedia` with `prefers-reduced-motion: reduce` (`matchMedia` true). A message sent then: the new user and reply elements had `animation-name: none` and no running animations. After clearing the emulation (`features: []`): `copilot-message-in` again.
- [x] 4.9 (human) Compare the screenshots of 4.1–4.7 with the Claude Code app's transcript and accept the look, or name what differs. Review `headings-before.png` and `headings-after.png` with the heading decision of 3.4.

  Accepted by the human (Christoph, 2026-12-01): the look of the screenshots, with the user's time always shown inside the block (task 3.6, `user-time.png`), and the heading rule of 3.4 kept (h1 1.2em, h2 1.1em, h3–h6 1em).

## Workflow follow-up

- Run `openspec-verify-change`, fix critical issues and warnings, and run it again after every fix.
- ADR 0020 stays Proposed during apply. The human accepts it after the manual checks (group 4), before archiving.
- Sync the delta specs and archive the change.
