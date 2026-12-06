# Design: note-link-input-pills

## Context

The chat input is a CodeMirror 6 editor on Obsidian's shared `@codemirror/state`, `view` and `commands` (codemirror-input, ADR 0030). The `[[` note picker (note-link-input) inserts `[[Folder/Note|Label]]` (ADR 0032) and the `#` accept (note-link-hash-accept) inserts `[[Folder/Note#`. The input shows that text as is (note-link-input design, R1: "no pill: `note-link-input-pills`"). Everywhere else in the chat a note is an `a.internal-link` reading its label, opened by `NoteActions` (`src/ui/chat/note-actions.ts`). The agent gets the prompt as typed (ADR 0034).

What exists and is reused:
- `findWikilinks(text)` (`src/core/chat/note-links.ts:60`) splits the whole text into text, link and code segments whose raw text joins back to the input; it already skips backtick spans across lines and gives `linktext`, `display` and `embed`.
- `NoteResolver` (`src/ui/chat/context.ts:25`): `resolveNote` (Obsidian's link resolution from the vault root), `notePathOf`, `noteIdentity`, built by `NoteActions.resolver()`.
- `NoteActions.open` / `preview` (`note-actions.ts:108`, `:144`): find `a.internal-link` from the event target; a link with `data-note-path` opens only an existing file and otherwise shows "Note not found: <label>".
- `caretOf` (`src/core/chat/input-keys.ts:11`) decides Up and Down on `\n`-separated text lines.

Behaviour of the installed libraries, read in the source (`@codemirror/view` 6.43.13, `@codemirror/commands` 6.11.2):
- `EditorView.atomicRanges` is honoured by `moveByChar`, `moveByGroup` and `moveVertically` (`skipAtoms`, view `index.js:8481–8522`), by pointer selection (`MouseSelection.atoms`, `skipAtomsForSelection` for `select.pointer`, `:3783`, `:4337`), by text typed at an atom's edge (`applyDefaultInsert`, `:4380`) and by `deleteBy` in commands (`skipAtomic`, `index.js:1209`), but only when the target is an `EditorView` (`target instanceof EditorView`), so it cannot be exercised on a bare state in the node tests.
- `closeBrackets` steps over a closing `]` with a transaction that replaces `]` by `]` (`handleClose`, autocomplete `index.js:1946`): a document change, not a selection-only transaction.
- Widgets get `contentEditable = "false"` (view `index.js:2180`); `WidgetType.ignoreEvent` defaults to true.
- `MatchDecorator` matches a regular expression line by line (`maxLength` 1000) and sees neither the rest of the text nor the selection.

## Goals / Non-Goals

**Goals:** complete wikilinks in the chat input read as note links by their label; one unit while editing; click, new tab and preview as on every chat note link; the text, Copy, send and the agent's prompt unchanged.

**Non-Goals:** `@` mentions and chips; editing a link in place; other inputs; embeds, block links, frontmatter aliases, Markdown links; changes to the picker's rows, ranking or keys; the Escape-moves-focus gap.

## Decisions

Christoph decided picks 1 to 6 in the BRIEF thread (pick 1 "A" at 08:36Z, picks 2 to 5 as recommended in the question he answered, "simply a link" instead of a pill at 08:35Z). Decisions 1 to 6 are **Accepted (Christoph, BRIEF thread 2026-12-06)**. Decisions 7 to 13 answer the brief's open questions Q1 to Q7; Christoph accepted them as proposed at gate P (2026-12-06, 08:51Z). Decision 14 (Q8) is his gate P answer: the sent user message gets the input's look.

### Decision 1 (pick 1, Accepted). A link is one unit

A drawn link is atomic: arrow keys move over it in one step, the caret never lands inside it, Backspace right after it and Delete right before it remove all of it. The raw text is never shown while it is a link. To change a link, the user deletes it and picks again, or uses Undo. Obsidian's Live Preview behaviour (raw text when the caret enters) was considered and rejected: it shows the folder path again.

### Decision 2 (pick 2, Accepted). Which links

Every complete wikilink found from the text alone, whatever put it there (pick, typing, paste, Up recall, Up or Edit on the queue, Edit of a sent message: all go through the same document). The input stays plain text; nothing hidden is stored beside it (ADR 0038, accepted). A link inside a code span stays text (`findWikilinks` already skips them). An embed `![[…]]` stays text.

### Decision 3 (pick 3, Accepted). What the link reads, and its look

- **Label:** the text after `|` (trimmed as `findWikilinks` does); with no `|`, the note's name without its folder, plus " > Heading" for each `#` part (`[[Projects/Alpha/Plan#Goals]]` reads "Plan > Goals"); never `.md`. A label the picker wrote ("Plan > Goals") is used as is.
- **Unresolved look** (`is-unresolved`, `UNRESOLVED_CLASS`): the note does not exist (`resolveNote` gives null), or it is a Markdown note the vault tools' scope refuses (`noteInScope(path) === false`: outside "Allowed folders", the trash, the config folder). Without a vault tools service (`null`) the scope is not checked. A non-Markdown file is never checked against the scope. The rule is one helper, `linkLooksUnresolved(notes, linktext)` (`src/ui/chat/note-links.ts`), shared by the input's widget and the sent user message (Decision 14).

### Decision 4 (pick 4, Accepted). Click and hover

A click opens the note; Ctrl/Cmd-click or a middle click opens it in a new tab; hover shows the page preview: the same `NoteActions.open` and `preview` every other chat note link uses. A link to a missing note never creates it: the notice `Note not found: <label>` (`NoteActions.open`, text unchanged; requirement "A link to a note that does not exist never creates it").

### Decision 5 (pick 5, Accepted). What leaves the input

Send, queue, Copy and Cut use the document's text, `[[Folder/Note|Label]]` as typed. CodeMirror copies `state.sliceDoc` of the selection; replaced ranges do not change it. The agent's prompt is unchanged (ADR 0034).

### Decision 6 (pick 6, Accepted). Logging

No new log point (see Log points).

### Decision 7 (Q1, accepted). Core finds the links; a state field draws them

**Accepted by Christoph on 2026-12-06 (gate P)**.

- **Core** (`src/core/chat/note-links.ts`, pure, no CodeMirror): `inputNoteLinks(text, cuts)` returns `{ from, to, linktext, label }[]` for each non-embed link segment of `findWikilinks(text)`, with offsets from the running sum of the segments' raw lengths, skipping a link that holds any offset of `cuts` strictly inside it (`from < cut < to`, Decision 8). `label` follows Decision 3 (a new `inputLabel(linktext, alias)`: last path segment of the part before `#`, `.md` dropped, joined with ` > `).
- **UI** (new `src/ui/chat/input-note-links.ts`): `inputNoteLinks(deps)` returns the extensions: a `StateField<DecorationSet>` that recomputes from `state.doc` and `state.selection` and asks the resolver per link; `EditorView.decorations.from(field)`; `EditorView.atomicRanges.of((view) => view.state.field(field))`; the selection filter (Decision 8); the Backspace and Delete commands (Decision 9); and a `focus` handler that dispatches a refresh effect (Decision 12). Each link is a `Decoration.replace({ widget })` with a `NoteLinkWidget` (Decision 11).
- **Why a `StateField`**, not `MatchDecorator` or a `ViewPlugin`: `MatchDecorator` works per line with a regular expression, so it cannot see a backtick span that started on an earlier line, nor the selection that Decision 8 needs; matching `findWikilinks` would mean a second wikilink grammar. A `ViewPlugin` needs an `EditorView`, which the node tests cannot build; a state field runs on the real `@codemirror/state` and `view` in `tests/` like `chatInputState` does (codemirror-input Decision 15). The field also gives the atomic ranges and the selection filter one source.
- **Recomputing the whole text** on each document or selection change is small enough: `findWikilinks` is one linear scan, measured at 0.02 ms for 2,000 characters, 0.17 ms for 20,000 and 0.6 ms for 100,000 (node, dev Mac, 2026-12-06). A chat prompt is far below that; there is no cap. A selection change with no link around either end gives the same ranges, and the field keeps its old `DecorationSet` when the ranges, labels and looks are unchanged, so nothing is redrawn. Widgets that compare equal (`eq`) are never redrawn either.

### Decision 8 (Q2, accepted). A link forms once the caret is not inside it

**Accepted by Christoph on 2026-12-06 (gate P)**.

- A complete link is drawn unless an end (anchor or head) of a selection range lies strictly inside it. With auto-pairing, typing `[[pla` gives `[[pla]]` with the caret before `]]`: text, and the picker works as today. The `#` accept leaves the caret after `#` inside `[[Folder/Note#]]`: text, and the heading list opens as today. A pick puts the caret after `]]`: drawn at once.
- **Hand-typed `[[Inbox]]`:** with pairing on, the user types `]` twice; each steps over a paired `]` (a document change); after the second the caret is past `]]` and the link is drawn. With pairing off, the second `]` completes it with the caret after it: drawn at once. Leaving the link by an arrow key or a click also draws it.
- **A drawn link stays drawn until the text changes:** a transaction filter (`EditorState.transactionFilter`) takes each transaction that changes only the selection and moves any end that would land strictly inside a link drawn in the start state to that link's edge: outward for a selection (the selection grows to cover the whole link), and in the direction of travel for a caret. `atomicRanges` already does this for keys and the mouse; the filter covers what bypasses them (a selection set by code, assistive technology, a selection restored by the browser) and makes the rule testable without a view.
- A link the user never leaves (for example typed and sent with the caret still inside) is sent as typed; that is the same text.

### Decision 9 (Q3, accepted). Keys at the edges

**Accepted by Christoph on 2026-12-06 (gate P)**.

- **Backspace and Delete** get two small commands of our own, in a keymap at `Prec.high` (after the picker's and the chat's `Prec.highest` keys, before `closeBracketsKeymap` and `standardKeymap`): with one empty selection exactly at a drawn link's end (Backspace) or start (Delete), and not composing, delete `[from, to]` with `userEvent` `delete.backward` / `delete.forward`; otherwise return false and the standard command runs. Why our own: `deleteCharBackward`'s atomic skip works only on an `EditorView` (not testable here), and the reports on the CodeMirror forum (thread 6641 and similar) of Backspace leaving part of an atomic widget or moving the caret into it come from paths that do not reach that skip. One deletion is one transaction, so one Undo brings the link back (with CodeMirror's usual grouping of quick successive deletions).
- **Arrows, Shift-arrows, word moves (Alt/Ctrl-arrows), Up/Down inside a wrapped line:** `atomicRanges` in the view (`skipAtoms`). Word deletions (Alt/Ctrl-Backspace) remove the whole link when they reach into it (`deleteBy`'s `skipAtomic`).
- **Selections** that would end inside a link grow to cover it (pointer: `skipAtomsForSelection`; anything else: Decision 8's filter). Typing over such a selection replaces the whole link.
- **Home/End, a link at a line's start or end:** a link never spans a line break (the wikilink grammar excludes `\n`), so a line boundary is never inside a link.
- **Two links side by side** (`[[A]][[B]]`): the shared offset is the end of A and the start of B; Backspace there removes A, Delete removes B.
- **Auto-pairing's Backspace** (an empty pair `()`) runs after our command declines, as today.

### Decision 10 (Q4, accepted). Up and Down stay on document lines

**Accepted by Christoph on 2026-12-06 (gate P)**.

`caretOfState` passes document offsets to `caretOf`, which splits on `\n`. A drawn link changes neither (no line break inside a link), so prompt recall and queue take-back decide exactly as before, also when a shorter label unwraps a line. No change; a baseline test pins it (tasks 1.1).

### Decision 11 (Q5, accepted). Clicks and hover inside the editor

**Accepted by Christoph on 2026-12-06 (gate P)**.

- **The element:** `NoteLinkWidget.toDOM` builds the same element as the chat's other note links, from the view's own document (`view.dom.ownerDocument`, so a pop-out window works): `a.internal-link.copilot-input-note-link`, text = label, `data-href` and `href` = the link text as written without the alias (keeps `#Heading`), `data-note-path` = the vault path (the resolved note, else `notePathOf(linkpath)`'s `.md` path for a missing note, else the link path as written), and `is-unresolved` per Decision 3. `data-note-path` is what makes a click open only an existing file and never create one.
- **Events reach `NoteActions`** through the chat view, as for the chips: `click`, `auxclick` (button 1) and `mouseover` registered on the input row element, calling `notes.open` / `notes.preview`. `ignoreEvent` stays true, so CodeMirror does not handle the widget's events.
- **Caret placement versus a click on the link:** the link itself is the click target; a click on text beside it, or after a line's end, places the caret as before. A `mousedown` on a link (button 0 or 1) is prevented, so neither the browser nor CodeMirror moves the caret, starts a drag, or pastes the primary selection on Linux. A drag that starts outside a link and crosses it selects whole links (pointer atoms).
- **A heading link opens at its heading:** `NoteActions.open` opens an existing `data-note-path` by its vault path and today drops the `#Heading` that `data-href` holds. It is changed to append the `#…` subpath of `data-href` to the vault path. This also fixes the same loss for the other plugin surfaces that use `data-note-path` (none of them carries a subpath today).

### Decision 12 (Q6, accepted). When resolved or unresolved is checked

**Accepted by Christoph on 2026-12-06 (gate P)**.

At each recompute of the field (every document or selection change that touches links) and when the input gains the focus (a refresh effect dispatched from the `focus` handler, as `syncAutoPair` does). No vault event subscription: a rename or delete while the input holds a link shows at the next edit or focus, and a click checks the vault when clicked (`NoteActions.open` checks `getFileByPath` at click time). Renames never rewrite the input's text (ADR 0038). This is the cheapest rule that is never wrong for long: the user is typing or has just focused the input whenever they look at it.

### Decision 13 (Q7, accepted). Input method composition and screen readers

**Accepted by Christoph on 2026-12-06 (gate P)**.

- **Composition:** a composition happens at the caret, never inside a drawn link (the caret cannot be there). Next to a link, the widget is `contenteditable=false` and its `eq` keeps it from being redrawn while the composed text grows, so CodeMirror's composition handling is not disturbed. The Backspace and Delete commands return false while `view.composing`. A composition inside a link still being typed is plain text (Decision 8). Checked manually ("(human)" if the dev instance cannot compose).
- **Screen readers:** the link's accessible name is its text, the label: no `aria-label`, no `title` (a title would show the path). The editor keeps `aria-label="Message"`.

### Decision 14 (Q8). A sent user message's links look as they did in the input

**Accepted by Christoph on 2026-12-06 (gate P)**: "fix Q8 instead"; not recorded as a known gap.

- Decision 3 gives a note outside "Allowed folders" the unresolved look in the input, a cue that the agent cannot read it. Today a sent user message's links check existence only (`resolveNote`), so the same link would look resolved once sent. The sent user message uses the same rule, so a link looks the same before and after Send.
- **One helper:** `linkLooksUnresolved(notes, linktext)` in `src/ui/chat/note-links.ts`: true when `resolveNote(linktext)` gives null, or when it gives a Markdown note (`isNotePath`) and `noteInScope(path) === false`; `null` (no vault tools service) is not checked. The input's `NoteLinkWidget` (Decision 11) and the user message use it.
- **Both user-message paths:** the Markdown render (`renderUserMessage` in `src/ui/chat/user-markdown.ts`, which calls `markUnresolved`) and its plain fallback (`buildPlainWithLinks`, `src/ui/chat/note-links.ts:63`). `markUnresolved` gets an option `{ scope: true }` that `renderUserMessage` passes; `buildPlainWithLinks` always uses the helper. Embeds and their content stay untouched, as today.
- **Out:** agent replies (`markdown-stream.ts`), the write preview diff (`renderers/blocks.ts`) and tool rows keep today's rule (existence only, or their own `missingNote` scope check). The look is checked when the message is shown, as for existence (requirement "A link to a note that does not exist shows as unresolved").
- **Click behaviour does not change:** a click on an out-of-scope note's link in the user message still opens it; a missing note's link still creates it, as today.

### ADR

[ADR 0038](../../../docs/adr/0038-the-chat-input-holds-only-its-text.md), **Accepted (Christoph, 2026-12-06, gate P)**: the chat input's text is its only state; links (and later mentions) are drawn from it, nothing hidden is stored beside it, and the plugin never rewrites it on its own. It constrains `note-mentions`. The link form and what the agent sees stay ADR 0032 and ADR 0034.

### Architecture (ADR 0011)

- `src/core/chat/note-links.ts` (core): `inputNoteLinks`, `inputLabel`. No new port.
- `src/ui/chat/input-note-links.ts` (new, UI): the CodeMirror extensions and the widget. Imports `@codemirror/state` and `@codemirror/view` (externals) and `./context` (`NoteResolver`), `./note-links` (`UNRESOLVED_CLASS`).
- `src/ui/chat/context.ts`: `NoteResolver.noteInScope(path): boolean | null`, implemented in `NoteActions.resolver()` from the host's `noteInScope`.
- `src/ui/chat/note-links.ts`: `linkLooksUnresolved` (Decision 14); `markUnresolved` gains the `scope` option; `buildPlainWithLinks` uses the helper.
- `src/ui/chat/user-markdown.ts`: passes `{ scope: true }` to `markUnresolved`.
- `src/ui/chat/chat-input.ts`: `ChatInputOptions.links?: { notes: NoteResolver }`; absent: no drawing (as `completion`).
- `src/ui/chat/chat-view.ts`: passes `this.notes.resolver()`; registers the three handlers on the input row.
- `docs/architecture.md`: the input's link drawing next to the note picker entry.

### Platforms

No platform difference: CodeMirror and the DOM behave the same on Windows, macOS and Linux. The middle-click `mousedown` is prevented so Linux's primary-selection paste does not insert text.

## Libraries considered

- **`@codemirror/view`** (external, Obsidian's): `Decoration.replace`, `WidgetType`, `EditorView.decorations`, `EditorView.atomicRanges`. **`@codemirror/state`** (external): `StateField`, `StateEffect`, `EditorState.transactionFilter`. Chosen. No new dependency; `EXTERNALS` unchanged.
- `MatchDecorator`, `ViewPlugin`: rejected (Decision 7).
- Obsidian's Live Preview extensions: not public API, need Obsidian's Markdown editor, and show raw text on caret entry (Decision 1).
- `@codemirror/lang-markdown`: not bundled and not needed: `findWikilinks` already handles code spans.

## Log points

| Source | Level | What | Redaction |
| --- | --- | --- | --- |
| — | — | No log points added, changed or removed. Drawing a link is pure view work and must not log per keystroke. | — |
| `chat-session` (existing) | debug | "Note link opened" `{ kind: 'note-path', newTab, linktext }` from `NoteActions.open`, unchanged; "Tool path not found" `{ path }` for a missing note, unchanged. | As today. |

## Evidence: requirements this change touches, tests first

| Requirement | Today | Planned | Test (existing, or added in 1.1 against today's code) |
| --- | --- | --- | --- |
| Picking a note inserts its canonical link | `note-link-completion.ts:62` | unchanged; the drawn link from `input-note-links.ts` | `tests/note-link-completion.test.cjs:74`, `:88`; added: a pick leaves the caret after `]]` (`:74` extended) |
| A heading of the note can be linked | `note-link-completion.ts:127` | unchanged | `tests/note-link-completion.test.cjs:96`, `:290`, `:341` |
| Typing [[ offers notes (after `\|`) | `src/core/notes/note-picker.ts:29` | unchanged | `tests/note-link-completion.test.cjs:120` |
| Keys act on the note picker while it is open | `chat-input.ts:52`, `:80` | a `Prec.high` keymap added after the picker's and the chat's | `tests/chat-input.test.cjs:136` (order; updated in 4.1), `:308`, `:345` |
| The chat input auto-pairs brackets | `note-link-completion.ts:205` | unchanged | `tests/note-link-completion.test.cjs:158`, `:170` |
| The chat input supports undo and redo | `chat-input.ts:77` | unchanged | `tests/chat-input.test.cjs:55`, `:65`, `:205` |
| Up and Down recall earlier prompts | `input-keys.ts:11`, `chat-input.ts:103` | unchanged (Decision 10) | `tests/chat-input.test.cjs:46`; added: `caretOfState` on a one-line text holding a link |
| Up and Edit return queued messages | `prompt-input.ts:108` | unchanged | `tests/prompt-input.test.cjs:50`, `:99` |
| The user's message is rendered as Markdown (missing-note look) | `user-markdown.ts:20` (`markUnresolved`), fallback `note-links.ts:63` | `linkLooksUnresolved` with the scope check (Decision 14) | `tests/user-markdown.test.cjs`, `tests/note-links-dom.test.cjs:30`, `tests/chat-turns.test.cjs:1569` (unchanged); added in 4.5: an out-of-scope note in a sent message |
| A link to a note that does not exist never creates it | `note-actions.ts:113` | `open` keeps the `#subpath` (Decision 11) | `tests/note-actions.test.cjs:122`, `:130`, `:203`; added: a `data-note-path` link with `data-href` `Plan#Goals` opens `Projects/Alpha/Plan.md` today (pins the current drop before the change) |

## Risks / Trade-offs

- **A link that cannot be edited in place** costs a delete and a new pick → accepted (Decision 1); Undo restores a deleted link.
- **Atomic behaviour that differs per platform or browser path** (the forum reports) → our own Backspace/Delete commands, the selection filter, and manual checks on the dev instance.
- **Stale resolved look** after a vault change while the input is not touched → refreshed at the next edit or focus; a click is always checked at click time.
- **A link the user typed but never left** stays text in the input → it is still sent as typed; the transcript draws it.

## Migration Plan

None: no stored data or settings change.

## Open Questions

None. Q1 to Q7 (Decisions 7 to 13) and Q8 (Decision 14) were accepted by Christoph at gate P on 2026-12-06. None needs a new library.
