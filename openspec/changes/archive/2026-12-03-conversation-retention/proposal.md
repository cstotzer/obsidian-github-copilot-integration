# Proposal: conversation-retention

## Why

Conversations can be listed, switched, renamed and deleted, but nothing deletes them on its own (F14). Every conversation file stays in the plugin folder, and every Copilot session it started stays in the CLI's session store (`~/.copilot/session-state`, with the prompt text) until the user deletes the conversation by hand. Measured on 2026-12-03 on the maintainer's Mac: 88 conversations (1 MB) in the dev vault, 562 sessions (83 MB) in the CLI's store. The plugin also reads every conversation file at load (156 ms at 1,100 conversations), so the history's size costs start time. ADR 0027 already says that a retention limit deletes conversations through the same path as Delete. Christoph accepted the picks of the brief on 2026-12-03 ("all picks OK, default 90 days").

## What Changes

- **A retention limit by age.** A conversation in which no reply has been added for longer than the limit is deleted. Its age is measured from its last activity: the latest of the time a reply last ended, an edit or regenerate last removed messages, and its newest message (so a reply cut off by quitting Obsidian still counts). There is no count limit.
- **New setting "Delete conversations after"**: Never, 30, 90, 180 or 365 days without a reply; default **90 days**. It is a new setting with a default: no settings migration and no new settings version.
- **Consequence of the default:** on the first load after updating to this version, conversations without a reply for more than 90 days are deleted **without a dialog**, together with their recorded Copilot sessions. The dialog below is only for changes made in the settings tab. The PR body and the user guide say so.
- **New settings tab section "Conversations"** (conversation-history), between "Chat" and "Vault tools", with the one dropdown. Its description says that the conversations and Copilot's saved sessions of them are deleted.
- **When it runs:** once when the plugin loads, after the conversations are loaded, and right after the setting changes. No timer while Obsidian runs.
- **Lowering the limit asks first.** When a new value would delete conversations that exist now, a dialog with a warning-style button asks "Delete N conversations now?" first. Cancel keeps the old value. No dialog when nothing would be deleted, or when the limit is raised or set to Never.
- **Same delete as by hand.** A conversation deleted by the limit goes the way of Delete: its file and list entry go, and its recorded Copilot sessions are deleted now when Copilot is ready, else after the next start (ADR 0027). Sessions the plugin did not record (the terminal's) are never touched.
- **Protected:** the conversation shown in any chat view, one with a running reply, and the saved current conversation are never deleted by the limit. Neither are conversations the plugin cannot write (files it could not read, or saved by a newer version). Nothing is deleted at load when the settings could not be read or were saved by a newer version, or when the move of conversations out of the settings file has not finished; nothing is deleted on a setting change while the settings cannot be saved.
- **No notice.** One info log line per run that deleted something.
- **Logging** (`conversation-history`, ADR 0015): info "Old conversations deleted" (count, limit in days, sessions queued); error "Could not delete old conversations" when a write fails. Each conversation it deletes is logged at debug (id, sessions). No titles or message text. Nothing is logged when nothing is due.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conversation-history`: new requirements "Conversations without a reply for longer than the limit are deleted", "The retention limit measures age from a conversation's last activity", "The retention limit is skipped on unreadable, newer or unmoved settings", "The retention limit spares conversations in use and ones it cannot write", "Lowering the retention limit asks first". The existing delete requirements ("The user deletes a conversation", "A deleted conversation's Copilot sessions are deleted") are unchanged: the limit deletes through the same path.
- `plugin-settings`: "The settings tab has one section per capability, in a fixed order" gains the section "Conversations" (conversation-history) after "Chat".

Settings: adds one setting, "Delete conversations after" (conversation-history, stored in `data.json`), and one tab section. Log output: the `conversation-history` lines above; the `diagnostics-logging` spec is unchanged.

Known gaps (register kept outside this repo):
- **F14** (conversation-history, "Each new conversation is added to the saved data forever, so the data grows without bound"): **fixed**. The retention limit was the open rest after conversation-list and conversation-delete.
- **F18** chat-session ("every chat thread stays in the CLI's session store with its prompt text, and is never deleted"): **fixed for chat, by default**. A kept conversation keeps its sessions on purpose (ADR 0026); with the limit at its default, kept conversations are at most 90 days old, so the store no longer grows without bound. With the limit set to Never it is as before, which the user chose.
- **conversation-history, load reads every conversation file**: **unchanged**. The limit only bounds the count; loading on demand is its own change.
- **F18** editor-actions ("an action's session is only detached after the turn, never deleted"): **unchanged**, out of scope.

## Out of scope

- Editor-action sessions (F18 editor-actions).
- Copilot CLI sessions the plugin did not record.
- A count limit; pinning or protecting single conversations (feature idea).
- A timer or daily run while Obsidian runs.
- A notice or undo after a retention run.
- Deleting conversation files the plugin cannot read.
- Loading conversations on demand.
- Bulk delete in the history picker.

## Impact

- Code: `src/core/conversation-history/` (new `retention.ts`: setting section, tab section info, due set, run; `store.ts`: a batch delete), `src/ui/settings/` (new `conversations-section.ts`; `context.ts`), `src/main.ts` (section registration, the run at load and on change, the protected ids), `src/chatView.ts` (one read-only accessor for the conversations it holds), `docs/architecture.md`.
- Data: a new key in `data.json`; no change to the conversation or `index.json` formats.
- No new dependency. No ADR (ADR 0027 covers the delete path).
