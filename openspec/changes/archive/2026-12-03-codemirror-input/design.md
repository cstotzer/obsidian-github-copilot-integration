# Design: codemirror-input

## Context

The chat input is a `<textarea>` built in `CopilotChatView.onOpen()` (`src/chatView.ts:339`). The view touches it directly in nine places: the `input` and `keydown` listeners (`onInput`, `onInputKeydown`, ~345–398), `applyRecall` (~403), `takeBack` (~424), `putInInput` for Edit (~823), `handleSendMessage` (~976), `resizeInput` (~1284, sets `--copilot-chat-input-height` from `scrollHeight`), `setContextAndFocus` (~1292), and the two callbacks `chatInputBusy` (the approval card, ~166) and `hasDraft` (Edit, ~807). The key decisions are already in core: `src/core/chat/input-keys.ts` (`caretOf`, `upAction`, `downAction`; text lines split at `\n`), `queue.ts` (`takeBackText`) and `prompt-history.ts` (`PromptWalk`) take strings and caret facts only. prompt-recall's design (Decision 4, archived 2026-12-02) listed what a CodeMirror input has to wire: a keymap, caret facts from the selection, a recall transaction, an update listener that ends the walk, and composition.

The write diff (`src/ui/chat/renderers/diff-view.ts`) already builds an `EditorView` on Obsidian's `@codemirror/state` and `view` (externals in `build.js`, checked by `tests/build-externals.test.cjs`). Tests transpile `src/**/*.ts` and run in `node --test` without a DOM; `tests/chat-turns.test.cjs` drives the input through `chat.inputElement`, a plain object with `value`, `selectionStart`, `selectionEnd`, `focus()` and `setCssProps()` (68 uses), and calls `chat.onInputKeydown(event)` directly.

## Goals / Non-Goals

**Goals:**
- Replace the textarea with a CodeMirror 6 editor with no change in what the user does (proposal, What Changes), plus CodeMirror undo/redo and a composition-safe Enter.
- One small input module in `src/ui/chat/` that the later `/` menu and `@` mentions extend with extensions.
- Keep `input-keys.ts`, `queue.ts` and `prompt-history.ts` as the decision points, unchanged.
- Tests for every touched requirement, first against the textarea, then against the module.

**Non-Goals:**
- Everything in proposal.md "Out of scope", in particular autocomplete, chips, drop, Markdown highlighting and visual-line Up/Down.

## Decisions

Decisions 1 to 7 are **accepted** (Christoph, BRIEF thread 2026-12-03, picks 1–7). Decisions 8 to 15 are **accepted by Christoph on 2026-12-03** (gate-P thread, "all picks ok"), Decision 10 with `standardKeymap` in place of `defaultKeymap` (finding F1).

### 1. Order (accepted)

This change goes before `context-pins` and `context-drop`, so dropping on the input is built once, against the editor. Pins and drop are not part of it.

### 2. A plain CodeMirror 6 `EditorView` on Obsidian's instances (accepted)

The input is an `EditorView` built from `@codemirror/state`, `@codemirror/view` and `@codemirror/commands`, all external, so the plugin uses the one copy Obsidian loads, as the diff view does. `@codemirror/commands` is added to `EXTERNALS` and to `tests/build-externals.test.cjs` (the bundle holds no copy of it). Rejected: Obsidian's own embedded Markdown editor (private API, brittle across Obsidian updates); a textarea with an overlay (cannot hold atomic chips).

### 3. No Markdown highlighting (accepted)

The input stays plain text: no language extension. `@codemirror/lang-markdown` stays out (it pulls in `lang-html` and `autocomplete`; rejected for the diff view for the same reason).

### 4. Behaviour parity (accepted)

Enter sends or queues, Shift+Enter adds a line, Escape stops; Up takes back the queue and Up/Down recall only on the first/last text line with nothing selected (`input-keys.ts` keeps deciding); growth between today's minimum and maximum height, then scrolling; placeholder "Type a message..."; spellcheck as today; composition never sends; Edit, take-back and recall put the text in with the caret at the end and the focus. Undo/redo come from CodeMirror's `history()`. Tests for the touched requirements are written first against the textarea.

### 5. ADR 0030, Accepted (accepted)

[ADR 0030](../../../docs/adr/0030-the-chat-input-is-a-codemirror-editor-on-obsidians-instances.md): the chat input is a CodeMirror 6 editor on Obsidian's shared instances, behind one input module in `src/ui/chat/`; the `/` menu and `@` mentions extend it with CodeMirror extensions, not with a second editor. It constrains the next three changes, so it is an ADR, drafted as Proposed and **accepted by Christoph on 2026-12-03**; this design links to it instead of repeating it.

### 6. Logging (accepted)

Source `chat-session` (ADR 0015), from the input module. One log point, at error, when the editor cannot be created (Decision 14). The input's text is never logged at any level. No textarea fallback.

### 7. Scope (accepted)

Full flow. Only the chat's message input; the inline-edit popup, the rename field and the history picker stay as they are.

### 8. The input module's API (accepted by Christoph on 2026-12-03, Q1)

New `src/ui/chat/chat-input.ts`:

```ts
export interface ChatInputKeys {
  /** Enter (also Mod-, Ctrl- and Alt-Enter, as today) outside a composition. True: handled. */
  enter(): boolean;
  /** Escape. The return value is ignored: Escape always continues to CodeMirror and the document. */
  escape(): void;
  /** Up/Down without modifiers, outside a composition. True: handled (no caret move). */
  up(): boolean;
  down(): boolean;
}

export interface ChatInputOptions {
  placeholder: string;
  keys: ChatInputKeys;
  /** The user changed the text (typing, paste, cut, undo); never called for setText()/clear(). */
  onEdit(): void;
  log: Log;            // logger.forSource('chat-session')
}

export interface ChatInput {
  readonly text: string;
  /** Replaces the text, caret at the end, fresh undo history (Decision 10). Does not focus. */
  setText(text: string): void;
  /** setText(''). */
  clear(): void;
  caret(): InputCaret;  // from core input-keys.ts (Decision 12)
  hasFocus(): boolean;
  focus(): void;
  destroy(): void;
}

/** Builds the editor inside `parent`; null, with an error line in `parent` and one log line, when it cannot. */
export function mountChatInput(parent: HTMLElement, options: ChatInputOptions): ChatInput | null;
```

`chatView.ts` keeps `private input: ChatInput | null` in place of `inputElement`. Its callers map one to one: `applyRecall` and `takeBack` → `setText` then `focus` (take-back) as today; `putInInput` → `setText` + `focus`; `handleSendMessage` → `input.text`, then `clear()`; `setContextAndFocus` → `focus()`; `chatInputBusy` → `hasFocus() && text.trim() !== ''`; `hasDraft` → `text.trim() !== ''`. `resizeInput()` and `onInput()`'s resize go away (Decision 11); `onEdit` ends the prompt walk. `onInputKeydown(e)` becomes `onInputKey(key: 'Enter' | 'Escape' | 'ArrowUp' | 'ArrowDown'): boolean`, which `ChatInputKeys` calls; the body keeps today's logic with `input.caret()` in place of `caretOf(value, selectionStart, selectionEnd)`. `onClose()` calls `this.input?.destroy()` and sets it to null, next to `statusLine.destroy()`.

The shape is small and plain, so `tests/helpers/fake-chat-input.cjs` can be a plain object with `text`, a settable selection, `focused` counting `focus()` calls and `caret()` through the real `caretOf` (Decision 15).

Alternatives: exposing the `EditorView` to the view (couples `chatView.ts` to CodeMirror and makes the fake large); events instead of `ChatInputKeys` callbacks (the keymap needs a synchronous "handled" answer).

### 9. `@codemirror/commands` version and `minAppVersion` (accepted by Christoph on 2026-12-03, Q7)

Dev dependency `@codemirror/commands` **6.11.2**, exact, like `state` and `view`. Checked with `npm view @codemirror/commands@6.11.2 dependencies` on 2026-12-03: it needs `@codemirror/state ^6.7.0`, `@codemirror/view ^6.27.0`, `@codemirror/language ^6.0.0` and `@lezer/common ^1.1.0`. The pinned `state` 6.7.6 and `view` 6.43.13 (the versions `obsidian` 1.14.4 declares as peers) satisfy the first two, so the types match. `@codemirror/language` and `@lezer/common` are already in `EXTERNALS` (`build.js:106-107`), so the bundle still holds no copy of any of the four. At runtime Obsidian's own copies are used.

The editor uses only API that exists since CodeMirror 6.0: `EditorView`, `EditorState`, `keymap`, `Prec`, `placeholder`, `EditorView.lineWrapping`, `EditorView.contentAttributes`, `EditorView.updateListener`, `Transaction.userEvent`, `history`, `historyKeymap`, `standardKeymap`, `insertNewline`. Nothing is newer than what the diff view (`@codemirror/merge` 6.13) already requires, so `minAppVersion` stays at 0.16.3. That `minAppVersion` is already older than what the diff view needs is recorded as a found gap (proposal), not fixed here.

### 10. Keys inside CodeMirror (accepted by Christoph on 2026-12-03, Q2)

One `keymap` at `Prec.highest`, so it runs before `standardKeymap` and `historyKeymap` (the later `/` and `@` menus go above it with their own `Prec.highest` keymap registered earlier, or the arrows check the menu state; prompt-recall Decision 4 asked for that order):

| Key | Binding | Returns |
| --- | --- | --- |
| `Enter`, `Mod-Enter`, `Ctrl-Enter`, `Alt-Enter` | `view.composing` → `false`; else `keys.enter()` | `true` |
| `Shift-Enter` | `insertNewline` (no indent copying, like a textarea) | `true` |
| `Escape` | `keys.escape()` | `false`: the plugin's document-level Escape handler still runs, as today (no `preventDefault` today); `standardKeymap` binds nothing to Escape, so no CodeMirror command runs (`defaultKeymap`'s `simplifySelection` is not loaded) |
| `ArrowUp` / `ArrowDown` | `view.composing` → `false`; else `keys.up()` / `keys.down()` | the handler's answer; `false` lets `standardKeymap`'s `cursorLineUp/Down` move the caret |

Today any Enter without Shift sends, including with Cmd, Ctrl or Alt; the extra bindings keep that. CodeMirror's key names match only the exact modifiers, so `Shift-ArrowUp` (extend selection) and `Mod-ArrowUp` (document start) keep CodeMirror's default, as `onInputKeydown` does today. CodeMirror skips keymaps for key events during composition (keyCode 229), and the explicit `view.composing` check covers the confirming Enter that macOS sends as `key: 'Enter'` with `isComposing: true`; this fixes the found gap (proposal).

The editor loads `keymap.of([...historyKeymap, ...standardKeymap])`. `historyKeymap` adds `Mod-z` (undo), `Mod-y` and `Mod-Shift-z` (redo), and the selection-undo keys. `standardKeymap` brings the usual caret, selection and deletion keys a textarea has (arrows, Home/End, Page Up/Down, word moves and deletes, `Mod-a` selects the input's text). `defaultKeymap` is not used (finding F1, accepted by Christoph on 2026-12-03): it is `standardKeymap` plus code-editor bindings the textarea never had (move or copy line with Alt/Shift-Alt-Up/Down, add cursor, syntax moves, Escape `simplifySelection`, `Mod-Enter` blank line, select line, `Mod-[`/`Mod-]` indent, `Shift-Mod-k` delete line, `Mod-/` and block comments, tab-focus mode), and the change adds no keyboard shortcut. A test checks that those keys stay unbound. `indentWithTab` is not added either, so Tab moves the focus out of the input, as from the textarea.

**Text set by the plugin starts a fresh history.** `setText()` replaces the editor's state with `EditorState.create({ doc: text, selection: EditorSelection.cursor(text.length), extensions })` through `view.setState()`. That drops the undo history, as setting `textarea.value` does in Chromium today, so Undo right after a send does nothing, and after a recall or Edit it goes back no further than the text that was put in (spec "The chat input supports undo and redo"). `setState` does not run update listeners, so `onEdit` is not called and the walk is not ended by the plugin's own write; this replaces prompt-recall Decision 4's `"input.recall"` annotation with something simpler. Rejected: a normal transaction kept in history (Undo after a send would bring the sent text back); `addToHistory: false` (the old history then maps onto a replaced document and undoes into nonsense).

### 11. Growth and styling (accepted by Christoph on 2026-12-03, Q4)

Classes in `styles.css` with Obsidian's CSS variables, not `EditorView.theme`: the theme then follows light/dark and the user's interface font with no JavaScript, and all of the chat's styles stay in one file. The editor gets the class `copilot-chat-input` on its wrapper (`EditorView.editorAttributes`), and the rules move from the textarea to the editor:

- `.copilot-chat-input` (`.cm-editor`): `flex: 1`, background, border, radius, `min-height: 40px`; `.copilot-chat-input.cm-focused`: `outline: none`, accent border (today's `:focus` rule).
- `.copilot-chat-input .cm-scroller`: `max-height: 200px; overflow-y: auto`, `font-family: var(--font-interface)`, `font-size: var(--font-ui-medium)`, line height as today.
- `.copilot-chat-input .cm-content`: today's padding (`var(--size-4-2)`), `caret-color: var(--text-normal)`; `.cm-placeholder`: `color: var(--text-faint)`.

A CodeMirror editor without a fixed height grows with its content, so the scroller grows up to 200px and then scrolls. `resizeInput()`, the `scrollHeight` measurement and the `--copilot-chat-input-height` variable are removed. `EditorView.lineWrapping` wraps long lines as the textarea does. `EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'on', autocapitalize: 'off', 'aria-label': 'Message' })`: CodeMirror turns spellcheck off by default, and a textarea has it on. The rules are scoped under `.copilot-chat-input`, so Obsidian's own `.cm-editor` rules for Markdown views are not matched or changed; the UI check looks for leaks both ways.

### 12. Where `caretOf` gets its input (accepted by Christoph on 2026-12-03, Q5)

The module calls core's `caretOf(state.doc.toString(), main.from, main.to)`. CodeMirror stores lines without separators and `toString()` joins them with `\n`, so "text line" means exactly what it means today, and `input-keys.ts` stays the single place that says what a first or last line is. The input is short, so building the string per Up/Down costs nothing. Rejected: computing `onFirstLine`/`onLastLine` in the module with `doc.lineAt()` (a second definition to keep in step).

### 13. Obsidian's own hotkeys (accepted by Christoph on 2026-12-03, Q3)

No `Scope` (the view has none today) and no change in how keys leave the input. Obsidian's hotkey manager listens on the window: global commands (command palette, quick switcher, …) still fire with the focus in the input, as they do with the textarea. `editor:*` commands check for an active Markdown editor; the chat view is not one, so they are not run and the key reaches the input, as today. CodeMirror handles `Mod-z` inside its own content and stops it there, so Undo in the input never reaches a note (spec scenario "Undo does not touch the open note"). Paste inserts plain text (CodeMirror reads `text/plain`), Tab moves the focus (Decision 10), dragging text in or out works as CodeMirror's default; dropping files or notes stays as today's browser default and is changed only by `context-drop`. The UI check confirms `Mod-p`, `Mod-z` and Tab with the focus in the input.

### 14. Error handling and log point (accepted by Christoph on 2026-12-03, within Decision 6)

`mountChatInput` wraps the `EditorView` construction. On a throw it logs and renders one line in `parent`, "The chat input could not be created. See the log.", and returns null; `chatView.ts` already handles a null input (Send then does nothing, Up/Down are not bound). The error is translated into that line here, so the log point is here (docs/architecture.md, Events and errors).

| Source | Level | Text | Details | Where | Redaction |
| --- | --- | --- | --- | --- | --- |
| `chat-session` | error | Could not create the chat input | `{ error }` (the thrown error) | `src/ui/chat/chat-input.ts`, `mountChatInput` | No input text exists yet; the module never logs `text` at any level |

### 15. Tests without a DOM (accepted by Christoph on 2026-12-03, Q6)

Split the module so most of it runs on the real libraries in `node --test`:

- `chatInputState(text, options)` and `chatInputExtensions(options)` are pure and build on real `@codemirror/state` and `@codemirror/commands` (both installed; `EditorState` needs no DOM). Tests run `undo`/`redo` from `@codemirror/commands` against an `EditorState` (they are `StateCommand`s and need only `{ state, dispatch }`): undo typing, redo, no undo after `setText`, undo after a recall stops at the recalled text.
- The keymap's `run` functions are called with a small fake `{ state, composing, dispatch }`: Enter calls `keys.enter` and returns true; composing returns false and does not call it; Shift-Enter inserts `\n`; Escape calls `keys.escape` and returns false; Up/Down pass the handler's answer through.
- `mountChatInput` is tested with `@codemirror/view`'s `EditorView` replaced by a recording fake through `loadSource` mocks (as `tests/permission-diff.test.cjs` stubs the diff): `setText` puts the caret at the end, `onEdit` is called for a user `docChanged` update and not for `setText`, `destroy()` destroys, and a throwing constructor gives the error line, null and one `chat-session` error log line with the error and no text (recording logger).
- `chatView.ts` tests use `tests/helpers/fake-chat-input.cjs` through the mock `'./ui/chat/chat-input'`, added to the `mocks` of every test that loads `chatView.ts` (`chat-turns`, `conversation-baseline`, `settings-baseline`, `settings-plugin`).

The real `@codemirror/view` (which `@codemirror/commands` imports) loads in Node (`EditorView` and `keymap` defined; checked at gate P), so the pure tests need no stub of it.

**Evidence (planned):**

| Requirement | Planned code | Test |
| --- | --- | --- |
| chat-session "The user sends a message from the chat input" (Enter, Send, Shift+Enter, empty, while a turn runs) | `src/chatView.ts` `onInputKey('Enter')`, `handleSendMessage`; `src/ui/chat/chat-input.ts` keymap | `tests/chat-turns.test.cjs` (existing send/queue cases moved to the fake); `tests/chat-input.test.cjs` (Enter, Mod-Enter, Shift-Enter bindings; `defaultKeymap`-only keys unbound) |
| chat-session "Enter that confirms a composition does not send" | `chat-input.ts` keymap `view.composing` guard | `tests/chat-input.test.cjs`; UI check (k) |
| chat-session "Up and Edit return queued messages to the input" | `chatView.ts` `onInputKey('ArrowUp')`, `takeBack`, `editQueued` | `tests/chat-turns.test.cjs`, `tests/chat-queue.test.cjs`, `tests/queued-messages.test.cjs`; keymap pass-through in `tests/chat-input.test.cjs` |
| chat-session "Up and Down recall earlier prompts" | `chatView.ts` `onInputKey`, `applyRecall`; `onEdit` ends the walk | `tests/chat-turns.test.cjs`, `tests/prompt-history.test.cjs`; `onEdit` not called for `setText` in `tests/chat-input.test.cjs` |
| chat-session "The user's message keeps the text as typed" (recall) | `chatView.ts` `applyRecall` → `setText` | `tests/chat-turns.test.cjs` |
| chat-session "The chat input supports undo and redo" | `chat-input.ts` `history()`, `historyKeymap`, `setText` via `setState` | `tests/chat-input.test.cjs` (real `EditorState` + `undo`/`redo`); scenario "Undo does not touch the open note": UI check (h) |
| chat-controls "Edit … returns its text to the input" | `chatView.ts` `putInInput` → `setText` + `focus`; `hasDraft` | `tests/chat-turns.test.cjs`, `tests/message-edit.test.cjs` |
| tool-permissions card keys and "input busy" | `chatView.ts` `chatInputBusy` → `hasFocus() && text` | `tests/chat-turns.test.cjs` (existing case ~1716 moved to the fake); UI check (j) |
| vault-context selection chip restored by take-back; focus after "Send to Copilot Chat" | `chatView.ts` `takeBack`, `setContextAndFocus` | `tests/chat-turns.test.cjs` |
| Log point "Could not create the chat input" | `chat-input.ts` `mountChatInput` | `tests/chat-input.test.cjs` (recording logger) |

**Untested in `node --test`:** growth and scrolling, placeholder look, spellcheck underline, theme, real IME and real key routing through Obsidian's hotkey manager (Decision 13). They go to the UI checks in tasks.md (run in VERIFY).

### Libraries considered

| Library | Use | Decision |
| --- | --- | --- |
| `@codemirror/state`, `@codemirror/view` | the editor | Used (already external, Obsidian's copies) |
| `@codemirror/commands` 6.11.2 | `history`, `historyKeymap`, `standardKeymap`, `insertNewline` (not `defaultKeymap`, Decision 10) | New external; dev dependency for types (Decision 9) |
| `@codemirror/autocomplete` | the `/` menu | Later, with the `/` menu |
| `@codemirror/lang-markdown` | highlighting | Rejected (Decision 3) |
| Obsidian's embedded Markdown editor | the input | Rejected: private API (Decision 2) |
| textarea with an overlay | chips | Rejected: cannot hold atomic chips (Decision 2) |
| plain `contenteditable` | the input | Rejected: undo, selection, IME and paste would all be hand-written; CodeMirror already does them |
| Tiptap / ProseMirror | the input | Rejected: a second editor stack next to Obsidian's CodeMirror, bundled |

### Architecture (ADR 0011)

`src/ui/chat/chat-input.ts` is Obsidian UI and imports CodeMirror and core's `input-keys.ts` (ui → core is allowed). `src/core/chat/` is unchanged and imports no CodeMirror. `chatView.ts` only wires. No new port, no new folder. `docs/architecture.md` is updated (the `chatView.ts` entry, the `src/ui/chat/` list, the migration note that named "chat-commands brings the new input").

### Platforms

No platform differences: the editor runs in Obsidian's renderer on Windows, macOS and Linux alike. `Mod` is Cmd on macOS and Ctrl elsewhere (CodeMirror resolves it). The composition case is most visible on macOS (Decision 10).

## Risks / Trade-offs

- [Obsidian's CSS for `.cm-editor` leaks into the input, or ours into notes] → Every rule is scoped under `.copilot-chat-input`; UI check (g) compares the input and a note in both themes.
- [A later Obsidian ships a `@codemirror/commands` with a changed export] → Same exposure as `state`/`view` for the diff view; `npm run build` and the tests would not catch a runtime change, the UI check would. Accepted (ADR 0030).
- [`view.setState` per recall or send is heavier than a transaction] → The input holds a few lines; one state per keypress that recalls is negligible.
- [Undo can no longer step back over a recall to the draft] → As today with the textarea; Down past the newest prompt brings the draft back (chat-session).
- [Text lines, not visual lines, for Up/Down] → As today (prompt-recall Risks); visual lines stay out of scope.

## Migration Plan

No stored data or settings change. Rollback is reverting the change; nothing is migrated.
