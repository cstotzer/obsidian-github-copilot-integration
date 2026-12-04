# Tasks: note-link-display

Known gaps (register kept outside this repo):
- Partly fixed: chat-session "Note links not covered by note-links: bare paths and note names in prose or inline code (…), links in the chat input while typing, and links in reasoning text, todo items and approval-card headers stay plain text." This change fixes the approval-card part (main line, answered line, write card header). Still open: prose and inline code, the chat input, reasoning text, todo items.
- Found: a label already on screen keeps its text when a same-named note is created later, until that surface is drawn again (design.md Decision 3).
- Found: the restore chip is a button and shows the label as text, not a link (design.md Decision 5).

Every group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root; no `cd … &&` chains.

## 1. Baseline first

- [ ] 1.1 Add tests against the current code for every touched requirement that lacks one (design.md, Evidence), before any code moves: the card's main line and "Allowed once" line for a `vault_read_note` card (`Projects/Plan.md`); the write card header for an edit and a new note (`tests/permission-diff.test.cjs`); each undo notice text (`tests/vault-undo-journal.test.cjs`) and the command's notice (`tests/plugin-load.test.cjs`); "File not found: …" for a removed `.md` tool path and a removed `.png`; the tool row's note name for a path and a `[[…]]` argument; `chipText` for a note, a selection, a reference and a pinned selection, and the restore chip `+ Diary`; the label line's text and `data-href` (`tests/message-view.test.cjs`); the queued selection label. Verify: `npm test` and `npm run build:release` pass.

## 2. The formatter in core

- [ ] 2.1 New `src/core/notes/note-identity.ts`: `NoteIdentity`, `isNotePath`, `NoteNameIndex` with `identity(path, subpath?)`, `has(path)`, `invalidate()` and the debug log line of Decision 7 (design.md Decisions 2, 3). Tests first in new `tests/note-identity.test.cjs` with a list source and the recording Log: unique name → file name; two same-named notes → one folder part each; three levels deep needing two folder parts; case-insensitive clash (`A/Plan`, `B/plan`); a note not in the index (new note) is unique against the vault; root `Plan.md` next to `Archive/Plan.md`; link is the full path without `.md`; `.MD` extension; subpath `#Goals` → `Note > Goals` and `#^id`; one rebuild for many lookups, one more after `invalidate()`, the log line holds only the count. Verify: `npm run lint`, `npm test` and `npm run build:release` pass.
- [ ] 2.2 Wire the index: one `NoteNameIndex` in `main.ts` on `VaultPort.notes()`, invalidated on the vault's `create`, `delete` and `rename` events (`registerEvent`); `NoteResolver` (`src/ui/chat/context.ts`) gains `noteIdentity(path, subpath?)` and `noteExists(path)`, implemented in `NoteActions.resolver()`; the fake resolvers in `tests/helpers/` gain both. Test in `tests/plugin-load.test.cjs` (or the chat-view wiring test): a vault event marks the index stale. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 3. The UI element

- [ ] 3.1 `noteIdentityLinkEl(identity, exists, { toolPath })` in `src/ui/chat/note-links.ts` (Decision 5): `noteLinkEl(link, label)`, `is-unresolved` when missing, `data-tool-path` on request. Tests in `tests/note-links.test.cjs` (or the existing note-link UI test): text, `data-href`, unresolved class, tool-path attribute; a click on it through `NoteActions.open` opens the full path. Verify: `npm test` and `npm run build:release` pass.

## 4. Approval and write cards

- [ ] 4.1 `mainArgNote` from `describe()` to the item (Decision 4): `ToolRule.describe` and `PermissionAsk` in `src/core/permissions/types.ts`, the SDK adapter's `assign` for custom tools (`src/adapters/sdk/permissions.ts` ~140), `PermissionCardData`/`toCardData`, `PermissionItem` (not saved) and the reducer; read and edit rules set it from the resolved in-scope path, create from its normalized in-scope `.md` path; nothing for list, search and other tools. Tests in `tests/vault-tools-service.test.cjs`, `tests/vault-write-tools.test.cjs` and a card-data test: read by `[[Plan]]` and by path give `Projects/Plan.md`; a link to nothing and a note outside the scope give no `mainArgNote` (and `mainArg` as written); create gives its path; the saved item has neither `mainArg` nor `mainArgNote`; the broker's log line still names `mainArg`. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [ ] 4.2 The card renderer (`src/ui/chat/renderers/permission.ts`): the main line and the "Allowed once" line show `noteIdentityLinkEl` when `mainArgNote` is set; the write card header is `<link> · new note · N lines` / `<link> · R lines removed, A added`, a new note unresolved; without a resolver, the file name without `.md` as text. Tests in `tests/permission-card.test.cjs` and `tests/permission-diff.test.cjs` (red, then green): label and link for read, edit, create; same-named notes; a URL card unchanged; a saved line unchanged. Verify: `npm test` and `npm run build:release` pass.

## 5. Notices

- [ ] 5.1 `undoNoticeParts()` replaces `undoNoticeText()` in `src/core/vault-tools/journal.ts` (Decision 6), wording unchanged around the note part. Tests in `tests/vault-undo-journal.test.cjs`: every outcome's parts. Verify: `npm test` and `npm run build:release` pass.
- [ ] 5.2 New `src/ui/chat/note-notice.ts` `showNoteNotice()`; `UndoHost.notify(parts)`, `undoHostFor`, `chat-view.ts` and `main.ts`'s `undoLastAgentEdit` use it; the error log line and plain-text fallback of Decision 7. Tests in new `tests/note-notice.test.cjs` with a fake `Notice` and recording Log: an existing note is a link whose click opens its full path (Cmd/Ctrl → new tab); a trashed or missing note is plain label text; a throwing identity logs the error and shows plain text; `tests/vault-undo-card.test.cjs` and `tests/plugin-load.test.cjs` follow. Verify: `npm run lint`, `npm test` and `npm run build:release` pass.
- [ ] 5.3 "Note not found: <label>" for a removed `.md` tool path, "File not found: <path>" otherwise (`src/ui/chat/note-actions.ts`, Decision 6). Tests in `tests/note-actions.test.cjs` and `tests/chat-turns.test.cjs`: both texts, no file created, the debug line unchanged. Verify: `npm test` and `npm run build:release` pass.

## 6. Tool row, chips, labels, queue

- [ ] 6.1 Tool row (`src/ui/chat/renderers/blocks.ts`): the link text for a note is its label (replaces `noteNameOf`), with `data-tool-path`; IN and OUT unchanged; non-notes unchanged. Tests in `tests/chat-turns.test.cjs`: path and `[[…|text]]` arguments show the label; two same-named notes differ; IN shows the argument as written. Verify: `npm test` and `npm run build:release` pass.
- [ ] 6.2 Chips, restore chip, labels and queued selection (`context-chips.ts`, `context-labels.ts`, `selection-label.ts`, `queued-messages.ts`, Decision 5): the note part is `noteIdentityLinkEl`, the rest of the text unchanged; the restore chip reads `+ <label>`; labels link to the full path without `.md`; `chat-view.ts` registers `NoteActions.open`/`preview` on the chip row. Tests in `tests/context-chips.test.cjs`, `tests/message-view.test.cjs`, `tests/queued-messages.test.cjs` and `tests/chat-view-wiring.test.cjs`: label text and link, same-named notes, `· 3 lines selected`, `· reference`, close button still removes, a click on the chip's link opens the note. Verify: `npm run lint`, `npm test` and `npm run build:release` pass.

## 7. Docs and checks

- [ ] 7.1 `docs/architecture.md`: `src/core/notes/` (formatter and index, who uses it), `noteIdentityLinkEl`, `note-notice.ts`, the `mainArgNote` path from rule to card, the index's vault events in `main.ts`; ADR 0032 linked, still **Proposed** unless Christoph accepted it at gate P. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [ ] 7.2 Manual checks in the dev Obsidian (run in VERIFY; AGENTS.md "Manual checks in Obsidian", `obsidian-ui` MCP, screenshots `.ui-checks/note-link-display-<step>.png`). Record each with its steps and result here:
  - (a) Ask the agent to read a note by `[[…]]` and then edit it: the read row, the edit card's first line, the write card header and the "Allowed once" line all show the note's label as a link, without `.md`; hovering with Cmd/Ctrl shows the preview.
  - (b) Create `NLD/A/Twin.md` and `NLD/B/Twin.md`; ask to read each by path; open each as the active note; send a message with each: the tool rows, chips and labels read `A/Twin` and `B/Twin`.
  - (c) Ask the agent to create `NLD/New.md`: the write card header shows `New · new note · N lines` in the unresolved look. Allow, then Undo: the notice reads "Moved New to the trash." in plain text. Edit a note, Undo: the notice's note is a link that opens it.
  - (d) Read a note, delete it, click the row's link: "Note not found: <label>", no note created.
  - (e) `browser_console_messages`: no errors.
