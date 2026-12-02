# Proposal: conversation-list

## Why

Conversations can only be created today. The chat shows the current conversation and offers "New conversation", but there is no list, no way to go back to an earlier conversation and no name to recognise one by, so every earlier conversation is saved but unreachable from the UI (known gap F14). `conversation-store` moved the conversations into one file each plus a list (`index.json`, ADR 0025), which makes a list cheap to show and keeps it cheap once conversations are loaded on demand. This change makes earlier conversations visible, reachable and nameable. Deleting them and a retention limit follow in a later change (`conversation-delete`), once it is decided whether a saved conversation resumes or deletes its Copilot sessions; resuming a conversation's session is its own change (`conversation-resume`).

## What Changes

- **Titles.** Every conversation has a title: the name the user gave it, or else the first line of its first prompt, cut to about 60 characters. A conversation without messages is titled "New conversation". Conversations saved before this change get a derived title; nothing is migrated.
- **History list.** A History button in the chat toolbar and the command "Open conversation history" open an Obsidian picker (like the Quick switcher) listing the saved conversations that have messages, most recent activity first. Each row shows the title, when the conversation was last active, its number of messages and its model; the conversation shown in this chat view is marked. Typing filters the list by title.
- **Switch.** Picking a conversation shows it in this chat view as the chat shows a reopened conversation, makes it current and saves the list; the next message goes into it. Leaving the previous conversation behaves as starting a new conversation does today: a running turn is cancelled, its open approval cards are denied, its session is closed, and queued messages move into the input.
- **Rename.** The toolbar shows the current conversation's title. Clicking it, or the command "Rename current conversation", opens a small rename dialog. An empty name removes the given name, so the derived title shows again. The name is saved with the conversation and in the list.
- **Logging.** Two `conversation-history` info lines: "Switched conversation" (id, message count) and "Renamed conversation" (id; the title is user text and is not logged).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conversation-history`: new requirements "A conversation has a title", "The user finds an earlier conversation in the history", "The user switches to an earlier conversation", "The user renames a conversation".
- `chat-session`: new requirement "Switching to an earlier conversation ends the running turn" (the same leave rules as "Starting another conversation ends the running turn", which stays as it is).

Settings: none (`plugin-settings` unchanged; conversations are not in `data.json`, so no settings migration). Log output: two new `conversation-history` info lines; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **F14** (conversation-history, "Conversations can only be created: there is no list, switch, rename or delete …"): partly fixed further. List, switch and rename work; delete and a retention limit stay open (`conversation-delete`).
- "Loading reads every conversation file at plugin load" (conversation-history): unchanged, but the list reads conversation summaries through one store method that a later change can back with `index.json` alone.
- Found (new row): empty conversations pile up. Every "New conversation" adds a conversation, also when the current one is still empty, and they are never removed. The list hides them; `conversation-delete` decides whether to drop them.
- Recorded by design: the list filters by title only, not by message text.
- Unchanged and worth repeating: switching to an earlier conversation and sending starts a new Copilot session that does not know the earlier turns (chat-session gap "Sessions are not resumed", F18), as reopening one does today. Fixed by `conversation-resume`.

## Out of scope

- Delete, a retention limit, removing `data.json.bak-v4`, deleting an unreadable conversation file (`conversation-delete`).
- Loading the list first and conversations on demand (own change).
- Resuming a conversation's Copilot session (`conversation-resume`).
- Several conversations as tabs (roadmap row 12).
- Searching message text, pinning, folders; saving a conversation as a note.
- Showing another chat view's changes live (F2, rest).
- No ADR (design.md, Decision 9).

## Impact

- **Code:** new `src/core/conversation-history/titles.ts` (title, summaries, filter; pure); `src/core/chat/types.ts` (`ChatThread.title`); `src/core/conversation-history/format.ts` (validation and the index entry's `title`); `src/core/conversation-history/store.ts` (`summaries()`, `rename()`); new `src/ui/chat/history-modal.ts`, `src/ui/chat/rename-modal.ts`, `src/ui/chat/toolbar.ts`; `src/chatView.ts` (toolbar moved out, `switchTo()`, leaving a conversation shared with New conversation, title refresh); `src/main.ts` (two commands).
- **Tests:** new `tests/conversation-titles.test.cjs`; `tests/conversation-format.test.cjs`, `tests/conversation-store.test.cjs`, `tests/chat-turns.test.cjs`; the obsidian stub gains `SuggestModal` if it lacks it.
- **Docs:** `docs/architecture.md` (new files).
- **Dependencies:** none.
