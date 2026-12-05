# Tasks: note-link-hash-accept

Known gaps: fixes none, partly fixes none, found none (update here if APPLY or VERIFY finds one).

## 1. Tests first for the touched baseline

- [ ] 1.1 Against today's code, add the missing tests of the evidence table (design.md): the source gives heading rows for `[[Projects/Alpha/Plan#ri]]`; applying "Goals" over `[[Projects/Alpha/Plan#|Plan]]` gives `[[Projects/Alpha/Plan#Goals|Plan > Goals]]`; `notes('Projects/Alpha/Plan')[0]` is `Projects/Alpha/Plan.md` with `Projects/Alpha/Plan B.md` present (Decision 6; if it fails, stop and report). Verify: `npm test` and `npm run build:release` pass, together with the existing picker key tests (`tests/chat-input.test.cjs` 136, 305, 313, 325, 342), unchanged.

## 2. Core: when `#` accepts and what it writes

- [ ] 2.1 In `src/core/notes/note-picker.ts` add `hashAcceptAt(line, caret)` (Decision 3): the range `[[`..caret and the note text, null for heading mode, the label, an empty or blank note text, and a caret with target text after it (not `]]`, `|` or the line end). Verify: new cases in `tests/note-picker.test.cjs` for `[[pla^^`, `[[pla^^]]`, `[[Projects/Alpha/Plan^^|Plan]]`, `[[^^`, `[[ ^^`, `[[pl^^an]]`, `[[Note|La^^bel]]`, `[[Note#^^`, `see [[a]] [[pl^^`; `npm test` passes.
- [ ] 2.2 Add `NotePicker.hashText(option)` (`[[link#`) and `NotePicker.hashChoice(note, shown)` (the shown row when built for the same note text, else `notes(note)[0]`, else null). Verify: tests for a matching shown row, a stale shown row (other query), no shown row, no results (null); and that `headings(option.link, '')` lists the accepted note's headings with `Work/Plan.md` and `Home/Plan.md` both present (Decision 5); `npm test` and `npm run build:release` pass.

## 3. UI: the `#` input handler

- [ ] 3.1 In `src/ui/chat/note-link-completion.ts` record each note row with its note text and option (`WeakMap`), and add `hashAccept(deps)`, an `EditorView.inputHandler` (Decision 2): guards (`'#'`, one empty selection at the caret, not composing, `completionStatus` active or pending), `hashAcceptAt` + `hashChoice` from core, one transaction (`input.complete`, `isolateHistory.of('full')`, caret after `#`, text after the caret kept), then `startCompletion`. Widen `NoteLinkPicker` and `ChatViewHost.notePicker()` with `hashText` and `hashChoice`. Verify: tests in `tests/note-link-completion.test.cjs` with a fake view over a real `EditorState` (`completionStatus`/`selectedCompletion` mocked through `loadSource`): `[[pla]]` + `#` gives `[[Projects/Alpha/Plan#]]`, caret after `#`, `startCompletion` called; a moved highlight (Home/Plan) wins; a stale row falls back to the first ranked note; status `pending` with no row shown yet (`[[plan` + `#` typed before the list appears) accepts the first note ranked for "plan" (scenario "# typed before the list appears"); status null, no results, `[[#`, mid-query, label and composing each return false and change nothing; `npm test` passes.
- [ ] 3.2 Add the handler to `noteLinkCompletion`'s extensions at `Prec.highest`. Verify: `tests/chat-input.test.cjs:136` (order) updated and passing; a whole-state test: after the accept one `undo` gives `[[pla]]` with the caret before `]]`, and `redo` the accept again; after the accept on `Inbox` the source gives null (no list); the accept writes no log line while a following heading pick writes one debug line `{ kind: 'heading' }`; `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` pass.

## 4. Docs

- [ ] 4.1 Update `docs/architecture.md`: the `note-picker.ts` entry (`hashAcceptAt`, `hashText`, `hashChoice`; the heading rule "exact path, then Obsidian's pick" holds when no list is shown) and the `note-link-completion.ts` entry (the `#` input handler at `Prec.highest`, one undo step, reopens the list). Verify: the text names each new function once; `npm test` and `npm run build:release` pass.

## 5. Manual checks (run in VERIFY)

- [ ] 5.1 In the dev Obsidian with the `obsidian-ui` MCP (AGENTS.md "Manual checks in Obsidian"; screenshots `.ui-checks/note-link-hash-accept-<step>.png`), record the steps and results here: (a) `[[pla` then `#`: the input holds `[[Folder/Note#` (with `]]` when pairing is on) and the heading list opens; pick one: `[[Folder/Note#Heading|Label > Heading]]`; (b) Down to a second note, then `#`: that note's headings; (c) a query with no results, then `#`: typed, no list; (d) `[[#`: typed; (e) a note without headings: `#` converts, no list, Backspace removes `#`; (f) Undo right after `#` restores the typed name; (g) `#` in the label of an inserted link: typed; (h) `browser_console_messages` shows no errors. Composition with an input method: "(human)" only if the dev instance cannot compose.
