# Proposal: codemirror-input

## Why

The chat's message input is a plain `<textarea>` (`src/chatView.ts`). The next chat changes need more than a textarea can give: the `/` menu needs an autocomplete popup anchored at the caret, and `@note` mentions need atomic inline chips that delete as one unit. Obsidian already ships CodeMirror 6, and the plugin already runs the write diff (`@codemirror/merge`) on Obsidian's shared instances. Swapping the input on its own, first, keeps those later changes small and lets this one be checked as "nothing the user does changed".

## What Changes

- The chat input becomes a **plain CodeMirror 6 editor** built on the CodeMirror copies Obsidian provides, behind a small input module in `src/ui/chat/`. `chatView.ts` only wires it; the key decisions stay in `src/core/chat/input-keys.ts`.
- **Same behaviour as today:** Enter sends (or queues while a turn runs), Shift+Enter adds a line, Escape stops; Up takes back the queue and Up/Down recall earlier prompts only on the first/last text line with nothing selected; the input grows with its text between today's minimum and maximum height and then scrolls; the placeholder "Type a message..."; spellcheck; Edit, take-back and recall put the text in with the caret at the end and the focus in the input; the approval card still sees the input as busy while it has focus and text.
- **Undo and redo** in the input come from CodeMirror's history instead of the browser's. As today, text the plugin puts in (send clears the input, recall, Edit, take-back) starts a fresh history, so Undo never brings back a sent message.
- **Composition:** Enter that confirms an input-method composition (for example Japanese or Chinese input, or a dead key) no longer sends the message. Today's textarea handler does not check composition (see Known gaps).
- `@codemirror/commands` (history, standard keymap) is added to the bundle's externals, like `@codemirror/state` and `view`; a dev dependency gives its types. `@codemirror/autocomplete` and `@codemirror/lang-markdown` are not added.
- One `chat-session` error log line when the editor cannot be created; no input text is ever logged. No textarea fallback.
- An ADR (0030, **Accepted** by Christoph on 2026-12-03): the chat input is a CodeMirror 6 editor on Obsidian's shared instances behind one input module; the `/` menu and `@` mentions extend it with CodeMirror extensions, not with a second editor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: two added requirements. "Enter that confirms a composition does not send" states the composition rule (today's textarea does not keep it, see Known gaps). "The chat input supports undo and redo" states what Undo and Redo do in the input, including that text put in by the plugin starts a fresh history. Every existing chat-session requirement that touches the input ("The user sends a message from the chat input", the queue's Up and Edit, Up/Down recall, the text kept as typed) holds unchanged and needs no delta.

No delta for `chat-controls` ("Edit removes the message and the ones after it and returns its text to the input" holds as written), `tool-permissions` (the card's keys and the "input busy" rule hold) or `vault-context` (the chip row above the input and the selection chip restored by take-back hold).

No settings are added or changed (`plugin-settings`). Log output (`diagnostics-logging`) gains one `chat-session` error line, "Could not create the chat input", with the error as details.

## Out of scope

- The `/` menu and `@codemirror/autocomplete`; `@note` mentions and atomic chips; wikilink autocompletion.
- Dropping notes onto the input (`context-drop`) and `context-pins` (both come after this change, so drop is built once against the editor).
- Markdown highlighting in the input (`@codemirror/lang-markdown`).
- A textarea fallback.
- The inline-edit popup (`src/inlineEditPopup.ts`), the rename field and the history picker.
- Any new keyboard shortcut.
- Up/Down on visual (wrapped) lines instead of text lines.

## Known gaps

The register is kept outside this repo and updated after the merge.

- Fixed by this change: none known.
- Found, fixed here (to confirm in VERIFY, human if the MCP cannot drive an input method): **chat-session "Enter that confirms an input-method composition sends the message"**. `onInputKeydown` in `src/chatView.ts` checks `isComposing` only for Up and Down, so on macOS, where the confirming Enter arrives as `key: 'Enter'` with `isComposing: true`, the half-composed text is sent. New status: fixed.
- Found, not fixed: **plugin "`minAppVersion` 0.16.3 is older than the CodeMirror the plugin needs"**. The write diff (`@codemirror/merge` 6.13) already runs on Obsidian's CodeMirror instances, which Obsidian 0.16.3 ships in older versions; this change adds nothing newer than what the diff needs (design.md Decision 9), so `minAppVersion` stays. New status: open.

## Impact

- Code: new `src/ui/chat/chat-input.ts`; `src/chatView.ts` (input row, keys, recall, take-back, Edit's `putInInput`, send, focus, `chatInputBusy`, `hasDraft`, `onClose`); `styles.css` (`.copilot-chat-input*`); `build.js` (`EXTERNALS`).
- Tests: new `tests/chat-input.test.cjs` and `tests/helpers/fake-chat-input.cjs`; `tests/chat-turns.test.cjs` and the other tests that load `chatView.ts` move from `chat.inputElement` to the input module's fake; `tests/build-externals.test.cjs`.
- Dependencies: dev dependency `@codemirror/commands` 6.11.2 (types; the runtime copy is Obsidian's).
- Docs: `docs/architecture.md`, `AGENTS.md` (Externals pitfall), ADR 0030 (Accepted).
