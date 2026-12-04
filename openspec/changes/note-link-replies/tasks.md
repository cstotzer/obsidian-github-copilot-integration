# Tasks: note-link-replies

Known gaps this change touches (proposal.md, Known gaps): partly fixes "chat-session · Note links not covered by note-links: bare paths and note names in prose or inline code …, and links in reasoning text, todo items and approval-card headers stay plain text" (paths of existing notes in replies, reasoning and todos now links; bare names and the input stay open); finds "Paths of attachments in replies, reasoning and todo items stay paths" and "A path to a note that does not exist in a reply stays as written". Status after the merge: partly fixed / open / open.

## 1. Baseline first

- [ ] 1.1 Add tests against the current code for every touched requirement that lacks one (design.md, Evidence), before any code changes: a reply's text item reaches `renderMarkdown` exactly as its `markdown` (`tests/transcript-view.test.cjs`); the expanded reasoning text and a todo title as plain text (same file); Copy and Insert pass `message.content` unchanged for a reply holding `Projects/Plan.md` (`tests/message-view.test.cjs`); a reply holding a path is saved as written (`tests/transcript-saved.test.cjs`). Verify: `npm test` and `npm run build:release` pass.

## 2. The converter in core

- [ ] 2.1 Export the fence rule from `src/core/chat/transcript/markdown-blocks.ts` (no behaviour change) and add `src/core/chat/note-paths.ts` with `NoteLookup`, `linkNotePaths` and `notePathSegments`: the block pass and inline masking of design.md Decision 3 (fenced, open fence, `$$`, HTML block, indented code after a non-list block, table detection; Markdown links and images, autolinks and tags, inline math, URLs). Tests in new `tests/note-paths.test.cjs` with a fake lookup: each left-alone form stays byte for byte. Verify: `npm test`, `npm run build:release`.
- [ ] 2.2 Prose paths and code spans (Decision 4): `.md` path ends, longest-start search on the line (≤ 255 characters), names with spaces, root notes, `Plan.md#Goals`, `Plan.md.bak`, `Plan.mdx`, missing notes, non-`.md` files, a code span holding only a path with and without `.md`, `` `cat Projects/Plan.md` ``, `[[…\|…]]` inside a table row; `converted` count. Tests in `tests/note-paths.test.cjs`, including every example of the chat-session spec delta. Verify: `npm test`, `npm run build:release`.
- [ ] 2.3 Absolute paths and streaming (Decisions 5, 6): absolute paths through `lookup.notePath` in prose and code spans (a fake lookup built on `vaultPathCandidates` with a POSIX base and a Windows base, `win32`, mixed case and `\`), a path outside the vault, `~/…`; `open: true` leaves a `.md` at the very end, an unclosed code span or `[[` is not converted half-way. Tests in `tests/note-paths.test.cjs`. Verify: `npm test`, `npm run build:release`.
- [ ] 2.4 The agent's links (Decision 7): an unlabelled wikilink to an existing note becomes `[[<link>|<label>]]` (full-folder, shortest link, `#Heading` → `Note > Heading`, `#^id`); labelled links, embeds, missing notes and non-notes stay; `labelled` count; `notePathSegments` gives text and note segments for plain text with the same rules (converted code spans lose their backticks). Tests in `tests/note-paths.test.cjs`. Verify: `npm test`, `npm run build:release`.

## 3. Replies

- [ ] 3.1 `noteLookupOf(resolver)` in `src/ui/chat/note-links.ts` (Decision 2: `vaultPathOf`/`resolveNote` filtered by `isNotePath`, `noteIdentity`); `MarkdownStream` gets the `prepare(markdown, open)` hook and `TextView` passes `linkNotePaths` through it (Decisions 6, 13); a throwing converter renders the item's text unchanged with one warn per item (Decision 9). Tests in `tests/transcript-view.test.cjs` (streaming chunks: closed blocks once, the open block with `open`, the final text; no resolver: unchanged; throwing lookup: unchanged + one warn) and `tests/note-links-dom.test.cjs` (`noteLookupOf`). Verify: `npm test`, `npm run build:release`.
- [ ] 3.2 Copy and Insert give `linkNotePaths(message.content, lookup).markdown` at click time; unchanged without a resolver or on failure (warn); the user's message Copy is unchanged. The debug line `Reply note paths shown as links` `{ id, converted, labelled }` once in `finish()` of a reply that ends live, none on reopen (Decision 9). Tests in `tests/message-view.test.cjs` with a recording Log (source, level, text, no path or text in the details). Verify: `npm test`, `npm run build:release`.

## 4. Reasoning and todo items

- [ ] 4.1 `appendPlainWithNoteLinks(el, text, ctx, id)` in `src/ui/chat/note-links.ts` (Decision 12): text nodes and `noteIdentityLinkEl(identity, path, true)`; without a resolver or on failure the text as is (warn). `ReasoningView` uses it for the expanded text. Tests in `tests/note-links-dom.test.cjs` and `tests/transcript-view.test.cjs` (expanded reasoning with a path: a link with `data-note-path`, the rest plain). Verify: `npm test`, `npm run build:release`.
- [ ] 4.2 `TodoList` uses it for each title, and the chat view registers `NoteActions` `click`, `auxclick` and `mouseover` on the todo list element, as for the chip row. Tests in `tests/transcript-view.test.cjs` (a todo with `` `Projects/Plan.md` `` shows the link) and the chat view test that covers the chip row's handlers (handlers on the todo list). Verify: `npm test`, `npm run build:release`.

## 5. Docs and checks

- [ ] 5.1 Update `docs/architecture.md`: `src/core/chat/note-paths.ts` (what it converts, `NoteLookup`), who calls it (`TextView`/`MarkdownStream`, `ReasoningView`, `TodoList`, `MessageView` Copy/Insert), `noteLookupOf` and `appendPlainWithNoteLinks` in `src/ui/chat/note-links.ts`, the todo list's link handlers. Check that ADR 0033 is listed in `docs/adr/README.md` as Proposed. Verify: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build:release` pass.
- [ ] 5.2 Manual checks in the dev Obsidian (AGENTS.md "Manual checks in Obsidian", run in VERIFY; record results and screenshots `.ui-checks/note-link-replies-<step>.png` here). Scratch notes `NLR/Plan.md`, `NLR/My Plan.md`, `NLR/A/Twin.md`, `NLR/B/Twin.md` written into the dev vault from the shell; one scratch conversation; all deleted afterwards. Ask the agent to answer with exactly the given text (so the reply is known):
  - (a) "see NLR/My Plan.md, `NLR/Plan.md`, `NLR/Plan`, `<vault base path>/NLR/Plan.md`, NLR/A/Twin.md and [[NLR/B/Twin]]": shows "My Plan", "Plan", "Plan", "Plan", "A/Twin", "B/Twin" as links; each click opens its note; Cmd/Ctrl-hover shows the preview; read `data-href` with `browser_evaluate`.
  - (b) A fenced code block holding `NLR/Plan.md`, the URL `https://example.com/NLR/Plan.md`, `[the plan](NLR/Plan.md)` and "see NLR/Plan for it": unchanged.
  - (c) A table with a cell `NLR/Plan.md`: the cell shows "Plan" as a link, the table has its columns.
  - (d) While a long reply streams with paths, no half link shows (screenshot mid-stream) and the final reply shows the links.
  - (e) A reasoning model (expand "Thought for N s") whose reasoning names `NLR/Plan.md`, and a todo item naming it ("make a todo list with one item: Update `NLR/Plan.md`"): both show "Plan" as a link that opens the note.
  - (f) Copy on (a)'s reply: the clipboard (read with `browser_evaluate` and `navigator.clipboard.readText()`) holds `[[NLR/Plan|Plan]]` forms; Insert into an open scratch note gives the same text.
  - (g) Reopen the conversation: the same links; the saved conversation file (`<plugin folder>/conversations/<id>.json`, read from the shell) holds the agent's text with the paths.
  - (h) `browser_console_messages`: no errors.
  Verify: each check recorded with its result and screenshot path.

## Workflow follow-up

- VERIFY runs `openspec-verify-change` and the manual checks of 5.2; ARCHIVE syncs the delta specs and opens the draft PR into `release/1.5`.
- On acceptance of ADR 0033, ADR 0031 gets an "Amended by 0033" line and 0033's status changes (an UPDATE or ARCHIVE task, on Christoph's word).
