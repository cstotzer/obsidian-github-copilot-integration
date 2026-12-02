# Tasks

## 1. Render the user's message as Markdown

- [x] 1.1 Tests first (`tests/user-markdown.test.cjs`, fake DOM and a recording `Log`): `renderUserMessage` calls `ctx.renderMarkdown` with the text as typed and the element; after it resolves, links to missing notes get `is-unresolved` (fake resolver) and nothing is logged; when `renderMarkdown` rejects, the element holds the plain text with its wikilinks as `a.internal-link`, has `copilot-md-plain`, the promise resolves, and the log has one `chat-session` warn "User message could not be rendered as Markdown, showing plain text" with `{ message: id }` and the error, and no message text anywhere in the entry; without `ctx.notes` it still renders and marks nothing. Tests fail before 1.2.
- [x] 1.2 Add `src/ui/chat/user-markdown.ts` with `renderUserMessage(el, text, ctx, messageId)` (design.md Decision 2); the tests of 1.1 pass.
- [x] 1.3 Update `tests/message-view.test.cjs` first: a user message's prompt has `copilot-message-prompt`, `copilot-message-content` and `markdown-rendered`, `renderMarkdown` is called once with the typed text; the old plain-text tests (`*this*` literal, embed as link, Markdown link syntax as text, finder throws) become fallback tests (render rejects) or move to the new requirement. Then change `MessageView` to use the helper. `npm test` passes.
- [x] 1.4 `UserView` (`renderers/simple.ts`) uses the helper, with a test in the transcript renderer tests that it calls `renderMarkdown` with the item's text. Update the `notes` comment in `src/ui/chat/context.ts`. Check `tests/chat-turns.test.cjs` (the `appendPlainWithLinks` case) still passes or now goes through the helper.
- [x] 1.5 `styles.css` (design.md Decision 3): drop `white-space: pre-wrap` from `.copilot-message-prompt`, no outer margin on the rendered prompt's first and last child; keep the unresolved rule for the fallback. `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` pass.

- [x] 1.6 Found in 3.2: a view at the end stays there while a user message's embeds load (design.md Decision 7): `nextPinned()` and a `ResizeObserver` in `src/chatView.ts`; test in `tests/chat-turns.test.cjs` ("nextPinned keeps the end pinned…"); re-checked in Obsidian (gap 0.5 px after a 45-line message with two embeds). `npm test`, lint, typecheck and `npm run build:release` pass.

## 2. Copy on the user's message

- [x] 2.1 Test first in `tests/message-view.test.cjs`: a user message's footer has one `copilot-message-action-btn` labelled "Copy", before the time, and no "Insert into note"; clicking it calls `actions.copy` with the typed text (`"Use **bold** here"`). Then add it to `MessageView` (design.md Decision 4). `npm test` and `npm run build:release` pass.
- [x] 2.2 Tests that the typed text stays the source: prompt recall after sending `"Use **bold** here"` returns the raw text, the saved message content is raw, and a queued `"Then **this**"` block shows the raw text (existing `prompt-history`, chat-turns and `queued-messages` tests extended where they do not already cover it). `npm test` passes.

## 3. Docs and checks

- [x] 3.1 `docs/architecture.md`: `src/ui/chat/` lists `user-markdown.ts`; the `message-view.ts` and `note-links.ts` notes say the user's message is rendered as Markdown with the plain path as fallback, and the user footer has Copy. Verify by reading the bullet.
- [x] 3.2 UI check with the dev Obsidian and the `obsidian-ui` MCP (AGENTS.md loop: `npm run dev:obsidian -- status`/`start`, `npm run build`, `npm run dev:obsidian -- reload`). In a new conversation send, one at a time, messages with: `**bold**` and a list; a fenced SQL code block; a `> [!note] Context` callout; `[[<existing note>]]`, `[[Missing note]]` and `` `[[x]]` ``; `![[<existing note>]]`; a Markdown link `[x](<existing note>.md)`; a message over 40 lines. Expected: each renders as in a reply, the missing note looks unresolved, the backticked link is code, the embed shows the note, clicking the links opens the notes, the long message scrolls the view to the bottom with the reply below it. Copy on a message gives the typed text (read with `navigator.clipboard.readText()` through `browser_evaluate`), Up in the empty input recalls the typed text, a message sent during a turn shows plain in the queue. Close and reopen the chat: the messages render the same. Screenshots `.ui-checks/user-message-markdown-<step>.png`; `browser_console_messages` shows no new errors. Record the results here.
  - Run 2026-12-02 (dev instance, Obsidian 1.15.1, `obsidian-ui` MCP; the normal Obsidian was quit, its config still flagged the vault open, so `start --force`). Message 1 (bold, list, SQL block, `> [!note] Context` callout, `[[Index]]`, `[[Missing note]]`, `` `[[x]]` ``, `[the BI note](Business%20Intelligence.md)`, `![[apache-airflow-logo.png|120]]`, `![[Note]]`): prompt classes `copilot-message-prompt copilot-message-content markdown-rendered`; `strong` "this", two `li`, `pre code.language-sql`, callout `note` titled "Context", links Index (resolved), Missing note (`is-unresolved`), Business Intelligence.md; inline code `[[x]]`; image and note embeds `is-loaded`. Screenshot `user-message-markdown-1-rendered.png`. Long message (45 numbered lines, image and note embed): first run ended 308 px short of the bottom (fixed by 1.6), after the fix 0.5 px; screenshot `-2-long-at-bottom.png`. Copy on it: the clipboard holds the typed text; Up in the empty input recalls the same text; no Insert on user messages. During a turn "Then **this**" showed as typed in the queue (`-3-queued-plain.png`), and rendered "this" in bold once sent. Clicking the Markdown link in a user message opened "Business Intelligence.md". After a window reload the conversation reopened rendered, at the bottom. Dark theme screenshot `-4-dark.png`. Console: no errors; one unrelated `runtime-connection` warn after reload ("Not ending pid … <defunct>"). Pass.
- [ ] 3.3 Look and feel of a formatted user message on its background, light and dark theme (human, from the screenshots of 3.2).

## Known gaps

- None fixed or found yet (fill in during apply).

## Workflow follow-up

- Run openspec verify; fix every critical issue and warning or ask Christoph to accept it (record it here).
- Archive, push `feat/user-message-markdown`, open the PR into `release/1.5`.

## Verify record

- Run 1 (2026-12-02): 8/10 tasks. Critical: 3.2 and 3.3 open (UI check not run yet: the dev vault was open in the normal Obsidian, and the Obsidian CLI did not answer). Warnings: the scenarios that need Obsidian's renderer (formatting, code block, callout, embed, a Markdown link in the user's message, reopen) are covered only by 3.2. Requirements: 2 ADDED and 1 MODIFIED (chat-session), 1 MODIFIED (conversation-history) implemented in `src/ui/chat/user-markdown.ts`, `message-view.ts`, `renderers/simple.ts`; 1 removal confirmed (the plain path is now only the render fallback). Design decisions 1 to 6 followed.
