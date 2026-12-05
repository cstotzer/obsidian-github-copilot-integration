# Tasks: change-highlights

## Known gaps

From the PM register (`known-gaps.md`); the register is updated after the merge.

- **Fixes (by removal):** "`src/ui/chat/renderers/diff-view.ts` has no caller …" The file, its test and `@codemirror/merge` go (task 2.1). Status after merge: fixed.
- **Fixes:** "The command "Decline agent changes in this note" (a hotkey, with the note open) on a note the agent created reads the saved file, not the editor, so text typed a moment before and not yet saved could go to the trash with the note. …" (task 4.1). Status: fixed.
- **Partly fixes:** "Agent writes go through the vault, not through an open editor: Ctrl+Z in the editor does not undo them, …" The changes are marked in the editor; Ctrl+Z still does not undo them. Status: partly fixed.
- **Partly fixes:** "`minAppVersion` 0.16.3 is older than the CodeMirror the plugin needs: …" The merge diff is gone; the chat input and the new gutter and `editorInfoField` still need a newer Obsidian. `minAppVersion` is not raised. Status: partly fixed (text updated).

Every task group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root.

## 1. Tests first for the touched baseline

- [x] 1.1 Against today's code, before anything moves, add the tests the evidence table in design.md lacks: in `tests/plugin-load.test.cjs`, today's correct behaviour only: the command on a created note with nothing typed trashes it, and the command on an edited note reverts it; in `tests/review-set.test.cjs`, `firstChange` for a review with two parts and a user line added between them; `tests/build-externals.test.cjs` passes unchanged. Verify: `npm test`, `npm run build:release`.

## 2. Remove the dead merge view

- [x] 2.1 Remove `src/ui/chat/renderers/diff-view.ts` and `tests/permission-diff.test.cjs`; drop the `'./diff-view'` stubs in `tests/model-catalog.test.cjs`, `tests/plugin-data.test.cjs` and `tests/chat-turns.test.cjs`; `npm uninstall @codemirror/merge` (updates `package.json` and `package-lock.json`); update the `EXTERNALS` comment in `build.js`, the header and comments of `tests/build-externals.test.cjs`, the Externals pitfall in AGENTS.md and the `diff-view.ts` and build lines in `docs/architecture.md` (design.md Decision 7). Check with `grep -rn "diff-view\|codemirror/merge" src tests build.js AGENTS.md docs/architecture.md package.json` (no hit). Record the `dist/main.js` size here (710,444 bytes after removal, unchanged). Verify: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.

## 3. Core: the agent's lines

- [x] 3.1 `src/core/vault-tools/highlights.ts`: `highlightLines(parts, current)` per design.md Decision 1; export `lines`, `hunksOf`, `mapBoundary` from `three-way.ts`. New `tests/review-highlights.test.cjs`: a changed line; an added block; a pure removal in the middle and at the end (removal points, no bars); a replacement (bars, no removal point); a user line added next to, above and inside an agent chunk is not marked; an agent line the user edited stays marked; two parts with a user line typed between them (the user line unmarked, both parts' lines marked); a later part that rewrites an earlier part's line; a first part with `before: null` marks nothing; empty note; Windows line endings; lines clamped to `current`. Verify: `npm test`, `npm run build:release`.
- [x] 3.2 `ReviewSet.highlightsOf(path, current)` per Decision 2: all conversations' open reviews of the path, created reviews skipped, merged; the debug line; a throw from the core function logs `Editor highlights failed: <path>` and returns none. Tests in `tests/review-set.test.cjs` with the recording log: two conversations; a created note; no review (no line); the debug line names the path and counts and holds no note text. Update `docs/architecture.md` (core `highlights.ts`). Verify: `npm test`, `npm run build:release`.

## 4. Decline saves first

- [x] 4.1 `main.ts`: `saveOpenEditors(path)` and its call in `declineActiveNote()` per design.md Decision 6, with the error line and the notice `Could not save <Note> before declining. Nothing was declined.` (in `src/core/vault-tools/review-notices.ts` with the other review notices). Tests in `tests/plugin-load.test.cjs` with fake markdown leaves: `save` runs before the vault's `transform`/`trashIfUnchanged`; a created note with a word typed and not yet saved, whose editor text `save` writes to the fake vault, is refused "note edited", stays and keeps the word (the fixed behaviour, new in this task); an edited note with a typed line keeps it after the decline; a rejecting `save` logs the error line, shows the notice, declines nothing, review open; no leaf for the note declines as before. Verify: `npm test`, `npm run build:release`.
- [x] 4.2 (Q4) `ReviewHostDeps.save(path)`; `reviewHostFor` calls it before `decline` and before each note of `declineAll`; `chat-view.ts` wires it to the plugin's `saveOpenEditors`; a failing save shows the same notice and skips that note. Tests in `tests/changed-notes.test.cjs`. Add `saveOpenEditors` to the chat view host stubs where tests need it. Verify: `npm test`, `npm run build:release`.

## 5. The editor extension

- [ ] 5.1 `src/ui/editor/change-highlights.ts`, part 1 (design.md Decision 3): `agentLinesField`, `setAgentLines`, the two `GutterMarker`s (positive `startSide`, shared instances, `aria-label` tooltips and `data-tooltip-position="right"`, Decision 5) and the `gutter`. New `tests/change-highlights.test.cjs` on the real `@codemirror/state` (as `tests/note-link-completion.test.cjs`): `Highlights` → markers at the right line starts, the end removal on the last line with `is-end`; typing inside an agent line keeps its marker; Enter at the start of an agent line moves the marker with the text and leaves the new line unmarked; Enter at its end and a pasted block next to it add no markers; deleting an agent line drops its bar; a new `setAgentLines` replaces the set. Verify: `npm test`, `npm run build:release`.
- [ ] 5.2 Part 2: the `ViewPlugin` registry, `refresh()`, the file from `editorInfoField`, recompute on refresh, on a new file and on a doc change without `userEvent` (deferred to a microtask), the failure handling and its error line (Decision 4). Tests with a stubbed `EditorView`/`editorInfoField` (as `tests/chat-input.test.cjs` stubs `EditorView`): two editors of one note both get markers on `refresh()`; an editor of another note and one without a file get none; a path change (rename) recomputes; a non-user transaction recomputes, a `userEvent: 'input.type'` one does not; a host that throws logs `Editor highlights failed: <path>` once with the error as a detail and clears the marks. Verify: `npm test`, `npm run build:release`.
- [ ] 5.3 Wiring in `main.ts`: `registerEditorExtension(highlights.extension)` next to the other editor extensions, `reviews.subscribe(() => highlights.refresh())`, host from `vaultTools.reviews.highlightsOf` and the `vault-tools` log. Stub `'./ui/editor/change-highlights'` (and the short form) in every test that loads `main.ts` (`plugin-load`, `settings-tab`, `cli-discovery`, `conversation-baseline`, `model-catalog`, `plugin-data`, `settings-tab-baseline`, `settings-baseline`, `settings-plugin`, `chat-turns`). Test in `tests/plugin-load.test.cjs`: the extension is registered, and a recorded agent write calls `refresh`. Update `docs/architecture.md` (`src/ui/editor/change-highlights.ts`, the wiring). Verify: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.
- [ ] 5.4 `styles.css`: `.copilot-agent-gutter`, `.copilot-agent-line`, `.copilot-agent-removed`, `.copilot-agent-removed.is-end` per design.md Decision 5, theme variables only (no hex or rgb). Check with `grep -n "copilot-agent-" styles.css`. Verify: `npm test`, `npm run build:release`.

## 6. Checks in the dev Obsidian (run in VERIFY)

- [ ] 6.1 UI checks per AGENTS.md ("Manual checks in Obsidian", dev instance and the `obsidian-ui` MCP), "Agents can change notes" on, screenshots `.ui-checks/change-highlights-<step>.png`; record what was checked and how here:
  - `edit`: ask the agent to change two lines and remove two lines of an open note. Expected: bars on the changed lines, consecutive changed lines show one continuous bar without gaps, a triangle at the removal boundary, no tint. Screenshots in light and dark theme (`edit-light`, `edit-dark`).
  - `modes`: Source mode shows the same bars; Reading view shows none; line numbers on and off: the bar column stays next to the text and the text does not move when bars appear. Compare a note without a review with the plugin off and on, with "Readable line length" on and off and line numbers on and off: the text must not move (design.md Decision 5). If it moves, stop and report: the fallback is a new UPDATE.
  - `blocks`: the agent changes a table row, a callout line and the line of an embed: a bar beside each rendered block, layout not shifted.
  - `typing`: type inside an agent line (bar stays), add a line below it (no bar).
  - `later`: the agent edits a closed note; open it: bars. The same note in two panes: both show them.
  - `two`: two edits in two turns: bars of both; a second conversation edits the same note: bars of both.
  - `close`: Accept: bars go. Decline after a user line: the agent's lines revert, the user's line stays, no bars.
  - `created`: a note the agent created shows no bars.
  - `hover`: hover a bar: tooltip "Changed by the agent · review in the chat".
  - `command`: in a note the agent created, type a word and run "Decline agent changes in this note" at once: notice "not moved to the trash … edited", the word is in the note.
  - `rename`: rename a reviewed open note: bars stay.
  - `browser_console_messages`: no errors.
  Verify: the screenshots exist and are looked at; `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.

## Workflow follow-up

- VERIFY (`openspec-verify-change`), gate V, then ARCHIVE + draft PR into `release/1.5`.
- After the merge: the user guide and `known-gaps.md` (WRAP-UP).
