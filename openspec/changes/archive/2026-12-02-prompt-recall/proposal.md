# Proposal: prompt-recall

## Why

To ask again, or to ask something close to an earlier prompt, the user has to scroll up, copy the old message and paste it into the input. A shell, Claude Code and Copilot Chat in VS Code all let Up and Down step through earlier prompts. `chat-queue` gives Up its first job: taking back queued messages. This change gives Up and Down their second: recalling earlier prompts, once the queue is empty.

## What Changes

- **Up and Down recall earlier prompts.** With the caret on the input's first line and nothing selected, Up replaces the input with the next older prompt. With the caret on the last line, Down steps back towards newer ones. Down past the newest prompt brings back the unsent draft. Up after the oldest does nothing. Elsewhere in the input, Up and Down keep their normal editing behaviour.
- **The queue comes first.** With messages queued, Up first takes them back into the input (`chat-queue`); the next Up starts the walk.
- **Editing a recalled prompt ends the walk.** The edited text becomes the draft, and the next Up starts again from the newest prompt.
- **The prompts of every saved conversation.** The history holds the user's prompts of all saved conversations, newest first, with consecutive duplicates dropped, at most 100. It is built when the chat view opens and grows with each sent message, so recall works after a restart.
- **Ready for the CodeMirror input.** The walk is decided in core from the text and two facts about the caret, so the later CodeMirror input (roadmap row 15) reuses it.
- **Logging.** One `chat-session` debug line when the history is built; no line per key press.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: new requirement "Up and Down recall earlier prompts".

Settings: none (`plugin-settings` unchanged). Log output: one new `chat-session` debug line ("Prompt history built"). The `diagnostics-logging` spec is unchanged.

Known gaps (`docs/known-gaps.md`): this change fixes, partly fixes or adds no row. The history is read from the saved conversations, so F14 (conversations are never deleted) only means more prompts to recall; the cap keeps the history small.

## Out of scope

- Searching the history (Ctrl+R) and recall across chat views that are open at the same time (each view builds its own history when it opens).
- Recall of the context that went with a prompt (selection chip, active note): only the text comes back.
- Rewind and edit-and-resend of an earlier prompt in the conversation (`chat-controls`).
- The CodeMirror input and the `/` and `@` menus (roadmap row 15).
- No ADR.

## Impact

- **Depends on:** `chat-queue` (the Up seam `upAction()` in `src/core/chat/input-keys.ts`, the queue and `takeBack()`). Apply it after `chat-queue`.
- **Code:** new `src/core/chat/prompt-history.ts` (pure); `src/core/chat/input-keys.ts` (Down, the recall actions); `src/chatView.ts` (build on open, record on send, Up and Down, end of the walk on input).
- **Tests:** new `tests/prompt-history.test.cjs`; `tests/chat-queue.test.cjs` (the extended key decision); `tests/chat-turns.test.cjs` (view cases).
- **Docs:** `docs/architecture.md`.
- **Dependencies:** none.
