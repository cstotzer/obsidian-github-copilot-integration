# Tasks: note-link-hash-accept

Known gaps: fixes none, partly fixes none, found none (update here if APPLY or VERIFY finds one).

## 1. Tests first for the touched baseline

- [x] 1.1 Against today's code, add the missing tests of the evidence table (design.md): the source gives heading rows for `[[Projects/Alpha/Plan#ri]]`; applying "Goals" over `[[Projects/Alpha/Plan#|Plan]]` gives `[[Projects/Alpha/Plan#Goals|Plan > Goals]]`; `notes('Projects/Alpha/Plan')[0]` is `Projects/Alpha/Plan.md` with `Projects/Alpha/Plan B.md` present (Decision 6; if it fails, stop and report). Verify: `npm test` and `npm run build:release` pass, together with the existing picker key tests (`tests/chat-input.test.cjs` 136, 305, 313, 325, 342), unchanged.

## 2. Core: when `#` accepts and what it writes

- [x] 2.1 In `src/core/notes/note-picker.ts` add `hashAcceptAt(line, caret)` (Decision 3): the range `[[`..caret and the note text, null for heading mode, the label, an empty or blank note text, and a caret with target text after it (not `]]`, `|` or the line end). Verify: new cases in `tests/note-picker.test.cjs` for `[[pla^^`, `[[pla^^]]`, `[[Projects/Alpha/Plan^^|Plan]]`, `[[^^`, `[[ ^^`, `[[pl^^an]]`, `[[Note|La^^bel]]`, `[[Note#^^`, `see [[a]] [[pl^^`; `npm test` passes.
- [x] 2.2 Add `NotePicker.hashText(option)` (`[[link#`) and `NotePicker.hashChoice(note, shown)` (the shown row when built for the same note text, else `notes(note)[0]`, else null). Verify: tests for a matching shown row, a stale shown row (other query), no shown row, no results (null); and that `headings(option.link, '')` lists the accepted note's headings with `Work/Plan.md` and `Home/Plan.md` both present (Decision 5); `npm test` and `npm run build:release` pass.

## 3. UI: the `#` input handler

- [x] 3.1 In `src/ui/chat/note-link-completion.ts` record each note row with its note text and option (`WeakMap`), and add `hashAccept(deps)`, an `EditorView.inputHandler` (Decision 2): guards (`'#'`, one empty selection at the caret, not composing, `completionStatus` active or pending), `hashAcceptAt` + `hashChoice` from core, one transaction (`input.complete`, `isolateHistory.of('full')`, caret after `#`, text after the caret kept), then `startCompletion`. Widen `NoteLinkPicker` and `ChatViewHost.notePicker()` with `hashText` and `hashChoice`. Verify: tests in `tests/note-link-completion.test.cjs` with a fake view over a real `EditorState` (`completionStatus`/`selectedCompletion` mocked through `loadSource`): `[[pla]]` + `#` gives `[[Projects/Alpha/Plan#]]`, caret after `#`, `startCompletion` called; a moved highlight (Home/Plan) wins; a stale row falls back to the first ranked note; status `pending` with no row shown yet (`[[plan` + `#` typed before the list appears) accepts the first note ranked for "plan" (scenario "# typed before the list appears"); status null, no results, `[[#`, mid-query, label and composing each return false and change nothing; `npm test` passes.
- [x] 3.2 Add the handler to `noteLinkCompletion`'s extensions at `Prec.highest`. Verify: `tests/chat-input.test.cjs:136` (order) updated and passing; a whole-state test: after the accept one `undo` gives `[[pla]]` with the caret before `]]`, and `redo` the accept again; after the accept on `Inbox` the source gives null (no list); the accept writes no log line while a following heading pick writes one debug line `{ kind: 'heading' }`; `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` pass.

## 4. Docs

- [x] 4.1 Update `docs/architecture.md`: the `note-picker.ts` entry (`hashAcceptAt`, `hashText`, `hashChoice`; the heading rule "exact path, then Obsidian's pick" holds when no list is shown) and the `note-link-completion.ts` entry (the `#` input handler at `Prec.highest`, one undo step, reopens the list). Verify: the text names each new function once; `npm test` and `npm run build:release` pass.

## 5. Manual checks (run in VERIFY)

- [x] 5.1 In the dev Obsidian with the `obsidian-ui` MCP (AGENTS.md "Manual checks in Obsidian"; screenshots `.ui-checks/note-link-hash-accept-<step>.png`), record the steps and results here: (a) `[[pla` then `#`: the input holds `[[Folder/Note#` (with `]]` when pairing is on) and the heading list opens; pick one: `[[Folder/Note#Heading|Label > Heading]]`; (b) Down to a second note, then `#`: that note's headings; (c) a query with no results, then `#`: typed, no list; (d) `[[#`: typed; (e) a note without headings: `#` converts, no list, Backspace removes `#`; (f) Undo right after `#` restores the typed name; (g) `#` in the label of an inserted link: typed; (h) `browser_console_messages` shows no errors. Composition with an input method: "(human)" only if the dev instance cannot compose.

  **Done in VERIFY-1 (2026-12-05, head f6c4420).** How: `npm run dev:obsidian -- start`, `npm run build`, `npm run dev:obsidian -- reload`; chat opened with the `copilot-agents:open-copilot-chat` command; typing with `browser_type` (`slowly`, i.e. one key event per character, no delay) and `browser_press_key` into the chat input; the input's text, the caret and the picker rows read with a read-only `browser_evaluate` probe (`.cm-content` text, `window.getSelection()`, `.cm-tooltip-autocomplete li` with `aria-selected`). Dev vault `data-engineering-wiki-main`, "Auto pair brackets" on, existing notes only (no scratch notes; no note changed, checked with `find -mmin`); input cleared afterwards, nothing sent. Results:
  - (a) `[[prefe` lists "Prefect" highlighted; `#` gives `[[Tools/Workflow Orchestrators/Prefect#]]`, caret after `#`, list "Prefect Advantages", "Prefect Disadvantages", …; Down + Enter gives `[[Tools/Workflow Orchestrators/Prefect#Prefect Disadvantages|Prefect > Prefect Disadvantages]]`. Pass. `.ui-checks/note-link-hash-accept-a-accept.png`, `-a-heading-pick.png`.
  - (b) `[[plan` lists Plan, VT/Plan, Archive/Plan, Projects/Plan; Down to VT/Plan, `#` gives `[[VT/Plan#]]` and the list shows VT/Plan's heading "Plan". Pass. `-b-moved-highlight.png`.
  - (c) `[[zzqx#` gives `[[zzqx#]]`, no list. Pass. `-c-no-results.png`.
  - (d) `[[#` gives `[[#]]`, no list. Pass. `-d-empty-query.png`.
  - (e) `[[nl-lat` lists "nl-later" (no headings); `#` gives `[[nl-later#]]`, no list; Backspace gives `[[nl-later]]`. Pass. `-e-no-headings.png`.
  - (f) Cmd+Z right after the (b) accept gives `[[plan]]`, caret before `]]`. Pass. `-f-undo.png`.
  - (g) caret moved into the label of the (a) link, `#` gives `…|Prefect > Prefect Disadvantage#s]]`. Pass. `-g-label.png`.
  - Fast-typed (`[[dagster#` in one burst, no delay): `[[Tools/Workflow Orchestrators/Dagster#]]` with its heading list. Pass. `-fast-typed.png`.
  - Existing keys: Down/Up move the highlight; Tab picks a heading; Escape closes an open list and keeps focus in the input, a following `#` is typed (`[[prefe#]]`, picker closed, Decision 1); Enter picks a note row (`[[Tools/Workflow Orchestrators/Prefect|Prefect]]`) without sending. Pass. `-escape-then-hash.png`, `-enter-pick.png`.
  - (h) `browser_console_messages` (error, all): 0 errors, 0 warnings. Pass.
  - Composition with an input method: (human). The dev instance is driven by Playwright key events, which cannot start an IME composition; the guard is covered by the unit test `tests/note-link-completion.test.cjs:322`.

