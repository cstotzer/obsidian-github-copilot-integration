# Design: note-link-input

## Context

The chat input is a CodeMirror 6 `EditorView` on Obsidian's shared `@codemirror/state`, `view` and `commands` (ADR 0030, `src/ui/chat/chat-input.ts`). Its own keys sit in one keymap at `Prec.highest` (`chatInputBindings`, `chat-input.ts:43-54`): Enter (also Mod-, Ctrl-, Alt-Enter) sends or queues outside a composition, Shift-Enter adds a line, Escape stops a running turn and returns false, Up and Down hand over to `PromptInput.onKey` (`prompt-input.ts:66`), which takes back the queue or recalls prompts (`input-keys.ts`). Below it: `history()`, `historyKeymap`, `standardKeymap`. Every `setText()`/`clear()` builds a fresh state through `chatInputState()` (fresh undo history, `chat-input.ts:73-79`).

What a note is called is settled: `NoteNameIndex.identity(path, subpath?)` (`src/core/notes/note-identity.ts`) gives the canonical link target (full path without `.md`, plus `#heading`) and the shortest unique label (`Label > Heading` with a heading), ADR 0032. A path holding `[`, `]`, `|`, `#` or `^` cannot be a wikilink (`NOT_IN_A_LINK`). The plugin holds one index (`plugin.noteNames`, `main.ts:165`), invalidated on vault create, delete and rename (`main.ts:231-233`); the chat view reaches it through `host.noteNames()`. Which notes the agent may read is `checkPath(…, 'note', …)` (`src/core/vault-tools/scope.ts`), exposed without a log line as `host.noteInScope(path)` (`main.ts:213`). The vault port (`src/core/ports/vault.ts`) already has `notes()`, `headingsOf()`, `resolveLink()` and `prepareSearch()`.

A link in the sent prompt already works end to end: the message renders as typed through `renderUserMessage` (a `[[Folder/Note|Label]]` shows "Label"), the tools ignore `|Label` (`note-ref.ts`), and the turn's link reminder (ADR 0034) does not touch the user's text.

Decided by Christoph and not reopened here:

- **Accepted** (Christoph, BRIEF thread 2026-12-04, picks 1, 8, 9, 10): (1) own change before `note-mentions`, which reuses the picker for `@`; (8) only Markdown notes inside "Allowed folders", fuzzy-matched on name and path, best first, bounded; (9) `#` after a name lists its headings, aliases stay out; (10) `closeBrackets()` with `closeBracketsKeymap` for `[ ( {` and backticks, not quotes, following Obsidian's "Auto pair brackets", read defensively, on when unreadable; `[[` with pairing gives `[[]]`, caret inside, picker open.
- **Accepted** (Christoph, BRIEF (re-brief) thread 2026-12-05, picks R1 to R3): (R1) picking inserts `[[Folder/Note|Label]]` from `note-identity.ts`, caret after `]]`; a heading inserts `[[Folder/Note#Heading|Label > Heading]]`; the input shows this text as is (no pill: `note-link-input-pills`); (R2) the agent gets the prompt as typed, label included; (R3) rows show the label first and the folder dimmed after it, root notes without folder, never `.md`.
- **Accepted** (Christoph, gate V 2026-12-05, after using the picker in the dev vault): name matches are ranked before folder-only matches (Decision 3: "Matches on note names should be sorted in before folder names"); rows show the folder on a second line below the label, like Obsidian's link suggester (Decision 2: "I like how obsidian presents the picker (folder below filename). Could we match that"); the inserted link stays `[[Folder/Note|Label]]` (ADR 0032, 0034), not Obsidian's shortest `[[Note]]` (option A), and the full target shown while typing is recorded as a gap ("A - record it as a gap though"; `note-link-input-pills`).
- **Accepted** (Christoph, gate P 2026-12-05, all as recommended): Decisions 1 (Q2), 2 and 3 (Q3, Q6), 4 (Q4), 5 (Q1), 6, 7 (Q7), 8 (Q5) and 11; rows keep the full dimmed folder also for notes of the same name (Decision 2); Decision 6 is Obsidian's behaviour, not a gap.

## Goals / Non-Goals

**Goals:** a `[[` note picker and a `#` heading picker in the chat input that insert ADR 0032's canonical labeled link; auto-pairing like Obsidian's editor; a note source and completion that `@` (`note-mentions`) can reuse; no change to how Enter, Up, Down and Escape behave while the picker is closed.

**Non-Goals:** `@` mentions and chips; styling a link in the input; aliases, block links, non-Markdown files; the `/` menu; recently opened notes first.

## Decisions

### Decision 1 (Q2, Accepted). The note source is a core module over small deps; the completion is UI

- **`src/core/notes/note-picker.ts`** (new, pure; no Obsidian, CodeMirror or Node):
  - `linkQueryAt(line: string, caret: number): LinkQuery | null` — the open link around the caret (Decision 2). Pure string work.
  - `class NotePicker` with `deps: NotePickerDeps` and `invalidate()`:
    - `notes(query: string): NoteOption[]` — the in-scope notes, matched and ranked (Decision 3). `NoteOption = { path, link, label, folder }`, `folder` `''` at the root.
    - `headings(noteText: string, query: string): HeadingOption[] | null` — the headings of the note `noteText` names (Decision 4); null when no in-scope note is found. `HeadingOption = { heading, link, label }`.
    - `insertText(option): string` — `[[${link}|${label}]]` (R1).
  - `NotePickerDeps` (functions only, all typed in core): `notes(): readonly string[]` (every Markdown note's path), `inScope(path): boolean | null` (the vault tools' scope), `identity(path, subpath?)`, `pathsIgnoringCase(path)`, `resolveLink(linkpath)`, `headingsOf(path)`, `prepareFuzzy(query): PreparedSearch`, `log` (`chat-session`).
- **The Allowed-folders filter is shared, not copied:** `inScope` is the existing `host.noteInScope` (`vaultTools.canReadNote` → `checkPath(…, 'note', …)`), the same check the read tool applies. A note for which it returns `false` or `null` (no vault tools service) is not offered.
- **`VaultPort.prepareFuzzy(query)`** (new, beside `prepareSearch`): Obsidian's `prepareFuzzySearch`, the matcher Obsidian's own link suggester and quick switcher use, so ranking feels like Obsidian's. `ObsidianVault` implements it; fake vaults in tests get a simple subsequence scorer.
- **One shared instance:** `plugin.notePicker` (lazy getter in `main.ts`, like `noteNames`), reached by the chat view through `host.notePicker()`. `note-mentions` will take the same instance for `@`.
- **`src/ui/chat/note-link-completion.ts`** (new): `noteLinkCompletion(deps)` returns the CodeMirror extensions (the completion source, its keymap additions, the auto-pairing compartment). It turns `NoteOption`s into `Completion`s and back; it holds no matching logic.

*Alternatives:* UI only (a CodeMirror source that reads Obsidian directly) — `@` would copy it, and the matching could not be tested without CodeMirror. Obsidian's `prepareFuzzySearch` called from core — core may not import Obsidian (ADR 0011); hence the port function. A home-made fuzzy scorer in core — ranks differently from every other picker in Obsidian.

*ADR:* none (Decision 9).

### Decision 2 (Q3, Accepted). When the picker opens and what it matches

`linkQueryAt(line, caret)` looks only at the caret's line:

- **Open link:** the last `[[` before the caret with no `]]` between it and the caret. A single `[` never opens the picker. No open link → null (no picker).
- **Target part only:** a `|` between `[[` and the caret means the caret is in the display text → null. So editing a label never opens the picker.
- **Query:** the text from after `[[` to the caret. With a `#` in it, the part before the first `#` is the note text and the rest the heading query (heading mode, Decision 4); a `^` after `#` (block link) → null.
- **Replace range:** from the `[[` to the end of the link: if a `]]` follows the caret on the same line before any further `[[`, the range ends after that `]]` (this swallows an auto-paired `]]` and, when the user edits an inserted `[[Folder/Note|Label]]` back, its old `|Label`). Otherwise the range ends at the caret and the inserted text brings its own `]]`.
- The completion source runs on each typing (`activateOnTyping`), returns `filter: false` (the ranking is core's, Decision 3), and no `validFor`, so every keystroke asks core again. `override: [noteSource]` keeps any other completion source out; `icons: false`.

Rows (R3, two lines since gate V): like Obsidian's own link suggester, a note row has two lines: line 1 the label (`displayLabel`), line 2 the note's full folder, dimmed, under it (`addToOptions` render, class `copilot-note-picker-folder`, `display: block`, `color: var(--text-faint)`, smaller text, in `styles.css`). A root note has no second line. Heading rows keep one line, indented by level (Decision 4). Paths never show `.md`. Obsidian's CSS hides `.cm-completionDetail` in some contexts, so the folder is not put in `detail`. This replaces "the folder dimmed after it" of R3 (Christoph, gate V 2026-12-05).

The dimmed folder is always the note's full folder, also when two notes share a name and the label already holds folder parts: `Work/Plan.md` shows the label `Work/Plan` with `Work` dimmed below it, `Projects/Alpha/Work/Plan.md` the label `Alpha/Work/Plan` (as the index gives it) with `Projects/Alpha/Work` dimmed below it. The label tells the rows apart; the folder says where the note is.

**Empty query** (`[[` just typed): the in-scope notes sorted by path, first 20. *Alternative considered:* recently opened notes first, as Obsidian does (`workspace.getLastOpenFiles()`): a reasonable follow-up, not asked for; out of scope.

### Decision 3 (Q3, Q6, Accepted). Note matching, bounds and cache

- **Match:** `prepareFuzzy(query)` against the note's path without `.md` (so both name and folder match, pick 8).
- **Order in two tiers** (Christoph, gate V 2026-12-05): first the notes whose **name** (the file name without `.md`) matches the query fuzzily, then the notes that match only through their folder path. Inside the name tier, notes whose name **starts with** the query (case-insensitive) come first, in dictionary order of the name (case-insensitive; a name that is a prefix of another comes first); then the other name matches by fuzzy score of the name, descending. The folder tier is ordered by fuzzy score of the path, descending. Remaining ties in either tier: shorter path, then path alphabetically. This order was set by Christoph (gate-V thread 2026-12-05 10:20Z, "just like a dictionary"; gate P 10:26Z, UPDATE-3); it replaces UPDATE-2's "score of the path match, then shorter path, then path" inside the name tier, which put `Guides/Data Governance Guide` (one unbroken path match) before `Concepts/Data Management/Data Governance`. Examples from the dev vault: `[[dat` lists notes named `Data …` before `MySQL`, `Redis` and `DuckDB`, which match only through `Tools/Databases`; `[[data gov` lists `Data Governance`, `Data Governance Guide`, then `Google BigQuery` (and other folder or fuzzy matches after). The cached list keeps each note's name (and its lower-case form) next to its path, so the tier and the prefix test cost a second test on the name only for notes whose path matched. The empty query stays sorted by path (Decision 2). Headings are ranked as before (Decision 4).
- **Bound:** at most **20** rows (`NOTE_LIMIT`; the spec says "a bounded number").
- **Not offered:** notes outside scope (Decision 1); a path holding `[`, `]`, `|`, `#` or `^` (`NOT_IN_A_LINK`, R1): no canonical link exists for it (Decision 6).
- **Cache (Q6):** `NotePicker` keeps the in-scope list (path, link, label, folder, the text matched) and rebuilds it on the first query after `invalidate()`. `main.ts` calls `notePicker.invalidate()` next to `noteNames.invalidate()` on vault create, delete and rename, and on a change of the vault tool settings (`settingsStore.subscribe('vaultTools', …)`), which changes "Allowed folders". Per keystroke the cost is one fuzzy pass over the cached list (Obsidian's quick switcher does the same over every file) and building at most 20 rows. No scope check, label computation or vault read per keystroke.
- A note's label comes from the shared `NoteNameIndex` (Decision 7), computed once per rebuild.

### Decision 4 (Q4, Accepted). Headings

- **Detection:** heading mode is a `#` in the target part (Decision 2), also when the user edits back an inserted link: caret after `Folder/Note`, typing `#` gives `[[Folder/Note#|Label]]`; the replace range covers the old `|Label]]`.
- **Which note:** the note text is resolved as the tools resolve a link, in this order: (1) an exact path, `pathsIgnoringCase(noteText + '.md')` with exactly one match; (2) else `resolveLink(noteText)` (Obsidian's pick from the vault root) when it names a Markdown note. The note must be in scope (Decision 1). Not found or out of scope → no list. The first fuzzy match is not used: `#` after a typed partial name would otherwise list a note the user did not name.
- **List:** `headingsOf(path)` in document order; with a heading query, fuzzy-matched on the heading text and ranked by fuzzy score of the heading text, descending, ties in document order (no tiers and no prefix rule: a heading has no folder); at most **50** rows (`HEADING_LIMIT`; the spec says "a bounded number"). Rows show the heading text, indented by level. A heading whose text holds `[`, `]`, `|`, `#` or `^` is not offered (Decision 6).
- **No headings:** no list (the completion source returns null), so Enter keeps its normal meaning. *Alternative:* a disabled "No headings" row — a row that does nothing but blocks Enter.
- **Insert:** `identity(path, heading)` → `[[Folder/Note#Heading|Label > Heading]]` (R1).

### Decision 5 (Q1, Accepted). Keys while the picker is open

- **Own completion keymap:** `autocompletion({ defaultKeymap: false, … })`, and the completion module adds its own keymap at `Prec.highest`, placed **before** the chat's own keymap in `chatInputExtensions` (within one precedence the earlier extension runs first): Enter and Tab → `acceptCompletion`, Up/Down/PageUp/PageDown → `moveCompletionSelection`, Escape → `closeCompletion`, Ctrl-Space → `startCompletion`. Enter and Tab return false while `view.composing`, so a composition is never confirmed into a pick. Each returns false with the picker closed, so every key keeps today's meaning then (Tab keeps moving the focus).
- **Guard in the chat's bindings:** `acceptCompletion` and `moveCompletionSelection` return false during the picker's first 75 ms (`interactionDelay`) or when no row is selected, and the key would then fall through to "send" or "recall". So each chat binding first checks `completionStatus(view.state) === 'active'`: Enter (all four), Up and Down return **true** (handled, nothing happens), Escape returns false without calling `keys.escape()` (no turn is stopped). `chatInputBindings` gets this check; `ChatInputKeys` and `PromptInput` do not change.
- **Composition:** unchanged for the chat's keys (their `view.composing` check stays); the picker's Enter and Tab check `view.composing` too (above). Covered by the existing composition test, one with the picker open, and a UI check with an input method.
- **Escape with a running turn and an open picker:** the first Escape closes the picker only; the second stops the turn (spec: "Keys act on the note picker while it is open").

*Alternatives:* the default `completionKeymap` (`defaultKeymap: true`) — no composition check on its Enter, and no Tab. The chat's keymap lowered to `Prec.high` — Enter would fall below `closeBracketsKeymap` and any keymap Obsidian adds at `Prec.highest`; the guard keeps today's order for everything else.

### Decision 6 (Accepted). Paths and headings a link cannot carry

A note whose path holds `[`, `]`, `|`, `#` or `^` is not offered: `noteLink()` gives such a note as a backticked path, which is not a link the user's message renders and which `[[`…`]]` cannot hold. A heading holding one of those characters is not offered either (Obsidian rewrites such headings in its own links; that rule is not public API). This is Obsidian's own behaviour (such notes and headings cannot be wikilinked), not a gap (Christoph, re-brief thread 2026-12-05); no known gap is recorded for it.

### Decision 7 (Q7, Accepted). The picker reuses the chat's `NoteNameIndex`

The picker's `notes()`, `identity()` and `pathsIgnoringCase()` come from the one `plugin.noteNames` (a new `NoteNameIndex.notes()` returns the real-case paths it was built from, `readonly string[]`, rebuilt with the index). So the vault is listed once per vault event, the picker's labels equal those of every other surface (rows and inserted links differ by folder parts exactly where the chat's labels do), and a rename invalidates both. The label shown in a row is the label written into the link.

### Decision 8 (Q5, Accepted). "Auto pair brackets"

- **Read:** `readAutoPairBrackets(app)` in `note-link-completion.ts` reads `app.vault.getConfig('autoPairBrackets')` (not in the public typings; called through a narrow cast). A boolean is used as is. A missing method, a throw or a non-boolean gives **on** (Obsidian's default) and one `chat-session` warn per chat view.
- **When:** at each state creation (mount, `setText`, `clear`: after every send) and each time the input gains focus. The pairing lives in a `Compartment`; on focus it is reconfigured only when the value changed. A change in Obsidian's settings applies the next time the user clicks or tabs into the chat input.
- **What:** `closeBrackets()` plus `closeBracketsKeymap` (Backspace between a pair deletes both), with `EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{', '`'] } }])` so quotes are never paired. Off: neither is installed.
- With pairing off `[[` gives `[[` and the picker; the insert brings `]]` itself (Decision 2).

*Alternative:* read once per view — a change would need the chat reopened. Read per keystroke — a private-API call per key for no gain.

### Decision 9. No ADR

The link form is ADR 0032's; the editor and the use of `@codemirror/autocomplete` for pickers are ADR 0030's ("The `/` menu, `@` mentions … extend this editor with CodeMirror extensions (… `@codemirror/autocomplete` …)"). The shared note source is a core module that `note-mentions` reuses; it constrains no capability beyond chat-session, and it can change with its one future caller. No ADR is drafted.

### Decision 10. Undo and what is sent

- A pick is one transaction (`userEvent: 'input.complete'`), so one Undo returns the input to the typed `[[Proj`; Redo brings the link back. The undo history stays as today (`chat-input.ts` `history()`).
- Nothing is rewritten before sending (R2): Enter sends `input.text` as today. Up recall, Edit, take-back and resume all see `[[Folder/Note|Label]]`.

### Decision 11 (Accepted). The picker's key exception is one added requirement, not four modified ones

The brief allowed MODIFIED requirements where Enter, Up/Down or Escape need "unless the note picker is open". Copying "The user sends a message from the chat input", "Cancel stops the chat turn on the CLI", "Up and Edit return queued messages to the input" and "Up and Down recall earlier prompts" whole with one added sentence each pushes three of them over `openspec validate --strict`'s 500-character limit (a warning, which fails `--strict`). Instead the added "Keys act on the note picker while it is open" states the exception once, with a scenario per key and one that the keys behave as before once the picker is closed. The four requirements stay as they are; their behaviour with the picker closed is unchanged. Gate P kept this form.

## Libraries considered

| Library | Use | Verdict |
| --- | --- | --- |
| `@codemirror/autocomplete` | `autocompletion`, `acceptCompletion`, `moveCompletionSelection`, `closeCompletion`, `startCompletion`, `completionStatus`, `closeBrackets`, `closeBracketsKeymap`, `CompletionContext` | **Picked.** Obsidian provides it at runtime (Obsidian's sample plugin lists it as an external); one instance shared with Obsidian; ADR 0030 names it. New entry in `EXTERNALS` and `tests/build-externals.test.cjs`; AGENTS.md's Externals pitfall names it |
| Obsidian `EditorSuggest` | Obsidian's own `[[` suggester API | Rejected: works only inside Obsidian's Markdown editors (`MarkdownView`), not a plain `EditorView` |
| Obsidian `AbstractInputSuggest` | Suggestions for `<input>` / contenteditable elements | Rejected: attaches to a DOM input, does not know CodeMirror's selection, undo history or keymap order |
| A home-made popup | — | Rejected: keyboard, ARIA, positioning and scrolling written again |

**Version.** Dev dependency `@codemirror/autocomplete` **6.20.4**, exact, like `state`, `view` and `commands`. `npm view @codemirror/autocomplete@6.20.4 dependencies` (2026-12-05): `@codemirror/state ^6.0.0`, `@codemirror/view ^6.17.0`, `@codemirror/language ^6.0.0`, `@lezer/common ^1.0.0`; the pinned `state` 6.7.6 and `view` 6.43.13 (`obsidian` 1.14.4's peers) satisfy them, and `language` and `@lezer/common` are already externals. The version Obsidian 1.15.1 ships cannot be read from its bundle (minified, no version string); 6.20.4 is the newest release and its API used here (`filter: false`, `displayLabel`, `addToOptions`, `completionStatus`, `interactionDelay`) exists since 6.x versions well before Obsidian 1.15. Task 1.1 checks in the dev Obsidian that `require('@codemirror/autocomplete')` gives every export the change uses. Risk accepted as for `commands` (ADR 0030 Consequences).

## Log points

All from `chat-session` (`host.log('chat-session')`); no line per keystroke; the input's text, note names, paths, labels and headings are never logged.

| Source | Level | Text | Details | Redaction | Where (planned) | Test |
| --- | --- | --- | --- | --- | --- | --- |
| chat-session | debug | `Note link inserted from the picker` | `{ kind: 'note' \| 'heading' }` | no name, path or label | `src/ui/chat/note-link-completion.ts`, the completion's `apply` | `tests/note-link-completion.test.cjs`: apply a note and a heading option to a state; one debug line each with only `kind` |
| chat-session | warn | `Could not list notes for the note picker` | `{ error }` | the logger's redaction of `error`; no path | `src/core/notes/note-picker.ts`, rebuild of the cache (`deps.notes()` or `inScope` throws); the picker shows nothing; at most once until the next `invalidate()` | `tests/note-picker.test.cjs`: throwing `notes()`; empty result, one warn, a second query no second warn, after `invalidate()` a new failure warns again |
| chat-session | warn | `Could not read "Auto pair brackets"; pairing stays on` | `{ error? }` (`error` only when the read threw) | — | `src/ui/chat/note-link-completion.ts` `readAutoPairBrackets`; once per chat view | `tests/note-link-completion.test.cjs`: missing `getConfig`, throwing, non-boolean → true and one warn; a second read no second warn |

The existing `Note name index rebuilt` debug line (`note-identity.ts`) still marks each rebuild of the shared index. Errors thrown by the completion source itself are caught by CodeMirror's completion plugin (logged to the console by CodeMirror); the source catches its deps' errors through the picker, so this path is not expected.

## Evidence: requirements this change touches, tests first

| Requirement (chat-session) | Today | Planned | Test |
| --- | --- | --- | --- |
| The user sends a message from the chat input (Enter sends) | `src/ui/chat/chat-input.ts:44-49`, `prompt-input.ts:66-70` | `chat-input.ts` `chatInputBindings`: Enter returns true without `keys.enter()` while `completionStatus` is `active` | `tests/chat-input.test.cjs:92` (exists, binding level); new before code: Enter through the whole keymap of `chatInputState` with the new extensions sends with the picker closed; with `completionStatus` mocked `active`, no `enter` call |
| Cancel stops the chat turn on the CLI (Escape) | `chat-input.ts:51`, `prompt-input.ts:71-74` | Escape skips `keys.escape()` while the picker is open | `tests/chat-input.test.cjs:117` (exists); new: closed → `escape` called; open → not called |
| Up and Edit return queued messages / Up and Down recall earlier prompts | `chat-input.ts:52-53`, `prompt-input.ts:75-88`, `input-keys.ts` | Up/Down return true without `keys.up()/down()` while open | `tests/chat-input.test.cjs:123`, `tests/prompt-input.test.cjs:50,65` (exist); new: closed → handler called; open → not called |
| Enter that confirms a composition does not send | `chat-input.ts:44,52-53` | unchanged | `tests/chat-input.test.cjs:102` (exists); new: with the new extensions loaded, composing → no call, also with the picker open |
| The chat input supports undo and redo | `chat-input.ts:58`, `chatInputState` | unchanged; a pick is one undo step | `tests/chat-input.test.cjs:55,65` (exist); new before code: the same with the new extensions loaded; after 2.x/3.x: undo after a pick returns `[[Proj` |
| Keymap order | `chat-input.ts:59-60` | completion keymap first, then ours, then history and standard | `tests/chat-input.test.cjs:131` changes: the first layer is the completion keymap, ours the next `Prec.highest` layer; code-editor keys stay unbound |
| The user's message keeps the text as typed | `send-flow.ts` (sends `input.text`) | unchanged | covered by existing send-flow tests; manual check 7 |

Tests drive keys through the state's keymap facet in precedence order (a helper that runs the first matching binding returning true), on the real `@codemirror/state`, `view`, `commands` and `autocomplete`; "picker open" is `completionStatus` replaced through `loadSource` mocks, since an open completion needs a live `EditorView`.

## Risks / Trade-offs

- [Obsidian ships a different `@codemirror/autocomplete`] → Its API used here is old and stable; task 1.1 checks the exports in the dev Obsidian; a runtime change shows in UI checks (ADR 0030).
- [The picker's tooltip clips at the sidebar's bottom edge] → CodeMirror places it above the caret when there is no room below; checked in the UI checks.
- [A 75 ms window after the picker opens where Enter does nothing] → Better than sending a half-typed link; invisible in practice.
- [A large vault: first `[[` after a vault event rebuilds the list] → One pass over `getMarkdownFiles()` plus one scope check per note, as the index rebuild already does; afterwards per keystroke one fuzzy pass.
- [Obsidian's "Auto pair brackets" is private API] → Read defensively, default on, one warn.

## Migration Plan

None: no setting, no stored data. Rollback is reverting the change.

## Open Questions

None. Q1 to Q7 are settled by Decisions 5, 1, 2 and 3, 4, 8, 3 and 7, accepted at gate P (Christoph, gate P 2026-12-05, all as recommended), as are Decisions 6 and 11.
