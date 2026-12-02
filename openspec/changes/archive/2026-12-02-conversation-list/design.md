# Design: conversation-list

## Context

- Conversations live in `<plugin folder>/conversations/`, one `<id>.json` each plus `index.json` (ADR 0025). `ConversationStore` (`src/core/conversation-history/store.ts`) loads them all at plugin load into `data: ConversationData` (`threads`, `currentThreadId`), shared by every chat view as `plugin.chatData`. `save(id)` writes one conversation and the index through a serialised queue.
- `index.json` already holds one summary per conversation (`serializeIndex()` in `format.ts`: `id`, `model`, `created`, `updated`, `messageCount`). `parseIndex()` reads only `currentId` and the ids, and ignores other keys.
- `readThread()` keeps unknown keys of a conversation (`{ ...value, … }`), so a key added by a newer version survives a save by an older one.
- `ChatThread` (`src/core/chat/types.ts`) has no title. `updated` changes when a message is added.
- The chat view (`src/chatView.ts`) builds its toolbar inline in `buildUI()` (New conversation, verbose toggle, context indicator). Each view keeps its own `currentThreadId` and writes the shared `currentThreadId` when it starts a conversation. `createNewThread()` first takes back the queue, ends the prompt walk, denies the previous conversation's open cards, cancels its turn (`handleAbort()`) and closes its session (`closeSession(id, 'left')`), then creates and shows the new one (chat-session requirement "Starting another conversation ends the running turn").
- `main.ts` reaches the active chat view for commands through `getActiveViewOfType(CopilotChatView)`, else the first chat view (`toggleVerboseTranscript()`).
- The plugin already uses `FuzzySuggestModal` (action palette, `main.ts`) and `Modal` (`src/ui/settings/confirm-modal.ts`).

## Goals / Non-Goals

**Goals:** a title for every conversation; a searchable history list; switching a chat view to an earlier conversation with the same leave rules as New conversation; renaming; a store API for the list that a later on-demand load can serve from `index.json` alone.

**Non-Goals:** delete and retention (`conversation-delete`), on-demand loading, session resume (`conversation-resume`), tabs, message-text search, live sync between two chat views (F2 rest).

## Decisions

All decisions are **Proposed** unless marked otherwise.

### 1. The list is an Obsidian picker (`SuggestModal`) — approved by Christoph, 2026-12-02

`src/ui/chat/history-modal.ts`: `HistoryModal extends SuggestModal<ConversationSummary>`. Native look and keys (↑↓, Enter, Escape), instructions in the footer (`setInstructions`), `emptyStateText` "No conversations yet" (or "No conversation matches" with a query). `renderSuggestion()` shows the title on the first line, then "last activity · N messages · model name"; the entry of this view's conversation gets a class and an `aria-current` marker plus a "Current" label. `onChooseSuggestion()` calls the view's `switchTo(id)`.

Alternative: a panel inside the chat view that replaces the transcript while it is open. More room for per-row buttons (delete in part 2), but more code and a second layout to maintain next to the coming tabs (row 12). Part 2 can add delete to the picker as a key (Shift+Delete) and a row button.

### 2. Titles: a stored name, else derived; derived titles are never stored

`ChatThread.title?: string`, set only by a rename. `conversationTitle(thread)` in new `src/core/conversation-history/titles.ts`:
1. a non-blank `title`, trimmed;
2. else the first user message's first non-blank line, trimmed, runs of whitespace collapsed, cut to 60 characters at a word boundary when one is within the last 15 characters, with "…" appended when cut;
3. else "New conversation".

The text stays as typed (`[[links]]` included); no Markdown stripping. `isChatThread()` is unchanged; `readThread()` drops a `title` that is not a string, so such a conversation still loads. Deriving instead of storing at first send keeps old conversations and new ones on one rule and keeps the file as the one truth for the given name.

Alternative: store the derived title at the first send. Old conversations would still need derivation, and a later rule change would leave stale stored titles.

### 3. No format bump, no migration

`title` is optional and additive. An older plugin version reads a conversation with `title` (unknown keys are kept by `readThread()`) and an index with a `title` per entry (ignored by `parseIndex()`), and writes them back unchanged or rebuilds the index without titles. `CONVERSATION_FORMAT` and `INDEX_FORMAT` stay 1. Conversations are not in `data.json`, so `SETTINGS_VERSION` stays and no migration step is added (ADR 0013 applies to settings only).

### 4. The list reads summaries from the store, shaped like the index

`ConversationSummary { id, title, created, updated, messageCount, model }` in `titles.ts`. `ConversationStore.summaries()` returns them for the conversations with at least one message, sorted by `updated` descending, then `created` descending, then id. `serializeIndex()` writes the same fields, `title` being the display title from `conversationTitle()`. The index so holds, for an unnamed conversation, up to 60 characters of its first prompt; until now it held no message text (conversation-store design.md, Decision 3, which made the index for exactly this list). It stays in the same per-device plugin folder as the conversation files, so nothing leaves where the text already is. Today `summaries()` maps the in-memory threads; the on-demand load change can serve it from `index.json` without touching the UI. ADR 0025 already gives the index "one summary line per conversation", so this needs no ADR.

`filterSummaries(summaries, query)` in `titles.ts`: the query split on whitespace; a summary is kept when its title contains every word, ignoring case (`toLocaleLowerCase()`); the order stays by recency. An empty query keeps all.

Alternative: Obsidian's `prepareFuzzySearch` and ordering by score, like the Quick switcher. Rejected for now: recency order is what people scan by, fuzzy matches on short titles surprise ("gar" matches "Weekly review agenda"), and a core filter is testable without Obsidian.

### 5. Empty conversations are hidden from the list

Every "New conversation" adds a conversation, also when the current one is still empty, and nothing removes them (new known gap). Listing them would fill the list with identical "New conversation" rows. `summaries()` leaves out conversations with no messages, including the current one. `conversation-delete` decides whether to drop them.

### 6. Switching shares the leave path with New conversation

`createNewThread()` is split: `leaveCurrent()` holds today's leave steps (take back the queue with trigger `'switch'` or `'new-conversation'`, end the prompt walk, deny the open cards, `handleAbort()`, `closeSession(previous.id, 'left')`), and `show(thread)` holds the show steps (set this view's and the shared current id, `renderMessages()`, `updateModelSelectValue()`, todos, idle status, toolbar title, prompt walk end). `createNewThread()` = leave, create, show, save. `switchTo(id)`:
- same id as the current one: nothing;
- id not found (gone since the list opened): a notice "That conversation is no longer available", nothing else;
- else: leave, show, `conversations.saveIndex()` (only the current id changed), log "Switched conversation".

The next message in a switched-to conversation starts a new session, as after a reopen today (chat-session gap, F18; `conversation-resume`).

Queue take-back trigger: `TakeBackTrigger` (`src/core/chat/queue.ts`, today `'up' | 'edit' | 'new-conversation'`) gains `'switch'`, so the existing "Queued messages taken back" debug line says which.

### 7. Rename: a small `Modal`, saved through the store

`src/ui/chat/rename-modal.ts`: `RenameModal extends Modal` with a text input pre-filled with the current display title and selected, Save (call-to-action style) and Cancel buttons; Enter saves, Escape cancels. The value is trimmed and cut to 200 characters.

`ConversationStore.rename(id, name)`: an empty name deletes `title`, else sets it; `updated` is not touched (renaming is not activity, so the list order stays); then `save(id)`; logs "Renamed conversation". A conversation saved by a newer version (read-only) is not renamed: `rename()` returns `false` and the view shows a notice "This conversation was saved by a newer version and cannot be renamed". After a rename the plugin refreshes the toolbar title of every chat view (`main.ts` → `view.refreshTitle()`), since another view may show the same conversation.

### 8. Toolbar: moved out of `chatView.ts`

New `src/ui/chat/toolbar.ts`: `ChatToolbar` builds New conversation (`plus`), History (`history`), the title button (text, ellipsis on overflow, `aria-label` "Rename conversation: <title>", which Obsidian shows as the tooltip, so a title cut by the ellipsis stays readable), the verbose toggle and the context indicator, in that order, and exposes `setTitle(text)`. The view passes callbacks. Moving it keeps `chatView.ts` from growing (AGENTS.md: move touched code into the target structure). The title updates on open, New conversation, switch, rename and when a message is sent (the first prompt creates the derived title).

### 9. Commands

`main.ts` adds "Open conversation history" (`open-conversation-history`) and "Rename current conversation" (`rename-current-conversation`), no default hotkeys. Both act on the active chat view, else the first one, like "Toggle verbose transcript"; with no chat view open, "Open conversation history" opens the chat first (`activateChatView()`), then the list; "Rename current conversation" does the same.

### 10. Logging (ADR 0015)

| Source | Level | Text | Details | Redaction |
| --- | --- | --- | --- | --- |
| `conversation-history` | info | "Switched conversation" | `id`, `messages` (count) | none needed; the title is not logged |
| `conversation-history` | info | "Renamed conversation" | `id`, `named` (true when a name was set, false when cleared) | the name is user text and is not logged |
| `chat-session` | debug | "Queued messages taken back" (existing) | its trigger gains `'switch'` | unchanged |

"Switched conversation" is logged in the chat view through `logger.forSource('conversation-history')` (the view's `plugin.logger`); "Renamed conversation" in the store. A failed save after a rename is already reported by `saveConversation()`/`saveFailed()`. Both lines get tests with the recording `Log` fake.

### 11. Libraries

None new. Obsidian's `SuggestModal`, `Modal`, `Setting`, `setIcon` and the built-in `Intl.RelativeTimeFormat` and `toLocaleDateString` (relative last activity within 7 days, else day and month, with the year when it is another one). Considered: `prepareFuzzySearch` (Decision 4, not used); Obsidian's bundled `moment` (its typing is not callable under this tsconfig, and `Intl` does the same without it).

### 12. No ADR

The decisions stay inside conversation-history and the chat toolbar. The index carrying summaries is already in ADR 0025. ADR 0020 (chat layout) is kept: the toolbar gains icon buttons and a title, no bubbles or call-to-action buttons in the transcript.

## Evidence (planned)

| Requirement | Code | Test |
| --- | --- | --- |
| A conversation has a title | `titles.ts` `conversationTitle()`; `format.ts` validation | `tests/conversation-titles.test.cjs`, `tests/conversation-format.test.cjs` |
| The user finds an earlier conversation in the history | `store.ts` `summaries()`; `titles.ts` `filterSummaries()`; `history-modal.ts`; `toolbar.ts`; `main.ts` command | `tests/conversation-titles.test.cjs`, `tests/conversation-store.test.cjs`, `tests/chat-turns.test.cjs`; modal look by manual check |
| The user switches to an earlier conversation | `chatView.ts` `switchTo()`, `show()` | `tests/chat-turns.test.cjs` |
| The user renames a conversation | `store.ts` `rename()`; `rename-modal.ts`; `chatView.ts` | `tests/conversation-store.test.cjs`, `tests/chat-turns.test.cjs`; dialog by manual check |
| Switching to an earlier conversation ends the running turn | `chatView.ts` `leaveCurrent()` | existing new-conversation cases in `tests/chat-turns.test.cjs` plus switch cases |

## Risks / Trade-offs

- **Two chat views on the same conversation** keep today's behaviour (F2 rest): each has its own session and the last save wins. Switching does not make this worse; a view switching to a conversation another view is running a turn in can show a stale transcript until that turn ends.
- **Hidden empty conversations** keep growing on disk until `conversation-delete`.
- **Recency order and rename:** a rename does not move a conversation to the top. If that feels wrong in use, it is one line in `rename()`.
- **Switching drops the session:** the switched-to conversation starts a new session on the next message. The list does not hint at it; `conversation-resume` fixes it.

## Migration Plan

None. `title` is optional; old files and an old index are read as they are, and the index gains `title` on its next write.
