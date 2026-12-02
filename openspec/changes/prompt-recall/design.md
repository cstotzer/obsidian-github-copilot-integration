# Design: prompt-recall

## Context

See proposal.md (Why). This change builds on `chat-queue`:

- `src/core/chat/input-keys.ts`: `caretOf(text, selectionStart, selectionEnd)` gives `{ onFirstLine, onLastLine, hasSelection }` (logical lines split at `\n`). `upAction(caret, queueLength)` returns `take-back-queue` or `default`.
- `src/chatView.ts`: the input's `keydown` handler dispatches `ArrowUp` (no modifier, not composing) on `upAction()`. `takeBack()` writes queued messages into the input, and `sendText()`/`runTurnFor()` is the one send path for typed, queued and played messages.
- The saved conversations (`settings.threads`, `ChatThread.messages`) hold each user message's text as typed (`content`), without the context or undo notes that went to the CLI.

## Goals / Non-Goals

**Goals:**
- The history and the walk are pure core models with unit tests. The view passes in only the text, "caret on first line", "caret on last line" and "selection", and writes back the text the model returns.
- Recall works after a restart, from the saved conversations.
- The CodeMirror input (roadmap row 15) can reuse the models unchanged.

**Non-Goals:**
- Saving a separate history (it is derived from the conversations), search, or recall of a prompt's context.

## Decisions

### D-e. Up only on the first line, Down only on the last line (roadmap, 2026-12-01)

Up acts only when the caret is on the input's first line and nothing is selected; Down only on the last line with nothing selected. Otherwise both keep their normal editing behaviour, so multi-line editing keeps working. As in `chat-queue`, lines are logical lines, and a key with Shift, Alt, Ctrl or Meta, or during IME composition, keeps its normal behaviour.

### Decisions D-a to D-d (chat-queue)

D-a to D-d are `chat-queue`'s decisions (the plugin holds the queue; one turn per queued message; only a completed turn sends the next, otherwise held with Play and Edit; the chip captured, the note read at send time). This change does not alter them. It relies only on the queue's order rule: with a non-empty queue, Up takes the queue back first.

### 1. The history: `src/core/chat/prompt-history.ts`

```ts
export const PROMPT_HISTORY_MAX = 100;
export class PromptHistory {
  static fromThreads(threads: readonly ChatThread[], max?: number): PromptHistory;
  get entries(): readonly string[];   // newest first
  record(prompt: string): void;       // a sent prompt: trimmed; skipped when blank or equal to the newest; capped
}
```

`fromThreads()` collects every message with `role === 'user'` from all saved conversations and sorts them by `timestamp`, newest first. Equal timestamps keep conversation order, then message order. It trims each prompt and drops blanks and a prompt equal to the one right before it (consecutive duplicates; "A, A, B" gives "A, B", "A, B, A" stays), then cuts to 100. Pure, no imports beyond the `ChatThread` type.

**Cap 100:** enough for a working session's prompts, small enough to build on every view open from data that grows without bound (F14). It is a constant, not a setting.

The view builds it in `onOpen()` after `loadSettings()`, and logs "Prompt history built" (Logging). It calls `record(text)` in `runTurnFor()` when the user message is pushed. That one place covers typed, queued and played messages, and a recorded prompt is one that was really sent. Each chat view has its own history: a prompt sent in another open view appears after this view reopens.

### 2. The walk: `PromptWalk` in the same file

```ts
export type WalkResult = { text: string } | 'unchanged' | 'default';
export class PromptWalk {
  constructor(history: PromptHistory);
  get active(): boolean;                    // index >= 0
  older(current: string): WalkResult;       // Up
  newer(): WalkResult;                      // Down
  end(): void;                              // the walk ends; the current text is the draft from now on
}
```

- State: `index` (−1 = at the draft) and `draft` (the text the user had before the walk started).
- `older(current)`:
  - At −1, store `current` as the draft.
  - If there is an older entry, step to it and return its text.
  - At the oldest, return `'unchanged'` (the key is swallowed, so nothing happens).
  - With no history at all, return `'default'`.
- `newer()`:
  - At −1, return `'default'` (the textarea moves the caret as usual).
  - At 0, go to −1 and return the draft.
  - Otherwise step one newer and return its text.
- `end()` sets `index = −1`, which ends the walk.

**When the walk ends:** on the input's first `input` event while a walk is active. That is any edit by the user: typing, deleting, pasting, cutting, an IME commit. The edited text is then simply the input's text, so the next Up stores it as the draft. The walk also ends when the user sends or queues (the input is cleared), when queued messages are taken back (`takeBack()`, which changes the text), and when a new conversation starts. Moving the caret, selecting text and focus changes do not end it. Setting `value` from code fires no `input` event, so recalling a prompt never ends the walk.

**Caret:** after a recall or a returned draft, the caret goes to the end of the text, as in a shell. A recalled multi-line prompt therefore has its caret on its last line. The next Up moves the caret up through its lines first, and recalls an older prompt only from its first line (D-e). Down after an Up works at once, because the caret is on the last line.

### 3. The key decision: `src/core/chat/input-keys.ts`, extended

```ts
export type UpAction = 'take-back-queue' | 'recall-older' | 'default';
export type DownAction = 'recall-newer' | 'default';
export function upAction(caret: InputCaret, queueLength: number): UpAction;     // queue first, then recall
export function downAction(caret: InputCaret): DownAction;
```

`upAction`: with a selection, or not on the first line, `default`; with a non-empty queue, `take-back-queue`; else `recall-older`. `downAction`: on the last line with no selection, `recall-newer`; else `default`. The view maps them as follows:
- `recall-older` calls `walk.older(input.value)` and `recall-newer` calls `walk.newer()`.
- A `{ text }` result: `preventDefault()`, write the text, caret at the end, `resizeInput()`.
- `'unchanged'`: `preventDefault()` only.
- `'default'`: nothing.

So "the queue comes back before history" is one line in a pure function, tested in core.

### 4. What the CodeMirror input will need to wire (roadmap row 15)

The models take strings and booleans only, so the CodeMirror change keeps `PromptHistory`, `PromptWalk`, `upAction()` and `downAction()` and replaces the textarea glue:
- **Keys:** a `keymap` with `ArrowUp`/`ArrowDown` bindings, at a precedence below the `/` and `@` autocomplete keymaps, so an open menu gets the arrows first. A binding returns `true` (handled) for `{ text }` and `'unchanged'`, and `false` for `'default'`, so CodeMirror's own cursor motion runs.
- **Caret facts:** from the main selection: `empty` for `hasSelection`. "First line" and "last line" can stay logical (`state.doc.lineAt(head).number === 1` / `=== state.doc.lines`), or move to visual lines with `view.moveVertically(range, forward)` landing on the same position. That choice belongs to that change; the models do not care.
- **Writing text:** a transaction replacing the whole document, with the selection at its end, and an annotation (for example `Transaction.userEvent` `"input.recall"`) so the update listener can tell a recall from an edit.
- **End of walk:** an `EditorView.updateListener` that calls `walk.end()` on `docChanged` transactions whose `userEvent` is not `"input.recall"`. That replaces the `input` event.
- **Composition:** CodeMirror does not run keymaps during composition, so the composing check moves there.

### 5. Logging (ADR 0015, source `chat-session`)

| Level | Text | Details | When |
| --- | --- | --- | --- |
| debug | Prompt history built | `{ entries }` (entry count) | once per chat view open |

No line per key press, and never a prompt's text.

### 6. Libraries

- **The SDK:** has no prompt history (sessions keep their own events, not a recall list for an input), and the history must span all saved conversations, including those whose sessions are gone.
- **An npm package:** none fits. An npm search (2026-12-02, "input history up arrow") found only Node terminal readers (`read` 6.0.0, `@toiroakr/read-multiline` 0.4.3), which run on `process.stdin` and not in Obsidian's renderer. The walk is about 40 lines with rules specific to this input (queue first, draft, end on edit).
- **CodeMirror's `history()`** (`@codemirror/commands` 6.11.2, MIT, last published 2026-11-25): undo and redo of edits within one document, not a list of earlier prompts. It is not a dependency, and the input is still a `<textarea>`. When the input becomes CodeMirror, `history()` can sit next to this walk (Ctrl/Cmd+Z), and the two do not overlap.

So there is no new dependency.

### 7. No ADR

The walk is local to the chat input and constrains no other capability. Decision 4 records what the CodeMirror change must wire.

## Risks / Trade-offs

- [Logical lines: Up anywhere in a long, wrapped first paragraph recalls instead of moving up a visual line] → It acts only when there is history to recall. The text is not lost: Down brings the draft back. The CodeMirror input can switch to visual lines (Decision 4).
- [Building on every view open walks every saved message] → One pass over the saved data the view has already loaded, then a sort. The saved data is unbounded (F14), but the sort runs once per open, not per key.
- [Recall replaces a draft the user wanted to keep] → The draft is kept and comes back with Down past the newest prompt.
- [Two open chat views have separate histories] → Accepted (proposal, Out of scope). Each records its own sends, and both rebuild on open.

## Migration Plan

No stored data changes, so there is no migration. Rollback is reverting the change.
