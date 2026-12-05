# Proposal: note-link-input

## Why

Since `note-link-display` (ADR 0032) every note the plugin shows is `[[Folder/Note|Label]]`, since `note-link-tools` the agent's vault tools take a link, and since `user-message-markdown` a `[[Note]]` the user types renders as a link in the sent message. A link in a prompt points the agent at one note precisely. But in the chat input the user must type the full path from memory: there is no note picker, and `[` is not auto-closed, unlike in Obsidian's editor (the input is a CodeMirror 6 editor since `codemirror-input`, ADR 0030).

This change also lays the ground for `note-mentions`, a later change where `@` reuses the same note source and completion to attach a note. `[[` refers (the link stays in the text and the agent reads the note with its tools if it needs to); `@` attaches (Christoph, 2026-12-03). Nothing of `@` is built here.

## What Changes

- **Typing `[[` in the chat input opens a note picker**, as in Obsidian's editor. It lists the Markdown notes inside "Allowed folders" (the notes the agent can read), fuzzy-matched on name and path, at most 20: notes whose name starts with the typed text first, in dictionary order, then other notes whose name matches, best first, then notes that match only through their folder, best first. Each row shows the note's shortest unique label on its first line and its folder dimmed on a second line below it, like Obsidian's own link suggester (no folder line for a note at the vault root); never `.md`.
- **Picking a note inserts its canonical labeled link** `[[Folder/Note|Label]]`, from `note-identity.ts` (ADR 0032), caret after `]]`. Enter and Tab pick, Up and Down move in the list, Escape closes it. While the picker is open these keys do not send, queue, recall a prompt, take back the queue or stop a turn.
- **`#` after the note name lists that note's headings**; picking one inserts `[[Folder/Note#Heading|Label > Heading]]`. Aliases and block links are not offered.
- **The input auto-pairs `[`, `(`, `{` and backticks**, as Obsidian's editor does, following Obsidian's "Auto pair brackets" setting (on when it cannot be read). Quotes are never paired. `[[` with pairing on gives `[[]]` with the caret inside and the picker open.
- **What is sent stays the text as typed**, label included. The tools already ignore `|Label`; the sent message renders the link showing its label; Up recall, Edit and resume see the text as typed.
- `@codemirror/autocomplete` becomes an external Obsidian provides (like `@codemirror/commands`), with a dev dependency pinned for its types.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: six added requirements: the `[[` note picker, picking inserts the canonical link, heading links, keys act on the open picker, auto-pairing, and the picker's log lines. The four existing key requirements ("The user sends a message from the chat input", "Cancel stops the chat turn on the CLI", "Up and Edit return queued messages to the input", "Up and Down recall earlier prompts") are not modified: the added "Keys act on the note picker while it is open" states the exception in one place, and its scenarios name each key (design.md Decision 11).

## Settings and log output

- No settings are added or changed (plugin-settings untouched); no migration. The change reads Obsidian's own "Auto pair brackets" (`vault.getConfig('autoPairBrackets')`, not in the public typings) and never writes it.
- Log output (diagnostics-logging), all from source `chat-session`: one debug line when a link is inserted from the picker (its kind, `note` or `heading`, no name, path or label); one warn line when the note list could not be read (the picker shows nothing), at most once until the vault or "Allowed folders" change, and one when "Auto pair brackets" could not be read (pairing stays on), at most once per chat view. Nothing per keystroke; the input's text is never logged (design.md, Log points).

## Out of scope

- `@` mentions and context chips (`note-mentions`).
- A label pill or any styling of a link in the input while typing (`note-link-input-pills`, before `note-mentions`); the input shows `[[Folder/Note|Label]]` as text.
- Aliases (`getLinkSuggestions` is not public API), block links `#^id`, links to non-Markdown files (attachments, canvas), the `/` menu.
- Recently opened notes first for an empty query (design.md Q3).

## Known gaps

- **Partly fixed:** chat-session · "Note links not covered by note-links: bare paths and note names in prose or inline code …, links in the chat input while typing, and links in reasoning text, todo items and approval-card headers stay plain text. … · open (partly fixed by note-link-tools, note-link-guidance)". Typing a link in the chat input now gets a picker. The link in the input is still shown as plain text while typing (`note-link-input-pills`). New status: open (partly fixed by note-link-tools, note-link-guidance, note-link-input).
- **Found (candidate):** chat-session: a link in the chat input is not styled as a link and shows its full target and label while typing (`note-link-input-pills`). Confirmed by Christoph, gate V 2026-12-05: the input shows the full target while typing.
- **Found (accepted risk):** the `@codemirror/autocomplete` version Obsidian ships at runtime cannot be read from the app bundle; the dev dependency is pinned to a version whose peers match Obsidian's declared `state` and `view` (design.md, Libraries). A changed export shows in the UI checks, not in `npm test`, as for `@codemirror/commands` (ADR 0030).
- APPLY and VERIFY add any further gaps they find in `tasks.md`.

## Impact

- Code: `src/core/notes/note-picker.ts` (new, pure: the link query at the caret, note and heading suggestions, the inserted text); `src/core/notes/note-identity.ts` (`NoteNameIndex.notes()`); `src/core/ports/vault.ts` and `src/adapters/obsidian/vault.ts` (`prepareFuzzy`, Obsidian's `prepareFuzzySearch`); `src/ui/chat/note-link-completion.ts` (new: the CodeMirror completion source and the auto-pairing extension); `src/ui/chat/chat-input.ts` (extensions, keys yield to an open picker); `src/ui/chat/chat-view.ts`, `src/ui/chat/chat-view-host.ts` and `src/main.ts` (wiring: the shared `NoteNameIndex`, the scope check, headings, fuzzy search, the setting); `styles.css` (the two-line rows with the dimmed folder).
- Tests: `tests/chat-input.test.cjs`, new `tests/note-picker.test.cjs` and `tests/note-link-completion.test.cjs`, `tests/build-externals.test.cjs`, `tests/helpers/fake-vault.cjs` and `tests/helpers/fake-chat-host.cjs`, and the `mocks` of tests that load `chat-view.ts` or `main.ts`.
- Build: `@codemirror/autocomplete` in `EXTERNALS` (`build.js`) and as an exact dev dependency.
- Docs: `docs/architecture.md` (the picker's note source, the completion extension, externals), AGENTS.md (Externals pitfall). No ADR (design.md, Decision 9).
