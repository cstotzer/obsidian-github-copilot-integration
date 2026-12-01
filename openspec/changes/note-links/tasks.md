# Tasks

Reusable pieces of the first attempt are in the stash "note-links first attempt" (`git stash list`; below `<S>` is its ref, e.g. `stash@{0}`). Tracked files: `git checkout <S> -- <path>`; files that were new then: `git show '<S>^3:<path>' > <path>`. Take only the parts a task names, and adapt them to this design.

## 1. Baseline for "Links in a reply open their note"

- [x] 1.1 Pin today's behaviour before anything moves. In `tests/chat-turns.test.cjs`, extend "a clicked [[link]] in a reply opens the note" (the first attempt's 1.1 did the same; the stash holds only its later rewrite):
  - a click opens in the current tab, Cmd/Ctrl or a middle click in a new tab;
  - hover triggers `hover-link` with the link's `data-href`, the hover parent and the target element;
  - both use the active note's path as source path;
  - a click outside a link, and on an `a.external-link`, is left alone (no `preventDefault`, no `openLinkText`).

  Verify: passes against the unchanged code; `npm test` and `npm run build:release` pass. Record the run here.

  Run (2026-12-01, unchanged code at `b0264aa`): `node --test tests/chat-turns.test.cjs` 64/64; `npm test` 894/894; `npm run build:release` ok.

## 2. Wikilink finder and tool paths in core (tests first)

- [x] 2.1 Write `tests/note-links.test.cjs`, then implement `src/core/chat/note-links.ts` (pure; design.md Decisions 4 and 6):
  - `findWikilinks`: wikilink, alias, heading (`Note > Heading` display), block, embed (`embed: true`), an empty `[[]]` stays text, code spans with one and two backticks, an unclosed backtick, a wikilink inside backticks stays code, Markdown link syntax stays text, mixed text; the segments' raw text joins back to the input;
  - `vaultPathCandidates` (take the first attempt's tests): relative as is plus `.md`, `./` and `//`, `..` gives none; absolute `/` inside and outside the base path and a folder-name prefix; Windows `C:\Vault\Notes\a.md` against a base differing in case (inside on `win32`, outside on `other`); `\\server\share`; no base path;
  - `isExternalHref`: schemes are external, vault paths and drive letters are not.

  Verify: the tests fail first (no module), then pass; `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 3. Resolver and the user's message (tests first)

- [x] 3.1 Prepare:
  - Take `tests/helpers/fake-dom.cjs` (text nodes, `closest`, `matches`, `querySelector(All)`, `hasAttribute`, `appendText`, `createEl`/`createSpan`) and `tests/helpers/fake-notes.cjs` from the stash.
  - Add `NoteResolver` and `RenderContext.notes` (`src/ui/chat/context.ts`) and build the resolver in `src/chatView.ts` (design.md Decision 2; the first attempt's `noteResolver()`).
  - Test in `tests/chat-turns.test.cjs` with a fake `app` (the first attempt's resolver test): `resolveNote('Plan#Agenda')` → `Plan.md` looked up as `('Plan', '')`; a missing note → null; `vaultPathOf('Projects/Plan')` → `Projects/Plan.md`; the absolute path inside the base path resolves, outside does not; a folder → null.

  Verify: the new test passes, the others still do; `npm test` and `npm run build:release` pass.
- [x] 3.2 User messages (spec "The user's message shows its wikilinks as links"):
  - Failing tests in `tests/message-view.test.cjs`:
    - `See [[Plan]] and *this*` gives one `a.internal-link` with `data-href="Plan"`, `href="Plan"`, `target="_blank"`, `rel="noopener nofollow"`, text `Plan`, no `is-unresolved`; `*this*` literal;
    - an alias shows its alias; `[[Note#Heading]]` shows `Note > Heading`;
    - `[[Ideas]]` (missing) gets `is-unresolved`;
    - `` `[[Plan]]` `` stays text with backticks; `[x](Plan.md)` stays text;
    - `![[Plan]]` is a link to `Plan`, no embed;
    - without `ctx.notes` the prompt is plain `textContent`;
    - a finder that throws falls back to plain text and logs `Note links could not be found in a message` at error with the message id and no message text.
  - Then implement `noteLinkEl` and `appendPlainWithLinks` in `src/ui/chat/note-links.ts`; use them in `MessageView` and `UserView`; add `.copilot-message-prompt .internal-link.is-unresolved` to `styles.css` with `--link-unresolved-opacity`, `--link-unresolved-color` and `--link-unresolved-decoration-color` (design.md Decision 4).

  Verify: the new tests pass; `npm test` and `npm run build:release` pass.

## 4. Replies and the click and hover handler (tests first)

- [x] 4.1 Unresolved look in replies (design.md Decision 3):
  - Failing tests in `tests/note-links-dom.test.cjs` for `markUnresolved`, on DOM built as `MarkdownRenderer` renders it (design.md finding 1): a resolving `a.internal-link` stays as is; a missing one gets `is-unresolved`; a decoded Markdown link (`data-href="Folder/My Note.md"`) resolves; a link marked earlier whose note now exists loses the class; an external link and embeds are untouched; a throwing resolver logs `Unresolved links could not be marked` at error and leaves the DOM.
  - Then implement `markUnresolved` and call it after each successful `ctx.renderMarkdown` in `MarkdownStream.render` and the tool diff preview.
  - A `transcript-view` test: a reply rendered with a fake `renderMarkdown` that emits `[[Plan]]` and `[[Ideas]]` as `a.internal-link` shows `Ideas` with `is-unresolved` and `Plan` without; without a resolver neither is marked.

  Verify: the tests pass; `npm test` and `npm run build:release` pass.
- [x] 4.2 One click and hover handler (design.md Decision 5). First change the 1.1 test to the new rule, so it fails:
  - with an active note set, the source path is `''` for click and hover;
  - a missing note's link calls `openLinkText` too (Obsidian creates it);
  - `.internal-embed[src]`, also clicked on its content, opens its `src`;
  - a `data-tool-path` link whose file is gone shows the Notice `File not found: <path>`, calls no `openLinkText` and logs `Tool path not found` at debug;
  - `Note link opened` is logged at debug with kind, new tab and link text; an `openLinkText` rejection logs `Could not open note` at error;
  - clicks outside a link and on an external link stay untouched;
  - a user-message link (built by `appendPlainWithLinks` in `.copilot-message-prompt`) is found the same way as a reply link: same `closest('a.internal-link')` result, and click and hover get the same `linktext`, `hoverParent` and `targetEl` (design.md, Open questions 4).

  Then replace `internalLinkOf`, `openInternalLink`, `previewInternalLink` and `linkSourcePath` with `noteLinkOf`, `openNoteLink` and `previewNoteLink` (the first attempt's shape, with the tool-path branch).

  Verify: the changed test passes; `npm test` and `npm run build:release` pass.

## 5. Tool rows (tests first)

- [x] 5.1 The path flag (take the first attempt's tests and code): `toolSummary` returns `mainArgIsPath` for `path`, `file_path`, `filePath`, not for `command`, `url` or a pattern-first tool (`tests/transcript-helpers.test.cjs`); the reducer carries it (`tests/transcript-reducer.test.cjs`); it survives save and read, and a saved tool item without it still reads (`tests/transcript-saved.test.cjs`). Then `summary.ts`, `items.ts`, `reducer.ts`.

  Verify: the tests pass; `npm test` passes.
- [x] 5.2 The row and IN link (spec "A tool call's path to a vault file links to it", "Tool calls show as compact blocks that expand"):
  - Failing tests in `tests/transcript-view.test.cjs` (adapt the first attempt's: `data-tool-path` instead of `data-link-kind=tool-path`): a vault path shows `a.internal-link[data-tool-path]` with the shortened text in the summary; with a title the `extra` span holds it; a click on the link does not toggle the row, a click elsewhere does; expanded, the IN `pre` holds the link with the full path; a path outside the vault and an item without the flag stay text.
  - Then implement them in `Row` and `ToolView`.

  Verify: the tests pass; `npm test` and `npm run build:release` pass.

## 6. System message and docs

- [x] 6.1 Add `CHAT_NOTE_LINKS_INSTRUCTION` (design.md Decision 7) and end `CHAT_SYSTEM_MESSAGE` with it. Test in `tests/chat-session-manager.test.cjs` (the first attempt's): a created session's `systemMessage` contains the sentence, ends with it, and still contains "provide the modified content".

  Verify: fails first, then passes; `npm test` passes.
- [x] 6.2 Docs:
  - `docs/architecture.md`: `src/core/chat/note-links.ts`, `src/ui/chat/note-links.ts`, `RenderContext.notes`, `mainArgIsPath`, and the chat view's one link handler resolving from the vault root.
  - `docs/known-gaps.md`: the note-links row → `fixed (note-links)`; the other two rows stay `open`.

  Verify: both files name the new modules; `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 7. Manual checks in Obsidian (dev vault)

Setup for all checks:
- `obsidian eval code="app.vault.getName()"` names the dev vault (`data-engineering-wiki-main`; stop and ask if not).
- `npm run build`, then `obsidian plugin:reload id=copilot-agents`.
- Fixture notes (create with `obsidian create path=…` if missing): `Note.md` with `# Heading`, `Folder/My Note.md`, `Plan.md`, `Projects/Plan.md`, `Archive/Plan.md`.
- Messages are put into the transcript by sending a prompt that asks the agent to repeat a given line verbatim (`view.inputElement.value = …; view.handleSendMessage()`). Long async evals run in the background (`window.__nl = …` then poll), since the CLI wrapper exits on long evals.
- Results are read through DOM queries in `eval` and `obsidian dev:screenshot path=…`. After each check, `obsidian dev:errors` and `obsidian dev:console level=error` are empty.

- [x] 7.1 Links: one prompt with `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `![[Note]]`, `[x](Folder/My%20Note.md)`, `[[nl-missing]]`, `https://obsidian.md`, `*star*`, repeated by the agent.
  Expected:
  - the user message: links for the four wikilink forms (the embed as a link), `[[nl-missing]]` with `is-unresolved` and a faded look, `[x](…)`, `*star*` and the URL as typed;
  - the reply: Obsidian's render, `nl-missing` with `is-unresolved`, `https:` as `external-link`;
  - dispatched clicks open their notes (`app.workspace.getActiveFile().path`); `Note#Heading` puts the cursor on the heading line; a `metaKey` click adds a markdown leaf; the external link is not clicked (`noteLinkOf` returns null);
  - a click on `nl-missing` creates and opens `nl-missing.md`. Remove it afterwards with `obsidian delete path=nl-missing.md`.

  Screenshot of both messages.
- [x] 7.2 Created later, and reopened:
  - send `[[nl-later]]` (missing; unresolved), then `obsidian create path=nl-later.md`; the shown link keeps `is-unresolved`; a click opens `nl-later.md` and no `nl-later 1.md` exists; after `view.renderMessages()` the link has no `is-unresolved`. Remove `nl-later.md` afterwards.
  - with `Archive/Plan.md` active, `view.renderMessages()`, then a click on a reply's `[[Plan]]` opens `Plan.md`.
- [x] 7.3 Tool row: chat cannot call a tool with a path argument on this branch (`CHAT_AVAILABLE_TOOLS`, ADR 0021; vault tools are on `feat/vault-tools`). Show a temporary, unsaved reply with `view.showMessage({ role: 'assistant', items: [tool items with mainArg '/<base path>/Projects/Plan.md' and '/tmp/outside.md', mainArgIsPath: true] })`. Expected: the vault path is a link in the summary; a click opens `Projects/Plan.md` and the row has no `is-expanded`; a click on the name expands it; IN links the full path; the outside path is text; after `obsidian delete` of a temporary linked file, a click shows "File not found" and creates nothing. Remove the temporary view.
  Run (2026-12-01, dev vault `data-engineering-wiki-main`, Obsidian CLI, build of `8f9ee17`; `dev:errors` and `dev:console level=error` empty after each check):
  - 7.1: user message has 5 `a.internal-link` (`Note`, `Note`/alias, `Note#Heading` shown `Note > Heading`, the embed as a link `Note`, `nl-missing` with `is-unresolved`, computed opacity 0.7); `[x](Folder/My%20Note.md)`, the URL and `*star*` as typed. Reply: Obsidian's render, the embed as `span.internal-embed`, `Folder/My Note.md` decoded, `nl-missing` `is-unresolved`, the URL `a.external-link`. Dispatched clicks: each link opens its note (`Note.md`; `Note#Heading` cursor on line 3 = `# Heading`; `Folder/My Note.md`), a click inside the embed's content and on the user-message link open `Note.md`, `metaKey` adds a markdown leaf (18 → 19), `noteLinkOf` on the external link is null, a click on `nl-missing` creates and opens `nl-missing.md` (then `obsidian delete`). Screenshot `7.1-messages.png`.
  - 7.2: `[[nl-later]]` unresolved; after `obsidian create path=nl-later.md` the shown link keeps `is-unresolved`, a click opens `nl-later.md`, no `nl-later 1.md`; after `view.renderMessages()` it is resolved. `nl-later.md` deleted. With `Archive/Plan.md` active, `renderMessages()` then a click on the reply's `[[Plan]]` opens `Plan.md`.
  - 7.3: temporary unsaved reply via `view.showMessage` with three `read_note` items (`<base>/Projects/Plan.md`, `/tmp/outside.md`, `<base>/nl-tool.md`, temporary note). Summary links `Projects/Plan.md` and `nl-tool.md`, outside is text; click on the link opens `Projects/Plan.md`, row not `is-expanded`; click on the name expands; IN links the full path; outside IN is text. After `obsidian delete path=nl-tool.md` a click shows the Notice `File not found: nl-tool.md`, creates nothing, row stays collapsed. Temporary view removed (not saved to the thread); no `nl-*` files left. Screenshots `7.3-tool-rows.png`, `7.3-not-found.png` (session scratchpad).
- [x] 7.4 (human) Cmd/Ctrl-hover a link in a reply, in your own message and in a tool row: the page preview shows (an agent's synthetic hover did not open the popover on a user-message link in the first attempt, although `hover-link` fired the same). Judge links and unresolved links in light and dark themes. If the preview fails only on the user's own messages, fix it in this change before verify (design.md, Open questions 4).

  Result (Christoph, 2026-12-01): page preview works on Cmd/Ctrl-hover in replies, in the user's own messages and in tool rows; no fix needed (design.md, Open questions 4).

## Verify follow-up

- Verify (2026-12-01): no critical issues, no warnings, two suggestions.
  - Suggestion 1, done: design.md records the unresolved style on `.copilot-transcript-user` (Decision 4) and that `markUnresolved` skips links inside an embed's content (Decision 3).
  - Suggestion 2, accepted by Christoph (2026-12-01) without a manual check: the block half of the scenario "A link to a heading or a block" was not clicked in the dev vault. Reason: the handler passes the link text (`Note#^id`) to `openLinkText` unchanged, as tested for `Note#Agenda`, and opening at a block is Obsidian's own behaviour.

## Workflow follow-up

- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human.
- After `feat/vault-tools` merges note-links (design.md, Migration Plan): in the dev vault, have the agent call `read_note` with `path: 'Projects/Plan.md'`; the row's path is a link, a click opens the note and leaves the row collapsed, IN links the path. Record it in that branch's change.
