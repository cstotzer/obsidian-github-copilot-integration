# Proposal: context-items

## Why

Today the chat builds one prompt string in `src/chatView.ts` (`buildPromptWithContext`): the active note's full text ("Full document"), then the selection, then "User question". The note goes with every message, with no size limit and no way to turn it off in the UI (a hidden flag `autoIncludeContext`, on by default), so a long chat about one note carries it once per turn and token use keeps growing (known gap F15). Any active file is read as text, also a canvas or a PDF. Nothing of what was sent is saved, so the transcript does not show which context a message had. Later changes (`note-mentions`, `context-collections`, related notes from `semantic-context`, `note-sets`) all add context to the same message, so they need one model to plug into. This change builds that model: a list of **context items** shown as **chips above the chat input**.

## What Changes

- A core **context item** model in a new `src/core/vault-context/` folder: each item has a kind (active note, selection), a label, a source path, an estimated size and a delivery (inline, reference, unchanged, not sent). A pure prompt builder turns the item list and the user's text into the prompt; `chatView.ts` no longer builds prompts.
- A **chip row above the chat input** replaces the toolbar's note name and the separate selection chip: the active Markdown note as a removable chip whenever one is open, and the "Send to Copilot Chat" selection on the same row. Only Markdown notes become items.
- **Selection in the active note:** when text is selected in the active note's editor, the active-note chip shows it and only the selection goes, not the full note.
- **Size budget:** 25 % of the conversation model's prompt limit (`max_prompt_tokens` from the model catalog), estimated as characters / 4, each item at most half of it; 32,000 characters when the model reports no limit. An item over its share goes as a **reference** (name, path, and a line telling the agent to read it with `vault_read_note`), never cut. A note over its share that the vault tools cannot read (outside "Allowed folders") is not sent, and the chip and the prompt say so.
- **Send only when changed:** the active note goes in full only when its text differs from what this conversation's Copilot session last received; otherwise the prompt carries a short "unchanged" line naming it.
- **Labels with the message:** the user message saves the chips' labels (kind, label, path, delivery), not their content, and the transcript shows them under the message on one line, with an expansion for more. Messages saved before this change show none.
- The model catalog port (`ModelInfo`) carries the model's prompt limit.
- Removed: the unreachable per-conversation pin (`toggleContextAttachment`, the `contextFile` read). The hidden `autoIncludeContext` option stays stored and now decides whether the active-note chip starts shown (no migration).
- An ADR (0029, Accepted) for the context item model and the delivery rule, which constrain the later context changes.

## Capabilities

### New Capabilities

None. (`note-sets` comes later.)

### Modified Capabilities

- `vault-context`: every requirement changes. The active note becomes a removable chip, a selection in it replaces the note, items go inline, as a reference or as "unchanged" by the budget and the session's memory, only Markdown notes count, and "Context is sent but not shown or saved" becomes "labels are saved and shown, content is not". New requirements for the budget, the reference, the "unchanged" line, the label line and the log lines.

chat-session, chat-controls and conversation-history keep their requirements: the saved text, prompt recall, Edit and Regenerate behave as today (Regenerate resends with the context of now, as today); the new saved field is optional and needs no conversation format bump.

## Settings and log output

- **Settings (plugin-settings):** no new visible setting and no migration. The budget is a constant (design.md Decision 5). The stored hidden option `chatSettings.autoIncludeContext` keeps its key and default; its meaning narrows to the active-note chip's starting state.
- **Log output (diagnostics-logging):** new lines from source `vault-context`: info per sent message with context (counts and sizes only), warn per item sent as a reference or not sent, debug for item resolution and "unchanged, not re-sent"; the existing error for a note that cannot be read moves to core. No note name, path, note text, selection or prompt text in any line.

## Out of scope

CodeMirror input, the `@` menu and `@note` mentions, the `/` menu, dragging notes into the input, collections by tag, property or folder (`context-collections`), related notes (`semantic-context`), `note-sets`, SDK `attachments`, saving the context content for Regenerate, token counting with a tokenizer, truncating a note, a visible budget setting.

## Known gaps

- **F15 (vault-context)** "full content of the active note goes with every chat message …": **fixed**. Size limit (budget and reference), a way to turn it off (the chip's ×), not repeated while unchanged. The unreachable pin code is removed; nothing of F15 is left.
- **vault-context, open:** "Any active file is read as text and sent, not only Markdown notes": **fixed** (only Markdown notes become an item).
- **chat-controls, open:** "The active note and selection sent with a message are not saved with it, so a Regenerate resends the prompt with the note context of now": **unchanged**. Labels (not content) are saved now, so the transcript shows what the original send carried, but Regenerate still resends with the context of now. Stays open.
- **vault-context, open:** "Not verified: 'Send to Copilot Chat' with a chat view that Obsidian has not loaded yet (a deferred sidebar tab after a restart)": **untouched** (this change keeps that path as it is).
- **Found:** a note's text is read from the open editor, so the prompt has unsaved edits; the agent's `vault_read_note` reads Obsidian's cache, which can lag the editor by up to the autosave delay. Listed as a new gap only if VERIFY sees it matter (design.md Risks).

## Impact

- Code: new `src/core/vault-context/` (items, budget, prompt builder, sent-note memory, resolution, log points); new port `src/core/ports/active-note.ts` with `src/adapters/obsidian/active-note.ts`; `src/core/ports/copilot-runtime.ts` (`ModelInfo.maxPromptTokens`), `src/adapters/sdk/copilot-runtime.ts`, `src/core/runtime/manager.ts`, `src/main.ts` (model list keeps the limit; "Send to Copilot Chat" passes the note path and line range); `src/core/chat-session/session-manager.ts` (the prompt is built once the session is known; the memory resets on rewind, reset and compaction); `src/core/chat/types.ts` (`ChatMessage.context`), `src/core/chat/queue.ts` (the selection item carries its path), `src/core/conversation-history/format.ts` (reads the labels); new `src/ui/chat/context-chips.ts` and a label line in `src/ui/chat/message-view.ts`; `src/ui/chat/toolbar.ts` loses the context note; `src/chatView.ts` only wires; `styles.css`.
- Docs: `docs/architecture.md`, ADR 0029 (Accepted).
- No new dependency. No SDK or CLI version change; the model limit is read from the existing SDK 2.0.4 `Model.capabilities.limits.max_prompt_tokens` (marked experimental in the SDK).
