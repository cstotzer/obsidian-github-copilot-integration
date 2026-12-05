# Design: change-highlights

## Context

Today (`release/1.5` at `6c13214`):

- **Reviews** live in core: `ReviewSet` (`src/core/vault-tools/review.ts`) keeps one open review per note and conversation, with the note's `baseline` (null for a created note) and its `parts`, each with the write's `before` and `after` (`review.ts:25-46`). It emits `changed` with a conversation id when a review opens, gets a part, moves or closes (`review.ts:99`, `:226`, `:259`). `reviewsOf(path)` lists a note's reviews across conversations (`review.ts:149`).
- **Three-way on lines** is pure in `src/core/vault-tools/three-way.ts` on `node-diff3` `diffIndices`: `revertWrite`, `changeCount`, `firstChangeLine` (`three-way.ts:70`, `:95`, `:105`). `firstChangeLine` maps a line of the agent's text into the user's text through `mapBoundary` (`three-way.ts:42`).
- **Editor extensions:** `main.ts:269-271` registers `spinnerPlugin`, `requestPositionTracker` and `inlineDiffField` with `registerEditorExtension`. `src/ui/editor/inline-diff-view.ts` is the plugin's `StateField` + `StateEffect` pattern. Nothing in the plugin draws in the gutter yet.
- **Agent writes** go through the vault (`vault.process`, `createIfAbsent`), not through an editor. An open editor gets the new text from Obsidian's own file sync; the review set learns of the write from the journal (`review.ts:119`). Which of the two comes first is not specified.
- **The command** `declineActiveNote()` (`main.ts:698-715`) declines without saving the editor. A created note's decline compares the saved file with the agent's text (`review.ts:327-336`, `src/adapters/obsidian/vault.ts:155-162`), so unsaved typing is not seen (known gap). The block's Decline button takes focus from the editor first.
- **Dead code:** `src/ui/chat/renderers/diff-view.ts` has no caller since `write-without-card`; esbuild leaves it and `@codemirror/merge` out of the bundle (`dist/main.js` 710,444 bytes). `package.json:21` still lists `@codemirror/merge`.

## Goals / Non-Goals

**Goals**

- Mark the agent's lines of every open review in every Live Preview and Source editor of the note, quietly, with a removal marker where lines went.
- Work out the lines in core, reuse `three-way.ts`, never mark a line the user added.
- Save the note's editors before a decline.
- Remove `diff-view.ts` and `@codemirror/merge`.

**Non-Goals**

- Any change to how reviews open, grow, move or close, or to Decline's revert.
- Marking characters inside a line; marks in Reading view; marks after a restart.
- A per-chunk Accept or Decline.

## Decisions

### Decision 0 (Accepted). What Christoph accepted

Christoph, 2026-12-05, drafts/agent-write-review.md (point 5, "Ok"): a thin accent bar in the gutter on lines with agent chunks; a small marker where the agent removed lines; no background tint; no deleted-text blocks; theme variables; Live Preview and Source mode, not Reading view; a created note gets no highlight; the chunks are mapped through the user's typing, so the user's own edits are never marked as the agent's; applies when a note is opened later and to every open editor of it; cleared on accept and decline.

Christoph, 2026-12-05, BRIEF thread 17:47Z, "all as recommended":

1. Chunks by line, with `node-diff3`; not `@codemirror/merge` `diff`.
2. Remove `src/ui/chat/renderers/diff-view.ts` and drop `@codemirror/merge` from `package.json`.
3. Lines the user edits inside an agent chunk keep their bar until accept or decline; lines the user adds never get one.
4. A note with open reviews from several conversations shows the bars of all of them (`reviewsOf(path)`).
5. No setting to hide the highlights.
6. A hover tooltip on the bar; no click action.
7. The command "Decline agent changes in this note" saves the open editor first, for edited and created notes alike.

Christoph, 2026-12-05, gate P (18:29Z, "go" to the review's recommendations; question at 18:28Z):

8. Q1: an own CodeMirror gutter column, not a line class (Decision 3).
9. Q2: the removal marker is a gutter marker on the line below the removal; at the end of the note, at the bottom edge of the last line (`is-end`) (Decision 3).
10. Q3: marks are mapped through the user's typing and worked out again on a review change (`refresh()`), on a new file in the editor and on a doc change without a `userEvent` (Decision 3).
11. Q4: `MarkdownView.save()` on every view of the note before a decline, for the command and for the block's Decline and Decline all (Decision 6, task 4.2).
12. Q5: no ADR (Decision 8).
13. F3: the gutter column is in every Markdown editor, also of a note without a review, on the condition that the text does not move compared with the plugin off (Decision 5).

Christoph, 2026-12-05 (after VERIFY-1, 19:27Z, "go with a"):

14. V1: keep the own gutter (Q1) and fix the text shift with line numbers off in CSS: a `.cm-gutters` that holds only this column gets `margin-inline-end: -6px` and the column `transform: translateX(-8px)` (Decision 5). Q1's alternative (a line class with a CSS bar) is not taken.

Christoph, 2026-12-05 (after VERIFY-2, 19:47Z, "go UPDATE-3"):

15. V4: with line numbers on, the column drops the shift and cancels its own width: `.cm-gutters:not(:has(> .copilot-agent-gutter:only-child)) > .copilot-agent-gutter` gets `transform: none` and `margin-inline-end: -6px` (Decision 5). The own gutter (Q1) and the line-numbers-off rule stay unchanged.

Decisions 3, 6 and 8 are Accepted (accepted by Christoph on 2026-12-05, gate P); Decision 5 is Accepted for the column's place, the no-shift condition and the margin rule (after VERIFY-1) and the line-numbers-on rule (after VERIFY-2). The rest of Decisions 1 to 8 is Proposed unless it only restates these.

### Decision 1 (Proposed). The marked lines are worked out in core, part by part

New `src/core/vault-tools/highlights.ts`, pure, imports only `node-diff3` helpers from `three-way.ts` (which exports `lines`, `hunksOf` and `mapBoundary` for it):

```ts
export interface Highlights {
  /** 0-based lines of `current` the agent added or changed, ascending, no duplicates. */
  lines: number[];
  /** 0-based lines of `current` above which the agent removed lines; `current`'s line count for a removal at the end. */
  removals: number[];
}
export function highlightLines(parts: readonly { before: string | null; after: string }[], current: string): Highlights;
```

For each part with a `before` (a created note's first part has none and marks nothing):

1. The agent's hunks: `diffIndices(lines(before), lines(after))`, in `after`'s lines.
2. The user's hunks since that part: `hunksOf(lines(after), lines(current))`. They also hold later parts' changes, which are marked by those parts.
3. A hunk with lines in `after` marks the lines of `current` that lie in its span and are common to `after` and `current`. Where a user hunk replaces lines inside the span, the first `min(replaced lines inside the span, lines the user put there)` lines of the user's text stay marked (pick 3: an edited agent line keeps its bar); the remaining lines of that user hunk are lines the user added and are not marked.
4. A hunk with no lines in `after` (a pure removal) adds a removal point at `mapBoundary(user, start, true)`, as `firstChangeLine` places a boundary. A replacement (lines removed and others put in) gets bars only, no removal marker.

The result is the union over the parts, clamped to `current`'s lines. Part by part, not baseline against the last `after`: a user edit between two agent writes is in the later part's `before`, so it never counts as the agent's (Decision 6 of turn-review).

**Agreement with `firstChange`.** `firstChange` (`review.ts:156`) stays as it is: it diffs the baseline against the last `after`. In the usual case its line is the first marked line or removal point. They differ only when a later part undid an earlier part's change: that line keeps a bar (the agent touched it) but is not a first change. Accepted as is; the Changed notes block keeps opening at `firstChange`.

Alternative: `@codemirror/merge` `diff`/`presentableDiff` in the editor (character ranges). Not picked (pick 1): the bars would not match what Decline reverts, and the dependency goes.

### Decision 2 (Proposed). The review set answers per note, across conversations, and logs it

New `ReviewSet.highlightsOf(path, current): Highlights` collects every open review of `path` (all conversations, pick 4), skips a review whose `created` is true (also its later parts), runs `highlightLines` over each review's parts and merges the results. It logs one `vault-tools` debug line per call: `Review highlights computed: <path> (<n> lines, <m> removals, <ms> ms)`. It never throws: a failure logs the error line of Decision 4 and returns no highlights. No path → `{ lines: [], removals: [] }`, no log line.

### Decision 3 (Accepted; Q1, Q2, Q3). The editor extension

Q1, Q2 and Q3 accepted by Christoph on 2026-12-05 (gate P); Q1 confirmed by Christoph on 2026-12-05 (after VERIFY-1, option a).

New `src/ui/editor/change-highlights.ts` exports `changeHighlights(host: HighlightHost): { extension: Extension; refresh(): void }`. `main.ts` registers `extension` with `registerEditorExtension` and calls `refresh()` from `reviews.subscribe`. `HighlightHost` is `{ highlightsOf(path, text): Highlights; log: Log }`, so the module does not import `ReviewSet` or `main.ts`.

Parts of the extension:

- **State field** `agentLinesField: StateField<RangeSet<GutterMarker>>`, fed by the effect `setAgentLines` (a fresh set built from `Highlights` against the state's doc). On every transaction it maps the set through `tr.changes`. A bar marker sits at the start of its line; a removal marker at the start of the line below the removal, or at the start of the last line with an `is-end` class when the removal was at the end.
- **Markers** are two `GutterMarker` subclasses, each a shared instance (`eq` by class). Their `startSide` is positive, so text inserted at a line's start (Enter at the start of an agent line) pushes the marker down with the agent's text and leaves the new empty line unmarked. Pressing Enter inside an agent line leaves the bar on the first half; the second half is a new line without a bar (pick 3).
- **Gutter (Q1):** its own `gutter({ class: 'copilot-agent-gutter', markers: (view) => view.state.field(agentLinesField) })`. Picked over a line decoration that draws the bar with CSS (`::before` on `.cm-line`), because Live Preview replaces tables, callouts and embeds with block widgets: a line decoration on the replaced lines is not drawn, while the gutter has an element beside every block, including a widget. A gutter also stays clear of Live Preview's hidden syntax and of folding (a folded range shows one gutter element). It shows whether Obsidian's line numbers are on or off. Its width and the margin rules are fixed in CSS (Decision 5), so a note shows no shift, neither when the first bar appears nor compared with the plugin off.
- **Blocks (found in VERIFY-1, V3; task 7.2):** CodeMirror's gutter shows a marker only at a block's start, and Live Preview draws a whole table, callout or embed as one block, so a mark on a later line of the block (a table row) is not drawn by the markers alone. The gutter's `lineMarker` therefore shows a bar, or else a removal marker, for a line block that holds one of the marks after its first line (the marks at its start are the gutter's own), and its `widgetMarker` does the same for a block widget over the widget's whole range. Obsidian's CodeMirror draws some block widgets as a line and then asks `widgetMarker` for them too; a widget already drawn as a line gets no second marker. One marker per block: a bar wins, and inside a block that has a bar no removal marker is drawn. Risk: Obsidian's styling of `.cm-gutters` with "Readable line length" (see Risks).
- **Removal marker (Q2):** a gutter marker on the line below the removal, drawn at the top edge of that line's gutter cell; at the end of the note, on the last line, drawn at its bottom edge (`is-end`). Picked over a zero-width widget at the line boundary, which sits in the text, can move the caret and would be hidden by Live Preview's block widgets.
- **Which file an editor shows:** `state.field(editorInfoField, false)?.file?.path` (Obsidian's documented field). An editor without a file (a canvas card without a note) gets no marks.
- **Live editors:** a `ViewPlugin` adds its `EditorView` to the module's set on construction and removes it on `destroy`. `refresh()` goes through that set. No `workspace` walk and no `editor.cm` cast.
- **When the lines are worked out again (Q3):** the plugin computes from `host.highlightsOf(path, view.state.doc.toString())` and dispatches `setAgentLines`:
  1. on `refresh()` (a review opened, got a part, moved or closed; any conversation);
  2. when the editor starts or shows another file (the `ViewPlugin` compares the path with the last one it saw);
  3. after a transaction that changes the doc and carries no `userEvent` annotation: Obsidian loading the note;
  4. on the editor's next doc change after `refresh()`, whatever its `userEvent` (task 7.1). VERIFY-1 found that Obsidian puts a vault write into an open editor with `userEvent: 'set'`, after the review event, so marks worked out on the old text would be mapped through the write and lost; working them out again on that change puts them on the new text.

  Typing, paste, undo and redo carry a `userEvent`; outside step 4 they are only mapped (step "State field"). A recompute never marks a line the user added (Decision 1, step 3), so a recompute after the user typed keeps pick 3, except for the case under Risks. The dispatch from steps 2 to 4 runs in a microtask, because a `ViewPlugin.update` must not dispatch.
- **Rename:** the review set moves the review and emits `changed` (`review.ts:226`); the editor's file path is already the new one, so `refresh()` finds the review.
- **Reading view** is not a CodeMirror editor: no marks there, nothing to do.

### Decision 4 (Proposed). Failures in the editor

Each recompute runs in `try`/`catch`. A failure logs `vault-tools` error `Editor highlights failed: <path>` with the error as a detail, clears that editor's marks and does not rethrow, so typing keeps working. One line per path and failure kind per editor, so a failing note does not flood the log on every non-user transaction.

### Decision 5 (Proposed; the column's place and the no-shift condition Accepted, F3). Look

In `styles.css`, with theme variables only:

| Class | Look |
| --- | --- |
| `.copilot-agent-gutter` | The gutter column: `width: 6px`, no padding, no border, transparent background |
| `.cm-gutters:has(> .copilot-agent-gutter:only-child)` | Line numbers off, where the column is the only gutter: `margin-inline-end: -6px` on `.cm-gutters` (Obsidian gives it 24px), and the column gets `transform: translateX(-8px)`. The text sits where it sits with the plugin off and the bar 2px left of the text (values measured in VERIFY-1; accepted by Christoph on 2026-12-05, after VERIFY-1). The selector (`:has` with `:only-child`) is Proposed: it matches only while no other gutter is there, so the column's `translateX(-8px)` takes effect only while the column is the only gutter |
| `.cm-gutters:not(:has(> .copilot-agent-gutter:only-child)) > .copilot-agent-gutter` | Line numbers on, where other gutters are there: the column gets `transform: none` and `margin-inline-end: -6px`, cancelling its own width, so the text sits where it sits with the plugin off (values measured in VERIFY-2; accepted by Christoph on 2026-12-05, after VERIFY-2) |
| `.copilot-agent-line` | The bar: `width: 3px`, the full height of its line's gutter cell, `background-color: var(--color-accent)`, `opacity: 0.7`, no rounding, left-aligned in the column |
| `.copilot-agent-removed` | The removal marker: a right-pointing triangle, 5px high, `var(--color-accent)` (CSS borders), at the top edge of the cell |
| `.copilot-agent-removed.is-end` | Same, at the bottom edge |

**Consecutive lines (F4, Christoph's question at 18:28Z).** The bar fills the full height of its line's gutter cell, with no rounding and no gap, so consecutive agent lines show one continuous bar; a wrapped line shows one tall bar.

**Where the column sits (F3, accepted by Christoph on 2026-12-05, gate P; corrected after VERIFY-1 and after VERIFY-2, both accepted by Christoph on 2026-12-05).** The column is part of every Markdown editor's gutters, also of a note without a review, so nothing jumps when the first bar appears. As VERIFY-1 and VERIFY-2 measured it:

- Line numbers off (Obsidian's default): the column is the only gutter. Without a rule, Obsidian's `margin-inline-end: 24px` on `.cm-gutters` moves the text 30px right; with the margin rule in the table above the text does not move and the bar sits just left of the text.
- Line numbers on: the column sits left of the line numbers. Without a rule, the column's 6px move the text 6px right (VERIFY-2; VERIFY-1's "no shift" was a wrong measurement); with the line-numbers-on rule in the table above the text does not move, and the bar sits at the left edge of the gutter, over the empty space left of the line numbers.

Condition: compared with the plugin off, the text does not move, with "Readable line length" on and off and with line numbers on and off (task 6.1 `modes`).

A line with both a bar and a removal marker above it shows both, except inside a Live Preview block (a table, callout or embed), which shows one marker: the bar (Decision 3, Blocks). Nothing is drawn over tables, callouts or embeds beyond the gutter. A mock of this look (bars beside changed lines, a small accent triangle at the line boundary where lines were removed) was shown to Christoph in the BRIEF thread.

**Tooltip (pick 6):** each marker's element has `aria-label`, which Obsidian shows as a tooltip, and `data-tooltip-position="right"`:

- bar: `Changed by the agent · review in the chat`
- removal marker: `Lines removed by the agent · review in the chat`

No click handler; the gutter element's default behaviour is unchanged.

### Decision 6 (Accepted; Q4). Saving before a decline

Accepted by Christoph on 2026-12-05 (gate P), with the block's buttons and task 4.2.

New `saveOpenEditors(path): Promise<void>` in `main.ts`: for each leaf of `workspace.getLeavesOfType('markdown')` whose `view.file?.path === path`, `await view.save()` (`MarkdownView.save`, public API). It rejects with the first error.

- **The command** (pick 7): `declineActiveNote()` calls it after it found the review and before `reviews.decline(…)`. On a rejection it logs `vault-tools` error `Save before decline failed: <path>` with the error, shows the notice `Could not save <Note> before declining. Nothing was declined.` (the note as a link, like the other review notices) and returns.
- **The block's Decline and Decline all:** the same call through a new `ReviewHostDeps.save(path)` that `chat-view.ts` wires to `saveOpenEditors`. Decline all saves each note just before its decline. Today the button relies on the editor losing focus, which is not a documented save, and the cost is one call. The ADDED requirement "A decline first saves text typed in the note" covers every decline.
- **Tests:** `tests/plugin-load.test.cjs` gives the fake workspace leaves with a recording `save`: the save runs before the vault's `transform` or `trashIfUnchanged`; a created note whose editor text (applied to the fake vault by `save`) differs from the agent's is refused "note edited" and not trashed; a rejecting `save` logs the error, shows the notice, declines nothing and leaves the review open. `tests/changed-notes.test.cjs` (where `reviewHostFor` is tested) for the button path.

### Decision 7 (Accepted, pick 2). `diff-view.ts` and `@codemirror/merge` go

Remove `src/ui/chat/renderers/diff-view.ts`, `tests/permission-diff.test.cjs`, the `'./diff-view'` stubs in `tests/model-catalog.test.cjs`, `tests/plugin-data.test.cjs` and `tests/chat-turns.test.cjs`, and `@codemirror/merge` from `package.json` (`npm uninstall @codemirror/merge`, which updates `package-lock.json`; `style-mod` stays in the lock as a dependency of `@codemirror/view`). Update the `EXTERNALS` comment in `build.js:94-99`, the header and comments of `tests/build-externals.test.cjs`, the Externals pitfall in AGENTS.md and the `diff-view.ts` and build lines in `docs/architecture.md`. ADR 0030 and 0036 mention `@codemirror/merge` as history and stay as they are.

### Decision 8 (Accepted; Q5). No ADR

Accepted by Christoph on 2026-12-05 (gate P).

The extension is one module in `src/ui/editor/` fed by one core function. It constrains no other capability: a later per-chunk review can replace the gutter or add `@codemirror/merge` again without changing the review set. The decisions stay in this design.md.

## Libraries considered

| Need | Considered | Pick |
| --- | --- | --- |
| Agent lines in the current text | `node-diff3` 4.0.0 (already bundled, `three-way.ts`); `@codemirror/merge` `diff`/`presentableDiff` | `node-diff3` (pick 1): bars match what Decline reverts, no growth |
| Show changes in the editor | `@codemirror/merge` `unifiedMergeView`; own `gutter` + `GutterMarker` + `RangeSet` from `@codemirror/view` and `@codemirror/state` | Own gutter on Obsidian's instances (externals). `unifiedMergeView` is too strong (ADR 0036) and is removed from `package.json` |
| Which file an editor shows | `editorInfoField` (obsidian); `workspace` walk with `editor.cm` | `editorInfoField`, documented |

No new library. `dist/main.js` should stay near 710,444 bytes (the new code is small; `@codemirror/merge` was already out of the bundle). APPLY reports the size.

## Log points

| Source | Level | What | Redaction | Test |
| --- | --- | --- | --- | --- |
| `vault-tools` | debug | `Review highlights computed: <path> (<n> lines, <m> removals, <ms> ms)`, once per `highlightsOf` call with an open review | Path and counts only, no note text | `tests/review-set.test.cjs` with the recording log |
| `vault-tools` | error | `Editor highlights failed: <path>`, the error as a detail | Path only | `tests/change-highlights.test.cjs`, a host whose `highlightsOf` throws |
| `vault-tools` | error | `Save before decline failed: <path>`, the error as a detail; nothing declined | Path only | `tests/plugin-load.test.cjs`, a rejecting `save` |

The review set's accept and decline lines (`review.ts:173`, `:288`, `:297`) are unchanged.

## Evidence table

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| The command "Decline agent changes in this note" (edited note) | `src/main.ts:698-715` | `src/main.ts` `declineActiveNote` + `saveOpenEditors` | `tests/plugin-load.test.cjs` "the command: …" (exists); task 1.1 pins the revert of an edited note; task 4.1 adds the save order |
| Decline of a note the agent created (command) | `src/core/vault-tools/review.ts:327-336`, `src/adapters/obsidian/vault.ts:155-162` | unchanged; the command saves first | task 1.1: created note with nothing typed is trashed (today's correct behaviour); task 4.1 adds the typed-but-unsaved case (refused "note edited", the word stays) |
| A note in the block opens at its first change (`firstChange`) | `src/core/vault-tools/review.ts:156-165`, `src/ui/chat/review-host.ts:59-68` | unchanged | `tests/review-set.test.cjs` (task 1.1 checks a case with two parts and a user line) |
| Build externals | `build.js:94-110`, `tests/build-externals.test.cjs:14-32` | same list; comments without `@codemirror/merge` | `tests/build-externals.test.cjs` |
| A review follows a renamed note | `src/main.ts:259`, `review.ts:210-227` | unchanged; editors refresh on `changed` | `tests/change-highlights.test.cjs` refresh after a rename |
| New: The editor marks the lines of an open review | — | `src/core/vault-tools/highlights.ts`, `src/ui/editor/change-highlights.ts`, `styles.css` | `tests/review-highlights.test.cjs` (changed line, added block), `tests/change-highlights.test.cjs` (markers at line starts) |
| New: The editor marks where the agent removed lines | — | `highlights.ts` removal points; `change-highlights.ts` removal marker, `is-end` | `tests/review-highlights.test.cjs` (removal in the middle and at the end, replacement), `tests/change-highlights.test.cjs` (end removal with `is-end`) |
| New: A note the agent created gets no marks | — | `highlights.ts` (`before: null`), `review.ts` `highlightsOf` skips created reviews | `tests/review-highlights.test.cjs`, `tests/review-set.test.cjs` (a created note) |
| New: The marks follow the user's typing | — | `highlights.ts` step 3; `agentLinesField` maps through changes; recompute on non-user changes | `tests/review-highlights.test.cjs` (user lines, edited agent line, two parts), `tests/change-highlights.test.cjs` (typing, Enter, paste, non-user transaction) |
| New: Every editor of the note shows the marks | — | `change-highlights.ts` `ViewPlugin` registry, `refresh()`, `editorInfoField` | `tests/change-highlights.test.cjs` (two editors, other note, no file, path change) |
| New: The marks cover every conversation's review of the note | — | `review.ts` `highlightsOf` over `reviewsOf(path)` | `tests/review-set.test.cjs` (two conversations) |
| New: The marks go when the review closes | — | `main.ts` `reviews.subscribe` → `refresh()` | `tests/plugin-load.test.cjs` (an agent write calls `refresh`), `tests/review-set.test.cjs`, `tests/change-highlights.test.cjs` (a new `setAgentLines` replaces the set) |
| New: A mark explains itself on hover | — | `change-highlights.ts` markers' `aria-label`, no click handler | `tests/change-highlights.test.cjs` (markers carry the tooltip attributes) |
| New: A decline first saves text typed in the note | — | `main.ts` `saveOpenEditors`; `ReviewHostDeps.save` in `review-host.ts`, wired in `chat-view.ts` | `tests/plugin-load.test.cjs` (command), `tests/changed-notes.test.cjs` (Decline, Decline all) |
| New: Highlights are logged without note content | — | `review.ts` debug line; `change-highlights.ts` and `main.ts` error lines | `tests/review-set.test.cjs`, `tests/change-highlights.test.cjs`, `tests/plugin-load.test.cjs` (Log points) |

Covered only by the VERIFY UI checks (task 6.1): Reading view shows no marks; Source mode shows the bars; a table changed by the agent shows a bar beside the rendered table without layout shift; the hover tooltip as Obsidian shows it; two panes of one note; the bars after a rename as shown in the editor; consecutive agent lines show one continuous bar; the gutter column does not move the text compared with the plugin off, line numbers on and off (Decision 5, the margin rules).

## Architecture

- `src/core/vault-tools/highlights.ts` (core: no CodeMirror, no Obsidian); `three-way.ts` exports its helpers.
- `src/ui/editor/change-highlights.ts` imports `@codemirror/state`, `@codemirror/view` and `obsidian` (`editorInfoField`) and the core `Highlights` type. Tests that load `main.ts` stub it (`'./ui/editor/change-highlights'`), as AGENTS.md (Tests) asks.
- `main.ts` wires it: register, subscribe, save before decline.
- `docs/architecture.md` gets the two files.

## Risks / Trade-offs

- [Obsidian's gutter layout differs from plain CodeMirror] → VERIFY-1 found it: with line numbers off the column is the only gutter, and Obsidian's `margin-inline-end: 24px` on `.cm-gutters` moved the text 30px right ("Readable line length" on and off). Fixed in CSS with the margin rule of Decision 5 (option a, accepted by Christoph on 2026-12-05, after VERIFY-1). VERIFY-2 found that with line numbers on the column's 6px still moved the text 6px right; fixed with the line-numbers-on rule of Decision 5 (`transform: none`, `margin-inline-end: -6px` on the column when other gutters are there; accepted by Christoph on 2026-12-05, after VERIFY-2). The rule depends on Obsidian's gutter styling; if that changes, the VERIFY UI check (task 6.1 `modes`) is what catches it.
- [Obsidian puts a vault write into the open editor after the review event] → VERIFY-1 found it does, with `userEvent: 'set'`, so step 3 of Decision 3 did not fire and the marks were mapped through the write and lost. Fixed by step 4 of Decision 3 (task 7.1): after `refresh()`, the editor works the marks out again on its next doc change.
- [A user line inside an agent chunk, typed between two agent writes, can get a bar at the next recompute when it replaced agent lines one for one] → step 3 of Decision 1 cannot tell an edited line from a new one inside a replaced span; it errs towards the agent's bar only up to the number of agent lines replaced. Rare; accepted.
- [A note with many parts and many open editors recomputes on every review event of any note] → `refresh()` skips editors whose file has no open review and no marks; a diff of a long note takes milliseconds (the debug line shows it).
- [A line the agent changed and a later part changed back keeps its bar, while `firstChange` does not count it] → accepted (Decision 1).
- [The save before decline writes the editor's text, which may start Obsidian Sync earlier than its own debounce] → the same text would be saved two seconds later anyway.

## Migration Plan

No stored setting changes, no migration (ADR 0013). Highlights exist only in memory, like reviews. Rollback: revert the branch.

## Open Questions

None. Q1 to Q5 were accepted by Christoph on 2026-12-05 (gate P): Q1 own gutter (Decision 3), Q2 gutter marker on the line below (Decision 3), Q3 map on typing, recompute on review events, a new file and non-user doc changes (Decision 3), Q4 `MarkdownView.save()` on the note's views, also for the block's buttons (Decision 6), Q5 no ADR (Decision 8).
