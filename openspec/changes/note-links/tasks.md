# Tasks

## 1. Baseline tests for "Links in a reply open their note"

- [ ] 1.1 Pin the current behaviour before anything moves. In `tests/chat-turns.test.cjs`, extend "a clicked [[link]] in a reply opens the note" so it records today's rule:
  - a click opens in the current tab, and Cmd/Ctrl or a middle click opens in a new tab;
  - hover triggers `hover-link` with the link's `data-href` and the hover parent;
  - both use the active note's path as source path;
  - a click outside a link, and on an `a.external-link`, is left alone (no `preventDefault`, no `openLinkText`).

  Verify: the test passes against the unchanged code; `npm test` and `npm run build:release` pass. Record the run here.

## 2. Link finder in core (tests first)

- [ ] 2.1 Write `tests/note-links.test.cjs` against `src/core/chat/note-links.ts` (design.md Decisions 1 and 2):
  - `findNoteLinks`, one case per form: wikilink, alias, heading, block, embed, a Markdown link with `My%20Note.md` (decoded) and with a `<…>` target, external `https:`/`obsidian:`/`mailto:` links (no link segment), code spans with one and two backticks, an unclosed backtick, a link form inside backticks (stays code), and mixed text;
  - `pathTokens`: trailing punctuation and quotes stripped, leading `(`, `.md` optional, a token with spaces not joined, a URL not a candidate, `and/or` a candidate;
  - `vaultPathCandidates`: vault-relative as is plus `.md`; absolute `/` inside and outside the base path; Windows `C:\Vault\Notes\a.md` with a base path that differs in case (inside on `win32`, outside on `other`); `\\server\share`; no base path (absolute → none).

  Verify: the tests fail because the module does not exist.
- [ ] 2.2 Implement `src/core/chat/note-links.ts` (pure; no Obsidian, DOM or Node imports).

  Verify: 2.1 passes; `npm run lint` (ADR 0011 rules), `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 3. Resolver and user messages (tests first)

- [ ] 3.1 Prepare the resolver and the test DOM:
  - Add text nodes to `tests/helpers/fake-dom.cjs`: `childNodes`, `nodeType`, `createTextNode`, `replaceWith`, `closest`, `querySelectorAll` for the selectors in design.md Decision 5.
  - Add `NoteResolver` and `RenderContext.notes` (`src/ui/chat/context.ts`).
  - Build the resolver in `src/chatView.ts` from `metadataCache.getFirstLinkpathDest(getLinkpath(l), '')`, `vault.getFileByPath`, `FileSystemAdapter.getBasePath()` and `Platform.isWin`.
  - Add a fake resolver over a list of vault paths to the test helpers.

  Verify: a test in `tests/chat-turns.test.cjs` with a fake `app` shows that:
  - `resolveNote('Plan#Agenda')` returns `Plan.md`, and a missing note returns null;
  - `vaultPathOf` resolves `Projects/Plan`, and the absolute path inside the base path;
  - a folder returns null.

  The existing tests still pass.
- [ ] 3.2 User messages:
  - Write failing tests in `tests/message-view.test.cjs` (spec "The user's message shows its note links as links", "Vault paths in a message link to their note", "A link to a note that does not exist is not a link"):
    - `See [[Plan]] and *this*` gives one `a.internal-link[data-href=Plan]` and the literal `*this*`;
    - an alias shows its alias;
    - `` `[[Plan]]` `` stays text with backticks;
    - `` `Projects/Plan.md` `` keeps both backticks as text, and only the path between them is the link (no `code` element);
    - `![[Plan]]` is a link to `Plan`, with no embed;
    - `Projects/Plan.` links without the period;
    - a missing note gives `span.copilot-note-link-missing[title="Note not found"]`;
    - without `ctx.notes` the prompt is plain `textContent` as before;
    - a finder that throws falls back to plain text and logs at error;
    - the debug line `Note links rendered` has the counts and no message text (recording log).
  - Then implement `appendPlainWithLinks` in `src/ui/chat/note-links.ts` and use it in `MessageView` and `UserView`.

  Verify: the new tests pass; `npm test` and `npm run build:release` pass.

## 4. Replies and the click and hover handler (tests first)

- [ ] 4.1 Write failing tests in `tests/note-links-dom.test.cjs` for `decorateNoteLinks` (design.md Decision 5). Build the input DOM as `MarkdownRenderer` renders it:
  - a resolved `a.internal-link` keeps its link and gets `data-link-kind`;
  - `data-href="Folder/My%20Note.md"` is decoded;
  - an unresolved link becomes the missing span;
  - an unresolved `.internal-embed[src]` becomes the missing span, and a resolved one is kept;
  - inline `code` with a vault path is wrapped in a link, but not inside `pre`;
  - a path in a text node links, but not inside `code`, `pre` or an existing `a`;
  - an absolute path outside the vault stays text;
  - an external link is untouched.

  Verify: the tests fail for the expected reason.
- [ ] 4.2 Implement `decorateNoteLinks`. Call it after `MarkdownRenderer.render` in the chat view's `renderMarkdown`, with source path `''` (design.md Decision 5). Log the error point; the block keeps its undecorated render. Count links in `MessageView.finish()` for the debug line. Add `.copilot-note-link-missing` to `styles.css` (Decision 11).

  Verify: 4.1 passes; a `transcript-view` test shows that a reply rendered with a fake `renderMarkdown` emitting a missing link is decorated; `npm test` and `npm run build:release` pass.
- [ ] 4.3 One click and hover handler (design.md Decision 6). First change the 1.1 test to the new rule, so it fails:
  - the source path is `''` with an active note set;
  - `.internal-embed[src]` opens its `src`;
  - a link whose target no longer resolves shows the Notice `Note not found: <text>`, calls no `openLinkText` and logs at debug;
  - an `openLinkText` rejection logs at error with the target;
  - `Note link opened` is logged at debug with kind, new tab and target;
  - hover sends `sourcePath: ''`.

  Then replace `internalLinkOf`, `openInternalLink`, `previewInternalLink` and `linkSourcePath` with `noteLinkOf`, `openNoteLink` and `previewNoteLink`.

  Verify: the changed test passes; `npm test` and `npm run build:release` pass.

## 5. Tool rows (tests first)

- [ ] 5.1 Carry the path flag:
  - Tests in `tests/transcript-helpers.test.cjs`: `toolSummary` returns `mainArgIsPath` for `path`, `file_path` and `filePath`, and not for `command` or `url`.
  - Tests in `tests/transcript-saved.test.cjs`: the flag survives save and read, and a saved tool item without it still reads.
  - Then add `mainArgIsPath` to `summary.ts`, `items.ts` and `reducer.ts`.

  Verify: the tests pass; `npm test` passes.
- [ ] 5.2 Make the path a link in the row and in the IN section (spec "A tool call's path to a vault note links to it", "Tool calls show as compact blocks that expand"):
  - Write failing tests in `tests/transcript-view.test.cjs`:
    - a tool with `{ path: 'notes/today.md' }` and a resolver that has it shows `a.internal-link[data-link-kind=tool-path]` with the shortened text;
    - with a title, the `extra` span is the link;
    - a click on the link does not toggle the row, and a click elsewhere on the row still does;
    - expanded, the IN `pre` holds the link with the full path;
    - a path outside the vault stays text;
    - a tool item without the flag stays text.
  - Then implement them in `Row` and `ToolView`.

  Verify: the tests pass; `npm test` and `npm run build:release` pass.

## 6. System message and docs

- [ ] 6.1 Add `CHAT_NOTE_LINKS_INSTRUCTION` (design.md Decision 8) and end `CHAT_SYSTEM_MESSAGE` with it. In `tests/chat-session-manager.test.cjs`, a created session's `systemMessage` contains the sentence and still contains the "provide the modified content" text.

  Verify: the test fails first, then passes; `npm test` passes.
- [ ] 6.2 Update the docs:
  - `docs/architecture.md`: `src/core/chat/note-links.ts` and `src/ui/chat/note-links.ts`, `RenderContext.notes`, and the chat view's link handler resolving from the vault root.
  - `docs/known-gaps.md`: set the note-links row to `fixed (note-links)`. The rows for what stays open stay `open`.

  Verify: both files name the new modules; `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 7. Manual checks in Obsidian (dev vault)

Setup for all checks:
- `obsidian eval code="app.vault.getName()"` names the dev vault (stop and ask if not).
- `npm run build`, then `obsidian plugin:reload id=copilot-agents`.
- Fixture notes in the dev vault: `Note.md` with `# Heading`, `Folder/My Note.md`, `Projects/Plan.md`.
- Messages are put into the transcript by sending a prompt that asks the agent to repeat a given text verbatim. Results are read through DOM queries in `eval` (`.copilot-message a.internal-link`, `.copilot-note-link-missing`) and `obsidian dev:screenshot path=…`.
- After each check, `obsidian dev:errors` and `obsidian dev:console level=error` are empty.

- [ ] 7.1 Links in a reply, then the same text sent as the user's message: `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `![[Note]]`, `[x](Folder/My%20Note.md)`, `https://obsidian.md`.

  Expected:
  - each note link opens its note: a dispatched click on the element, then `app.workspace.getActiveFile().path`;
  - a click with `metaKey: true` adds a leaf (`app.workspace.getLeavesOfType('markdown').length` + 1);
  - the heading link opens at the heading;
  - the `https:` link has `external-link` and opens no note;
  - the user message shows `*`/`#` literally, and its `![[Note]]` is a link without embedded content.

  Screenshot of both messages.
- [ ] 7.2 Missing notes and bare paths:
  - `[[Nope]]` shows the missing span, a click on it creates no file (`app.vault.getFileByPath('Nope.md') === null`), and an existing link to a note deleted after render shows the Notice;
  - a reply and a user message with `` `Folder/Note.md` `` (existing), `Projects/Plan`, a bare path in prose followed by a period, the absolute path of `Projects/Plan.md` inside the vault (`app.vault.adapter.getBasePath()`), and `/tmp/outside.md`: only the existing vault ones link. In the user message the backticks around `Folder/Note.md` stay visible and only the path is the link; in the reply the code-styled path is the link, without backticks.

  Screenshot.
- [ ] 7.3 A tool row and a reopened conversation:
  - A prompt makes an MCP or vault tool read `Projects/Plan.md`. The row's path is a link; a click opens the note, and the row has no `is-expanded`.
  - Reopen the saved conversation with `Archive/Plan.md` active (create it as a fixture next to `Plan.md`). The `[[Plan]]` link opens `Plan.md` as before.

  Screenshot.
- [ ] 7.4 (human) Judge the hover preview (Cmd/Ctrl-hover on a link in a reply, a user message and a tool row) and the look of links and missing targets in light and dark themes.

## Workflow follow-up

- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human.
