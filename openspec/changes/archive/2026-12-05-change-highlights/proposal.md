# Proposal: change-highlights

## Why

Since `write-without-card`, the agent's note writes apply at once and are reviewed per note in the Changed notes block. A user who works on notes together with the agent sees which notes changed, but not where in a note: Accept means trusting text they cannot spot. A thin bar in the gutter beside the agent's lines shows the changes in place, quietly, while the user keeps working in the note. These highlights are the safety net `write-without-card` named ("the editor highlights of `change-highlights`").

This is change 3 of 3 from the draft "agent writes apply at once and are reviewed in the note", which Christoph accepted on 2026-12-05 ("Ok" to the plan and to questions A to C). `turn-review` (PR 50) and `write-without-card` (PR 51) are merged. The look and picks 1 to 7 were accepted by Christoph in the BRIEF thread on 2026-12-05 ("all as recommended").

## What Changes

- **Highlights in the editor (user-visible).** In Live Preview and Source mode, every line of a note that an open review says the agent added or changed gets a thin accent bar in the gutter; where the agent removed lines, a small marker sits at that line boundary. No background tint, no deleted-text blocks, nothing in Reading view. Theme colours, so light and dark themes both work.
- **Which lines.** The bars cover the open reviews of the note from every conversation. A note the agent created gets none. Lines the user types next to the agent's lines never get a bar; a line of the agent's that the user edits keeps its bar until the review closes. The bars follow the user's typing.
- **Where.** Every open editor of the note shows them, also an editor opened after the write, and they follow a renamed note. They go when the review is accepted or declined, or the note is deleted.
- **Hover.** A bar shows a tooltip that the agent changed the line and that the review is in the chat. The bar has no click action.
- **Decline saves first.** The command "Decline agent changes in this note" saves the note's open editors before it declines, for an edited and a created note alike, so text typed a moment before is in the file when the decline reads it. The block's Decline and Decline all save the same way (Q4, accepted by Christoph at gate P on 2026-12-05). If saving fails, nothing is declined and a notice says so.
- **Dead code goes.** `src/ui/chat/renderers/diff-view.ts` (no caller since `write-without-card`) and its test are removed, and `@codemirror/merge` is dropped from `package.json`. A later per-chunk review can bring it back.
- No new library: the line ranges reuse `node-diff3`, already bundled for Decline; the editor side uses Obsidian's own `@codemirror/view` and `@codemirror/state`.

## Out of scope

- Per-chunk Accept or Decline in the gutter, or any click action on a bar.
- Highlights or reviews that survive a restart; Reading view marks; a file-explorer dot; `rewind-note-edits`.
- A setting to hide the highlights.
- Ctrl+Z for agent writes (the known gap stays, partly fixed).
- Raising `minAppVersion`.
- Any change to the review set's behaviour, to Decline's three-way revert or to the Changed notes block beyond the save before a decline and what the highlights need to read.
- The user guide and the known-gaps register, which are updated after the merge.

## Settings and log output

- **plugin-settings:** no setting is added, renamed or removed; no migration.
- **diagnostics-logging:** new lines in `vault-tools`: debug when the highlight lines of a note are computed (path, number of marked lines and removal points, ms); error when the editor highlights fail for a note (path, the error as a detail); error when saving a note's editor before a decline fails (path, the error as a detail). No line contains note text. The review set's accept and decline lines stay as they are.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: added the editor highlights of open reviews (changed lines, removal marker, created notes none, Reading view none, every open editor, several conversations, following the user's typing, cleared when the review closes, hover tooltip), saving the note's editors before a decline, and their log lines; modified "The command "Decline agent changes in this note"" (it saves first).

## Known gaps

From the PM register (`known-gaps.md`); the register is updated after the merge.

- **Fixes (by removal):** "`src/ui/chat/renderers/diff-view.ts` has no caller: it only served the write card, and the editor actions use `inline-diff-view.ts`. `@codemirror/merge` and `style-mod` left the bundle with it …" The file, its test and the `@codemirror/merge` dependency go.
- **Fixes:** "The command "Decline agent changes in this note" (a hotkey, with the note open) on a note the agent created reads the saved file, not the editor, so text typed a moment before and not yet saved could go to the trash with the note. …" The command saves the note's editors first.
- **Partly fixes:** "Agent writes go through the vault, not through an open editor: Ctrl+Z in the editor does not undo them, and an open note just shows the new text. …" The changes are now marked in the editor; Ctrl+Z still does not undo them.
- **Partly fixes:** "`minAppVersion` 0.16.3 is older than the CodeMirror the plugin needs: the write diff (`@codemirror/merge`; … `diff-view.ts` still imports it) …" The merge diff is gone. What still needs a newer Obsidian than 0.16.3: the chat input (`@codemirror/commands`, `@codemirror/autocomplete` from Obsidian), and now the highlights' `gutter` and `editorInfoField`. `minAppVersion` is not raised here.

## Impact

- `src/core/vault-tools/highlights.ts` (new, pure), `src/core/vault-tools/review.ts` (a read of a note's highlight lines across conversations).
- `src/ui/editor/change-highlights.ts` (new: the CodeMirror state field, gutter and editor registry), `styles.css`.
- `src/main.ts`: registering the extension, refreshing editors on review changes, saving before a decline; `src/ui/chat/review-host.ts` and `src/ui/chat/chat-view.ts` (the block's save before a decline).
- Removed: `src/ui/chat/renderers/diff-view.ts`, `tests/permission-diff.test.cjs`, `@codemirror/merge` in `package.json` and `package-lock.json`. Updated: `build.js` (comment), `tests/build-externals.test.cjs`, the `./diff-view` stubs in tests that load the chat view, AGENTS.md (Externals pitfall), `docs/architecture.md`.
- Tests in `tests/` (core highlights, review set, editor extension on the real `@codemirror/state` and `view`, plugin command); the stub of the new editor module in every test that loads `main.ts`.
- No new library, no SDK or CLI change, no ADR (design.md, Q5, accepted by Christoph at gate P).
