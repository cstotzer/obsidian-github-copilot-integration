# Design: note-link-hash-accept

## Context

See proposal.md for why. Today (`release/1.5` at `382a66e`):

- `linkQueryAt(line, caret)` (`src/core/notes/note-picker.ts:29`) reads the open `[[` link: replace range `from`..`to` (`to` after a `]]` that follows the caret), the note text before the first `#`, and the heading query after it. A `|` before the caret means the label: null.
- `NotePicker.headings(noteText, query)` (`note-picker.ts:150`) resolves the note text through `noteFor` (`note-picker.ts:181`): an exact path (`pathsIgnoringCase`, one match), else `resolveLink` when it names a Markdown note; then the scope check. note-link-input's Decision 4 says "The first fuzzy match is not used". The requirement's "the note named before it" means this rule: its full path, else Obsidian's pick.
- `noteLinkSource` (`src/ui/chat/note-link-completion.ts:54`) turns rows into completions; a pick is one `input.complete` transaction with `pickedCompletion` and one debug line `{ kind }`. `noteLinkCompletion` (`note-link-completion.ts:119`) is `autocompletion({ override, activateOnTyping, defaultKeymap: false, … })` plus the picker's keymap at `Prec.highest`, placed before the chat's keymap in `chatInputExtensions` (`src/ui/chat/chat-input.ts:79-80`).
- `@codemirror/autocomplete` 6.20.4: a selection change that is not typing resets every source (`dist/index.js:959`), so moving the caret closes the picker; the source runs `activateOnTypingDelay` (100 ms) after typing; `completionStatus(state)` is `'pending'` while a source is running, `'active'` while a result is open, else null; `selectedCompletion(state)` is the highlighted row (no `interactionDelay` check; only `acceptCompletion` and `moveCompletionSelection` check the 75 ms `interactionDelay`).

## Goals / Non-Goals

**Goals:** a `#` typed at the end of the typed name, while the picker lists, or is about to list, notes, accepts the highlighted note and opens its headings, as one undo step; core decides, UI only reads the editor and dispatches.

**Non-Goals:** any change to how notes or headings are ranked, to `headings()`, to the picker's keys, or to what a pick inserts. No other key accepts a row.

## Decisions

### Decision 1 (Accepted). The eight behaviour picks

Christoph, BRIEF thread 2026-12-05, picks 1 to 8 ("all as recommended"):

1. **What `#` accepts:** the highlighted row, whenever the list shows notes. A highlight moved to "Home/Plan" wins even if the typed name resolves to Work/Plan.
2. **No row highlighted, or no results:** `#` is typed as text and today's rule applies (exact path, then Obsidian's link resolution).
3. **Empty query `[[#`:** unchanged; `#` is typed (the list of the first 20 notes by path chooses nothing).
4. **Insert:** `[[Folder/Note#` (the note's full path without `.md`, i.e. its `link`), caret after `#`; a `]]` already after the caret stays. The heading list opens at once; a heading pick inserts `[[Folder/Note#Heading|Label > Heading]]` as today.
5. **Note without headings:** the same insert, no list. Backspace removes the `#`.
6. **`#` mid-query** (target text after the caret) **or in the label after `|`:** typed as text.
7. **Undo:** one Undo restores the text before the `#` (e.g. `[[pla]]`, caret before `]]`).
8. **Logging:** no new log line (see Log points).

This supersedes, for the case where the picker lists, or is about to list, notes (Decision 2), note-link-input's Decision 4 sentence "The first fuzzy match is not used: `#` after a typed partial name would otherwise list a note the user did not name" (`openspec/changes/archive/2026-12-05-note-link-input/design.md`). The highlighted row is the note the user chose. With the picker closed (`completionStatus` null), Decision 4 holds unchanged.

### Decision 2 (Q1, Accepted by Christoph on 2026-12-05 ("all as recommended")). `#` is caught by an `EditorView.inputHandler` at `Prec.highest`

The picker's extensions (`noteLinkCompletion`) gain `Prec.highest(EditorView.inputHandler.of(hashAccept(deps)))`. The handler runs only when all hold, else it returns false and the `#` is typed as usual:

- `text === '#'`, one empty selection and `from === to ===` the caret (a typed character, not a paste or a replaced selection);
- `!view.composing` (Decision 4);
- `completionStatus(view.state)` is `'active'` or `'pending'` (the picker is open or about to refresh). Null (closed, also after Escape) → typed (pick 2).

Which row: each note row the source builds is recorded in a `WeakMap<Completion, { query: string; option: NoteOption }>` with the note text it was built for. If `selectedCompletion(state)` is such a row and its `query` equals the note text typed now, that row is the highlighted one. Otherwise (the list still shows rows of an earlier keystroke, or the picker has not opened yet because the source runs 100 ms after typing) core ranks the typed text again and takes the first row: the row the list highlights once it catches up, since each new result resets the highlight to the top.

**The 75 ms `interactionDelay` is not honoured.** It protects Enter and Tab, whose meaning flips between "pick" and "send" when a list appears under the finger. `#` has one meaning in a link target, and the stale-list rule above already makes a fast typist's `[[plan#` predictable: **`[[plan#` typed at any speed accepts the first note ranked for "plan", unless the user moved the highlight in a list built for "plan"**, which needs the list on screen anyway.

Then one transaction: `changes: { from: query.from, to: caret, insert }` (the `]]` or `|Label]]` after the caret stays), `selection` after `#`, `userEvent: 'input.complete'`, `annotations: isolateHistory.of('full')` (from `@codemirror/commands`, already an external) so the step is undone alone and later typing is not merged into it (pick 7). Right after it, `startCompletion(view)` (an effect, no document change, so no undo step) opens the heading list; the source returns null for a note without headings, so no list opens (pick 5).

*Alternatives:* a `#` key binding (`keymap`) — key bindings see the physical key, which differs per keyboard layout (`Shift-3`, `AltGr-3`), and do not see the character; rejected. A transaction filter on `input.type` transactions — sees every insertion including composition commits and pastes, and must rewrite a transaction other extensions (closeBrackets) already act on; rejected as harder to reason about. Honouring the 75 ms delay (typing `#` as text within it) — a fast typist would get today's exact-name rule or the accept depending on timing; rejected.

### Decision 3 (Q2, Accepted by Christoph on 2026-12-05 ("all as recommended")). Core decides, the UI reads and dispatches

New in `src/core/notes/note-picker.ts`, pure (ADR 0011):

- `hashAcceptAt(line, caret): { from: number; to: number; note: string } | null` — the range a `#` accept replaces (`from` = the `[[`, `to` = the caret) and the typed note text. Null unless `linkQueryAt` gives note mode (no `#` yet, not in the label), `note.trim() !== ''` (pick 3), and the caret is at the end of the target: the text after the caret is empty, or starts with `]]` or `|` (pick 6: anything else is mid-query).
- `NotePicker.hashText(option: Pick<NoteOption, 'link'>): string` — `[[${link}#`.
- `NotePicker.hashChoice(note: string, shown: { query: string; option: NoteOption } | null): NoteOption | null` — `shown.option` when `shown.query === note`, else `notes(note)[0] ?? null` (null → typed, pick 2).

The UI (`note-link-completion.ts`) keeps the CodeMirror parts: the guards of Decision 2, the `WeakMap` of rows, the dispatch and `startCompletion`. `NoteLinkPicker` (the UI's `Pick<NotePicker, …>`) and `ChatViewHost.notePicker()` gain `hashText` and `hashChoice`.

### Decision 4 (Q3, Accepted by Christoph on 2026-12-05 ("all as recommended")). A composition never accepts

The handler returns false while `view.composing`, as the picker's Enter and Tab do (note-link-input Decision 5). An input method that commits `#` (or a text ending in `#`) types it; the next `#` typed outside a composition accepts. Tested with a fake view whose `composing` is true; a UI check with an input method is "(human)" only if the dev instance cannot compose (VERIFY decides).

### Decision 5 (Q4, Accepted by Christoph on 2026-12-05 ("all as recommended")). Headings after the accept need no change to `headings()`

After the accept the line holds `[[Folder/Note#`, so `linkQueryAt` gives heading mode with the note text `Folder/Note`, the accepted note's path without `.md`. `noteFor` finds it by the exact-path step (`pathsIgnoringCase('Folder/Note')`, one match). The only case that falls through to `resolveLink` is two notes whose paths differ only in case (possible on Linux); `resolveLink` with the full path picks the exact-case one there. The accepted note is in scope (it came from `notes()`). A test pins that `headings(option.link, '')` lists the accepted note's headings, also with a second note of the same name in another folder.

### Decision 6 (Q5, Accepted by Christoph on 2026-12-05 ("all as recommended")). The full-path query of a typed link

The scenario "Link a heading" (`[[Projects/Alpha/Plan#ri` typed character by character) now goes through the accept: when `#` comes, the picker lists, or is about to list, notes for the query `Projects/Alpha/Plan`, and the highlighted (first) row is accepted. Today's ranking puts the note with that exact path first (folder tier, best score, then shorter path), so the result is unchanged. A core test pins it (`notes('Projects/Alpha/Plan')[0]` with `Projects/Alpha/Plan.md` and `Projects/Alpha/Plan B.md`). No special case for an exact path; if the test shows another note first, APPLY stops and reports (that would be an UPDATE).

The scenario "Headings after an inserted link" does not involve the accept: moving the caret into the inserted link closes the picker (Context, `dist/index.js:959`), so `completionStatus` is null, the `#` is typed, and today's exact-path rule lists the headings.

### Decision 7. No ADR

The change stays inside chat-session's picker and constrains nothing beyond it. note-link-input Decision 4 lives in that change's design, not an ADR; Decision 1 above states what it supersedes.

## Libraries considered

| Library | Use | Verdict |
| --- | --- | --- |
| `@codemirror/autocomplete` (6.20.4, external) | `completionStatus`, `selectedCompletion`, `startCompletion` | Already used; nothing new |
| `@codemirror/view` (external) | `EditorView.inputHandler` | Already used |
| `@codemirror/commands` (external) | `isolateHistory` | Already used (`history()` in `chat-input.ts`) |

No new dependency, no change to `EXTERNALS`.

## Log points

No new log points. The `#` accept is not a finished link, so it writes nothing (pick 8); the heading pick that follows logs `chat-session` debug `Note link inserted from the picker` `{ kind: 'heading' }` as today. Stays under "The note picker is logged without note names". A test checks the accept logs nothing.

## Evidence: requirements this change touches, tests first

| Requirement (chat-session) | Today | Planned | Test |
| --- | --- | --- | --- |
| A heading of the note can be linked: "Link a heading" | `note-picker.ts:29,150,181`; `note-link-completion.ts:54-93` | goes through the accept: the `#` typed after `[[Projects/Alpha/Plan` accepts the first ranked note, the note with that exact path (Decision 6) | `tests/note-link-completion.test.cjs:96` (apply a heading), `tests/note-picker.test.cjs:198`; new before code: source result for `[[Projects/Alpha/Plan#ri]]` gives the heading rows |
| … "Headings after an inserted link" | `note-picker.ts:29` (range covers `|Label]]`) | unchanged: the caret move closes the picker, so `#` is typed and the exact-path rule lists the headings (Decision 6) | `tests/note-picker.test.cjs:45` (`[[Folder/Note#^^|Label]]`); new before code: apply "Goals" over `[[Projects/Alpha/Plan#|Plan]]` |
| … "A note without headings" | `note-link-completion.ts:84` (null) | unchanged | `tests/note-link-completion.test.cjs:120`; new: after the accept on `Inbox`, the source gives null |
| … new: `#` accepts the highlighted note; `#` typed before the list appears; moved highlight; no notes; `[[#`; mid-query and label; undo; composition | — | `note-picker.ts` `hashAcceptAt`, `hashText`, `hashChoice`; `note-link-completion.ts` `hashAccept` | new in `tests/note-picker.test.cjs` and `tests/note-link-completion.test.cjs` |
| Keys act on the note picker while it is open | `note-link-completion.ts:99-129`, `chat-input.ts:79-80` | unchanged keys; one more extension in the picker's list | `tests/chat-input.test.cjs:136,305,313,325,342` (exist, run before code); `:136` gains the input handler in the expected order |
| The note picker is logged without note names | `note-link-completion.ts:66` | unchanged | `tests/note-link-completion.test.cjs:105`; new: the accept logs nothing |

## Risks / Trade-offs

- [The highlighted row is not what the user meant after typing fast] → The stale-list rule makes the result the first ranked note for the typed text, independent of timing; Undo restores the typed text.
- [Obsidian or another extension adds an `inputHandler` at `Prec.highest`] → Ours is in the chat input's own state, which no Obsidian extension joins; handlers run in precedence order, ours first.
- [`isolateHistory` changes how later typing groups] → Only the accept is isolated; typing the heading query after it groups as usual from there.
- [A user wants a literal `#` in a partial name] → Notes whose path holds `#` are never offered (note-link-input Decision 6), so a `#` in a link target is always a heading separator.

## Migration Plan

None: no setting, no stored data. Rollback is reverting the change.
