# Design: conversation-retention

## Context

See proposal.md (Why). What exists today:

- `ConversationStore` (`src/core/conversation-history/store.ts`) holds every conversation in memory and writes through a serialised queue. `delete(id)` splices the conversation, moves its recorded session ids to `sessionsToDelete`, queues the file removal and a list write, and logs info "Conversation deleted". `open()` already removes empty conversations other than the current one and the read-only ones, but not while the move from `data.json` runs (conversation-delete, Decision 6).
- `SessionCleanup` (`session-cleanup.ts`) deletes the pending sessions through the runtime manager when Copilot is ready: after a delete and on every `ready` (ADR 0027).
- `plugin.deleteConversation(id)` (`src/main.ts`) awaits `view.conversationDeleting(id)` in every chat view (a view showing the conversation leaves it like a switch; every view closes its session of it and waits for the close), then `store.delete(id)`, then `sessionCleanup.run()`.
- Each chat view has its own `currentThreadId` and, while a turn runs, `turnThreadId` (`src/chatView.ts`). A view starts on the saved current id (`chatData.currentThreadId`) in `loadSettings()`.
- `onload()` awaits `loadSettings()` (both stores open, `openStores()` in `open.ts`), then registers the chat view; Obsidian restores chat leaves only after that.
- Settings sections (ADR 0012) and tab sections (ADR 0014): a core `SettingsSection` + `TabSectionInfo`, a renderer in `src/ui/settings/`, both listed in `main.ts`. Orders in use: 100 Copilot CLI, 200 Chat, 250 Vault tools, 300 Editor actions, 900 Diagnostics.
- `ChatThread.updated` is set when a reply ends (`chatView.ts`, after the turn) and when an edit or regenerate removes messages (`message-edit.ts`). Renaming does not change it. The history shows `updated` as "last active".

## Goals / Non-Goals

**Goals:**
- One function decides which conversations are due, used by the run and by the dialog's count.
- The limit deletes through the existing delete path: store, pending sessions, `SessionCleanup`, session close in the views.
- The run at load never delays or breaks loading, and never deletes on a limit the user did not choose (settings unreadable or saved by a newer version), nor on a value that was never saved.

**Non-Goals:**
- Changing the conversation or `index.json` formats, or the settings version.
- Any change to how Delete by hand works.

## Decisions

### Decision 1: Scope items 1 to 8 (accepted by Christoph)

Christoph, BRIEF thread, 2026-12-03 11:13Z: "all picks OK, default 90 days". Accepted:

1. Rule by age, from the conversation's last activity (Decision 5); no count limit.
2. Default 90 days; a new setting with a default, so no migration and no `SETTINGS_VERSION` raise. **Consequence:** the first load after this version deletes conversations without a reply for more than 90 days **without a dialog**; the dialog (item 5) is only for changes in the settings tab. The PR body and the user guide say so (tasks.md, Workflow follow-up).
3. A new tab section "Conversations" with one dropdown "Delete conversations after": Never, 30, 90, 180, 365 days.
4. Runs once at load, after the conversation store opened, and right after the setting changes. No timer.
5. Lowering the setting so that conversations would be deleted asks first, naming the count; Cancel keeps the old value. No dialog when nothing would be deleted, or when raised or set to Never.
6. A pruned conversation's recorded sessions go through the pending list and `SessionCleanup` (ADR 0027). Unrecorded sessions are never touched.
7. Protected: the conversation of any open chat view and any with a running turn; conversations the store cannot write. No pinning.
8. No notice; one info log line per run that deleted something; no titles or text in the log; errors logged where translated and never stop loading.

### Decision 2: Exact texts, keys and section (accepted by Christoph on 2026-12-03)

Christoph, gate-P thread, 2026-12-03 16:00Z: "1–4 OK, technical OK" (Q-a texts, Q-b placement at order 225, key `conversationRetentionDays`).

| What | Value |
| --- | --- |
| Settings section key (`PluginSettings`, `TabSettings`) | `conversationHistory` |
| Stored key in `data.json` | `conversationRetentionDays`: number, `0` = Never; allowed `0, 30, 90, 180, 365`; anything else reads as `90` (default). New key with a default: no migration (ADR 0013) |
| Tab section | `{ id: 'conversation-history', heading: 'Conversations', order: 225 }` (between Chat 200 and Vault tools 250; the history is the chat's, so it sits next to Chat) |
| Setting name | Delete conversations after |
| Options | Never · 30 days · 90 days · 180 days · 365 days |
| Description | Deletes conversations that had no reply for this long, together with Copilot's saved sessions of them. The conversation on screen is kept. Runs when Obsidian starts and when you change this setting. |
| Dialog title | Delete old conversations |
| Dialog message | Delete N conversation(s) now? They had no reply for more than D days. Their messages and Copilot's saved sessions of them are deleted. This cannot be undone. ("1 conversation", "N conversations") |
| Dialog confirm button | Delete (warning style, `confirm-modal.ts`) |

### Decision 3 (Q1): A core retention module over a batch delete in the store (accepted by Christoph on 2026-12-03)

New `src/core/conversation-history/retention.ts`:

- `conversationRetentionSection` (`SettingsSection`), `conversationRetentionTabSection` (`TabSectionInfo`), `RETENTION_CHOICES = [0, 30, 90, 180, 365]`, `DEFAULT_RETENTION_DAYS = 90`.
- `dueConversations(threads, { now, days, protectedIds, isWritable }): string[]`: pure (Decision 5).
- `class ConversationRetention` with dependencies injected: the store, `now()`, `limitDays()`, `protectedIds()`, `beforeDelete(ids)` (closes sessions in the views), `afterDelete()` (runs `SessionCleanup`), the `conversation-history` log. Methods: `dueCount(days)` and `run(trigger: 'load' | 'setting')`.

`ConversationStore` gets `deleteMany(ids)` (Decision 4) and `isWritable(id)` (not read-only). `main.ts` builds one `ConversationRetention` after `loadSettings()` and supplies the views: `beforeDelete` awaits `view.conversationDeleting(id)` for every view and id, exactly as `deleteConversation` does. Because protected ids include every view's shown conversation and running turn, `conversationDeleting` never switches a view here; it only closes a session that a view still holds for the id (one left a moment ago, whose close is still running) and waits for it, so the CLI never deletes a session in use (ADR 0027).

Alternatives:
- `ConversationStore.prune(now, days, protectedIds)`: the store would decide policy and need the views' session close; the due set would not be callable alone for the dialog's count.
- Widening `plugin.deleteConversation` in `main.ts` to many ids: the rule and the log would live in `main.ts`, which tests only through the whole plugin, against ADR 0011.

### Decision 4 (Q2): One list write per run (accepted by Christoph on 2026-12-03)

`deleteMany(ids)` splices every conversation at once, moves their session ids to the pending list, logs debug "Conversation deleted" per id (with `reason: 'retention'`), queues one file removal per conversation, then one list write, and resolves `{ deleted, sessions }`. Order in the queue: the removals first, the list last. If Obsidian stops in between, `open()` drops listed ids whose file is gone (already the rule), so nothing comes back; a list written first could leave files that `open()` would add back.

Why not `delete()` per id: `index.json` holds one entry per conversation (title, model, times, count; about 200 bytes), so it is about 220 KB at 1,100 conversations. One write per deleted conversation is quadratic: deleting 1,000 conversations on the first load would write about 110 MB. The queue's coalescing would merge most of those writes when the calls come in one tick, but not reliably once a write has started, and `delete()` logs at info, which would give one info line per conversation instead of one per run (item 8). `delete()` stays as it is for Delete by hand.

### Decision 5 (Q4): Last activity is the later of `updated` and the newest message (accepted by Christoph on 2026-12-03, Q-c)

`lastActivity(thread) = max(thread.updated, newest message timestamp)`. A conversation is due when `now - lastActivity > days × 86,400,000`. A time in the future is never due.

Plain `updated` would be what the history shows, but it is not set when Obsidian quits during a reply (the user's message is saved with its time; `updated` keeps the time of the reply before) and it may equal `created` in data an earlier version saved. The newest message covers both. Edits and regenerates set `updated` after their messages' times, so they still count. The difference to the history's "last active" only ever keeps a conversation longer. No special case for migrated conversations.

### Decision 6 (Q3, Q5): The protected set, and when each run happens (accepted by Christoph on 2026-12-03, Q-d, Q3, Q5; the read-only additions marked below stay Proposed)

- **At load:** `onload()` awaits `retention.run('load')` right after `loadSettings()`, before the chat view type is registered. No chat view exists yet, so the protected set is the saved current id. Every chat view that opens later starts on the saved current id (`chatView.loadSettings()`), so a restored view cannot lose its conversation.
- **The run at load is skipped** when the move from `data.json` held or failed (`openStores()` returns `move: 'held' | 'failed'`): the conversations' copies in `data.json` would come back at the next load, like the empty-conversation rule. It is also skipped on **any** settings issue (`settingsStore.issue` not null): `unreadable` (the limit read is then the default, not the user's choice) and **(Proposed, UPDATE-1)** `newer-version` (the session is read-only, and the stored value may mean something else to the newer version). Each skip logs debug "Old conversations not checked" with `reason` `move-held`, `move-failed`, `settings-unreadable` or `settings-newer`, and `trigger: 'load'`.
- **(Proposed, UPDATE-1) No run on a change while the settings session is read-only.** While `settingsStore.issue` is set, saving the dropdown writes nothing, so `run('setting')` would delete on a value that was never stored. The renderer checks `context.store.issue` first: when set, it shows no dialog, saves nothing, calls no run, and puts the dropdown back on the stored value (`dropdown.setValue(old)`). Picked over disabling the dropdown: no other section disables its controls on a settings issue, and a dropdown that springs back shows the user the value that holds. `applyRetention()` in `main.ts` checks the issue again after the save (the session can become read-only during that save, `loadFresh()`) and then skips with debug "Old conversations not checked" (`reason` `settings-unreadable` or `settings-newer`, `trigger: 'setting'`).
- **On a setting change:** the protected set is the saved current id plus `heldConversationIds()` of every chat view: its shown conversation and the conversation of its running turn. This is a read-only accessor on `CopilotChatView` (two fields it already has); no other change to `chatView.ts`.
- **What `run()` awaits:** it resolves once the conversations left the in-memory list and their sessions joined the pending list. The file and list writes go on in the store's queue; their failure is caught and logged (Decision 8). So the load waits for a synchronous splice and the session closes (none at load), never for file I/O.
- **Q5, the dialog's count:** `dueCount(days)` and `run()` call the same `dueConversations()` with the same `protectedIds()`. The renderer asks `dueCount(newDays)`, shows the dialog with it, and after Delete saves the value and calls `run('setting')`, which computes the set again with the saved value. The dialog is modal, so nothing in the chat changes meanwhile; only a conversation crossing the limit during those seconds could differ, which is accepted.

Alternative: run the limit inside `ConversationStore.open()`, next to the empty-conversation removal, sharing its list write. Rejected: `open()` would need the setting and the settings issue, which `openStores()` only has generically; and the setting-change path would need a second implementation anyway.

### Decision 7: The tab section (accepted by Christoph on 2026-12-03; the read-only check stays Proposed, Decision 6)

`src/ui/settings/conversations-section.ts` renders one `Setting` with `addDropdown` (values as strings of the days, `0` for Never). On change it captures the old value; when `context.store.issue` is set it restores the old value and stops (Decision 6, Proposed); otherwise, when `context.conversations.dueCount(new) > 0` it asks with `context.confirm(...)` (the existing `confirm-modal.ts`, warning style); on Cancel it calls `dropdown.setValue(old)` and saves nothing. Otherwise it sets the value, `await context.store.save('conversationHistory')`, then `await context.conversations.applyRetention()`. `SettingsTabContext` gains `conversations: { dueCount(days: number): number; applyRetention(): Promise<void> }`, wired in `main.ts` to the retention object. No button, so the one-call-to-action rule is untouched.

### Decision 8: Errors (accepted by Christoph on 2026-12-03)

`ConversationRetention.run()` never rejects. A failed file or list write (the `deleteMany` promise) logs error "Could not delete old conversations" (count, days) with the error: the conversations are gone from memory for this session, and a file that stayed is due again at the next load. No notice (item 8). Anything else thrown inside `run()` is caught and logged the same way, so `onload()` always continues.

### Libraries considered

None new. Obsidian's `Setting.addDropdown` and the existing confirm modal; date arithmetic in plain milliseconds with an injected clock in core (no `moment`).

### Log points

| Level | Text | Details | Where |
| --- | --- | --- | --- |
| info | Old conversations deleted | `count`, `days`, `sessions` (session ids queued), `trigger` (`load` or `setting`) | `ConversationRetention.run()`, only when count > 0 |
| debug | Conversation deleted | `id`, `sessions`, `reason: 'retention'` | `ConversationStore.deleteMany()`, per conversation |
| debug | Old conversations not checked | `reason` (`move-held`, `move-failed`, `settings-unreadable`, `settings-newer`), `trigger` (`load` or `setting`) | `main.ts`: before the run at load; in `applyRetention()` when the settings became read-only during the save |
| error | Could not delete old conversations | `count`, `days`, error | `ConversationRetention.run()` |

Redaction: no titles, message text or session contents; conversation ids and counts only. The existing "Copilot sessions deleted" line of `SessionCleanup` reports the sessions when they are deleted.

### Evidence (planned)

| Requirement | Planned code | Test |
| --- | --- | --- |
| Conversations without a reply for longer than the limit are deleted | `src/core/conversation-history/retention.ts` (`dueConversations`, `ConversationRetention.run`, `conversationRetentionSection`); `store.ts` (`deleteMany`); `main.ts` (`onload` run at load, `applyRetention`) | `tests/conversation-retention.test.cjs` (due set, default and invalid values, run, log lines); `tests/conversation-store.test.cjs` (`deleteMany`); `tests/plugin-load.test.cjs` (old conversation deleted at load, sessions pending, Never) |
| The retention limit measures age from a conversation's last activity | `retention.ts` (`lastActivity`, Decision 5) | `tests/conversation-retention.test.cjs` (reply end, edit-updated, interrupted reply, rename not counted, future time) |
| The retention limit is skipped on unreadable, newer or unmoved settings | `main.ts` (skips at load on a held or failed move or any settings issue; `applyRetention` skip); `conversations-section.ts` (no dialog or run while the settings are read-only) (Decision 6) | `tests/plugin-load.test.cjs` (no run with a held or failed move, an unreadable `data.json` or one from a newer version, each with its debug reason); `tests/settings-tab.test.cjs` (read-only session: no dialog, no run, dropdown back on the stored value) |
| The retention limit spares conversations in use and ones it cannot write | `retention.ts` (`protectedIds`, `isWritable`); `chatView.ts` (`heldConversationIds`); `main.ts` (protected set) | `tests/conversation-retention.test.cjs` (protected and read-only ids); `tests/chat-turns.test.cjs` (shown and running conversations spared on a setting change); `tests/plugin-load.test.cjs` (current at load, unreadable and newer files unchanged) |
| Lowering the retention limit asks first | `src/ui/settings/conversations-section.ts`; `context.ts` | `tests/settings-tab.test.cjs` (dialog with count, Cancel restores, no dialog when none due, raise, Never) |
| plugin-settings: one section per capability, in a fixed order | `retention.ts` (tab section info); `main.ts` (`SETTINGS_TAB_SECTIONS`) | `tests/settings-tab-sections.test.cjs`, `tests/settings-tab-baseline.test.cjs` |

Untested without Obsidian: the look of the section and the dialog (UI checks in VERIFY; the look is Christoph's).

## Risks / Trade-offs

- [The first load after the update deletes old conversations without asking] → Accepted by Christoph (item 2); the PR body and the user guide say so; VERIFY backs up the dev vault's `conversations/` folder before the first reload.
- [A file removal fails, the conversation is gone in memory but its file stays] → Logged; it is due again at the next load. The pending sessions are already in memory and written with the next list write.
- [An older plugin version rewrites `index.json` and drops pending sessions] → As ADR 0027 accepts for Delete.
- [Clock set wrong (far in the future)] → Many conversations look old. A clock in the future is visible to the user in every app; not guarded. A clock in the past deletes nothing.
- [Unreadable `data.json` would read the default 90; one from a newer version may mean something else] → The run at load is skipped on any settings issue, and no run follows a setting change while the settings are read-only (Decision 6).

## Migration Plan

None: a new setting with a default, no format change. Rollback: an older version ignores `conversationRetentionDays`; conversations already deleted stay deleted.
