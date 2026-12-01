# Design

## Context

See proposal.md, Why. After `vault-write-tools`:

- `write-tools.ts` handlers return `applied: { path, before: string | null, after: string }` for each applied write, keyed by the call's `toolCallId`.
- The approval card of a write resolves to `allowed-once`. Its one-line form is drawn by `PermissionView.renderLine()` in `src/ui/chat/renderers/permission.ts` (text from `outcomeText`, e.g. "Allowed once: <tool> <path>", plus "· from sub-agent …" for a sub-agent's card), and the item keeps `toolCallId` (saved).
- The transcript's `KeyedList` updates an entry only when its item object changes, and a sub-agent's cards sit in the sub-agent block's own nested list. The journal's state is not in the item, so a card cannot be re-rendered from the chat view by item.
- `VaultPort` has `readFresh`, `replaceIfUnchanged`, `createIfAbsent`; `FileManager.trashFile` is not used yet.
- The chat UI gets services through `RenderContext` (`src/ui/chat/context.ts`), e.g. `permissions` (`PermissionHost`).

No probe is needed: undo involves no Copilot CLI behaviour.

## Goals / Non-Goals

**Goals:**

- Undo never destroys a change made after the agent's write.
- The journal is core logic, tested against the fake `VaultPort`.

**Non-Goals:**

- Persistence across restarts, redo, three-way merges.

## Decisions

### 1. Where the code goes

| Folder / file | New or changed |
|---|---|
| `src/core/vault-tools/journal.ts` (new) | `UndoJournal`: entries, `record`, `undo(id, trigger)`, `undoLast(trigger)`, `entryFor(toolCallId)`, change events (core `Emitter`), `onUndone`; `undoNoticeText`, the notice texts (Decision 4) |
| `src/core/ports/vault.ts`, `src/adapters/obsidian/vault.ts` | `trashIfUnchanged(path, expected) → 'trashed' \| 'changed' \| 'missing'` |
| `src/core/vault-tools/write-tools.ts`, `service.ts` | the handlers call `journal.record(…)` after `written`/`created`; `VaultTools.journal` |
| `src/ui/chat/context.ts` | `RenderContext.undo?: UndoHost` (`entryFor`, `undo`, `subscribe`, `notify`) |
| `src/ui/chat/renderers/permission.ts` | the Undo button and the "Undone" text on the one line; `PermissionView` subscribes to its entry's changes and unsubscribes in `destroy()` |
| `src/ui/chat/undo-host.ts` (new) | `undoHostFor(journal, notify)`: the chat view's `UndoHost`, whose `undo` passes the trigger `button` |
| `src/chatView.ts` | passes `undoHostFor(plugin.vaultTools.journal, Notice)` as `undo` in `renderContext()`; passes `plugin.vaultTools.undoNotes` to its `ChatSessionManager` |
| `src/main.ts` | the command `undo-last-agent-edit` (its notice from `undoNoticeText`); `conversationExists` for the undo notes |
| `src/core/vault-tools/undo-notes.ts` (new) | `UndoNotes`: tool call → conversation, the queued notes per conversation, the note text (Decision 7) |
| `src/core/chat-session/session-manager.ts` | option `undoNotes` (`ConversationNotes`: `bind`, `take`); binds a write's tool call to its conversation on `permission-request`; puts the taken notes before the prompt (Decision 7) |

### 2. The journal

```ts
interface UndoEntry {
  id: string;                 // = toolCallId
  tool: 'vault_create_note' | 'vault_edit_note';
  path: string;
  before: string | null;      // null: the agent created the note
  after: string;
  at: number;
  state: 'applied' | 'undone';
}
type UndoOutcome =
  | { type: 'undone'; entry: UndoEntry; how: 'restored' | 'trashed' }
  | { type: 'refused'; entry: UndoEntry; reason: 'note-changed' | 'note-missing' | 'already-undone' | 'unknown-entry' }
  | { type: 'failed'; entry: UndoEntry; error: unknown };
```

- **In memory, per plugin instance.** Created with `VaultTools` in `onload` and dropped on unload, so a reload or restart empties it (spec "Undo lasts for the current Obsidian run").
- **Cap 100 entries.** The 101st write drops the oldest entry, and its button disappears. About 100 notes' text in memory (each up to 1,000,000 characters by the write caps) is the bound. It is acceptable for an Obsidian run, and the cap keeps it finite.
- **The trigger.** `undo(id, trigger)` and `undoLast(trigger)` take `trigger: 'button' | 'command'`. It is only logged (Decision 6); the outcome does not depend on it.
- **`undo(id)`:**
  - edit: `replaceIfUnchanged(path, after, before)`;
  - create: `trashIfUnchanged(path, after)`;
  - `written`/`trashed` → `state = 'undone'`;
  - `changed`/`missing` → refused, and the entry stays `applied` (spec: the button stays, so the user can try again);
  - a throw → `failed`.
- **`undoLast()`:** the newest entry with `state === 'applied'`. It does not skip entries whose undo would be refused: the user should hear why the newest can't be undone, not have an older write undone silently.
- **Events:** `changed` with the entry id after `record` and after each `undo`, so the UI updates the one line.
- **`onUndone(entry)`** (journal option): called once per applied undo, after the entry is `undone`; never for a refused or failed one. `VaultTools` passes `undoNotes.queue` (Decision 7).
- Undo does **not** check the scope or "Vault tools in chat" (spec "Undo does not depend on the scope or the vault tools setting"; agreed by Christoph, 2026-12-01). It reverses the agent's own write, the user asked for it, and the exact-text check keeps it from touching anything the agent did not write. A note that has since moved outside the allowed folders, or vault tools turned off, should not block it.
- Only the exact text comparison decides. No diff library is needed (`diff` 9.0.0 only if a three-way undo, keeping the user's later edits, is ever wanted).

*Alternatives:*
- Persist the journal in plugin data or a file in the vault. Rejected for now (decided): it puts note text into `data.json` or the vault, and it needs a retention policy.
- Use Obsidian's file recovery snapshots. Not an API, and the core plugin may be off.

### 3. The trash method

`trashIfUnchanged(path, expected)` in `ObsidianVault`:

1. `getFileByPath(path)`; none → `missing`.
2. `vault.read(file)` !== `expected` → `changed`.
3. `app.fileManager.trashFile(file)` → `trashed`.

Steps 2 and 3 are two calls, so an edit between them is possible in theory. The window is one read; `trashFile` moves the file, it does not delete it outright unless the user chose "permanently delete". This is accepted and named in Risks. `trashFile` follows the user's "Deleted files" setting: system trash, `.trash`, or a permanent delete.

### 4. The UI

- **The one line of an `allowed-once` write card**, when `undo.entryFor(item.toolCallId)` returns an entry:
  - `applied` → the line text, then an icon button "Undo" with `aria-label` "Undo this edit. Available until Obsidian restarts.". Obsidian shows `aria-label` as the tooltip (as for Copy and Insert), so one attribute is both the accessible name and the tooltip; a shorter accessible name would hide the "until restart" hint;
  - `undone` → the line text, then " · Undone".

  Without an entry (a reload, older than 100, or not applied), the line is unchanged.
- **Notices** (`undoNoticeText` in `journal.ts`, pure text shared by the button and the command; the renderer never imports Obsidian, so `UndoHost.notify` shows it, and the chat view and `main.ts` implement it with `Notice`):
  - undone: "Undid the agent's edit of `<path>`." / "Moved `<path>` to the trash.";
  - refused: "`<path>` changed since the agent's edit; not undone." / "`<path>` no longer exists; not undone." / "This edit is already undone.";
  - failed: "Could not undo the edit of `<path>`. See the log.";
  - unknown entry (dropped meanwhile): "This edit can no longer be undone in this Obsidian session.";
  - nothing to undo: "No agent edit to undo in this Obsidian session."
- **Updates:** each answered `PermissionView` with a `toolCallId` subscribes through `undo.subscribe` and re-renders its own line when the journal's `changed` event names its entry; `destroy()` unsubscribes. The keyed list cannot do this (it updates only changed item objects), and this also reaches cards inside sub-agent blocks.
- **Button style:** a plain icon button, like Copy and Insert (ADR 0020). It is not the warning style: undo restores, it does not discard user data, and it refuses when it would.

### 5. The command

`this.addCommand({ id: 'undo-last-agent-edit', name: 'Undo last agent edit', callback: … })` in `main.ts`, calling `undoLast('command')`. No default hotkey (Ctrl+Z is the editor's). The card's button calls `undo(id, 'button')` through the chat view's undo host.

### 6. Log points

Source `vault-tools`.

| Level | Where | What | Redaction |
|---|---|---|---|
| info | `journal.ts` | `Undo applied by <button \| command>: <path> (restored \| moved to trash)` | path only |
| info | `journal.ts` | `Undo refused by <button \| command> (<note changed \| note missing \| already undone \| unknown entry>): <path>` (the tool call id for an unknown entry) | path only |
| error | `journal.ts` | `Undo of <path> by <button \| command> failed` with the error as a detail; a notice tells the user | logger redaction |
| debug | `journal.ts` | `Journal: recorded <tool> <path>; <n> entries[, dropped oldest]` | path only |
| debug | `undo-notes.ts` | `Undo note queued` with `{ conversation, path }` as a detail | path and conversation id only |
| debug | `undo-notes.ts` | `Undo notes sent` with `{ conversation, count }` as a detail | no note text, no prompt text |
| debug | `undo-notes.ts` | `Undo note dropped: <path>` (no conversation for the write, or it is gone) | path only |

The brief listed undo refusals at info. They are the user's own action with a clear outcome, not an anomaly, so not warn. Never note text.

### 7. Telling the agent about an undo

The agent's session keeps the conversation, so after an undo it still believes its edit is in the note. Its next reply in that conversation must know.

- **Which conversation.** A write always shows an approval card (writes have no session approval, ADR 0021), so its `permission-request` turn event carries the write's `toolCallId` in the turn of exactly one conversation. `ChatSessionManager.sendMessage` calls `undoNotes.bind(toolCallId, thread.id)` for each such event (also a sub-agent's card: same session, same conversation). `UndoNotes` keeps the last 1,000 bindings (oldest dropped; ids and conversation ids only). After a reload the journal is empty, so lost bindings never matter.
- **Queued on undo.** `onUndone(entry)` → `undoNotes.queue(entry)`: the conversation is `bindings.get(entry.id)`; when there is none, or `conversationExists(id)` (from `main.ts`: the chat data's threads) says it is gone, the note is dropped (debug line). Otherwise the note joins that conversation's queue, in undo order. A refused or failed undo calls nothing.
- **Sent with the next message.** `sendMessage` takes the conversation's notes (`undoNotes.take(thread.id)`, which clears them) after the session exists and right before `runTurn`, and puts them before the prompt. The prompt is what the chat view built (with its document and selection context); the notes come first. The user's message in the transcript and in the saved conversation is unchanged, and no chat-session line logs the prompt.
- **During a running turn.** An undo while a turn of that conversation runs is queued and goes with the next message. No steering (`mode: 'immediate'`): the running turn may be mid-way through other tool calls, and a steering message would show the CLI a user message the user did not write.
- **Carried as a prefix block, not an attachment.** SDK 2.0.4 `send()` takes `prompt` and `attachments`. Its attachments are files, directories and selections by path, `blob` data and extension context; none carries a short plain-text note cleanly, and how the CLI presents a text `blob` to the model is undocumented. `displayPrompt` changes only the CLI's own timeline, not ours. So the note is text in `prompt`, marked as coming from the plugin, not the user.
- **The note's text** (`undoNoteText(entries)` in `undo-notes.ts`), one line per undo, path and tool name only, never note text:

  ```text
  [Copilot Agents plugin note, not written by the user]
  - The user undid your vault_edit_note of Projects/Plan.md. The note is back to its text from before your edit. Read it again before you rely on its content.
  - The user undid your vault_create_note of Projects/Ideas.md. The note you created is in the trash and no longer in the vault. Check the vault again before you rely on it.
  [End of plugin note]

  <the prompt>
  ```

- **Libraries:** none. A map of bindings and a list per conversation, in memory, is all it needs.
- **No ADR yet.** Only `vault-tools` puts notes before a message; `chat-session` only carries what `ConversationNotes.take` returns and owns nothing of its content. When a second capability wants to tell the agent something with the next message, the shared contract (marking, order, when it is taken) becomes an ADR then.

*Alternatives:*
- Tell the agent at once by sending a message of its own: it would start a turn the user did not ask for, with a reply in the chat.
- Steer the running turn (`mode: 'immediate'`): rejected above.
- Look up the conversation in the saved transcript by tool call id: a running turn's items are saved only now and then, so a fresh write might not be found.

### 8. Platform differences

- `trashFile` maps to the OS trash on each platform (Obsidian's setting). Linux without a trash service falls back as Obsidian does. Undo has nothing of its own to handle.
- Line endings: undo writes back the exact before text, so the endings are kept.

## Risks / Trade-offs

- **A note taken for a message whose turn then fails** (runtime lost, session error after the send) is not queued again → the agent may still miss the undo. Rare; the next read of the note corrects it. Accepted.
- **The model treats the note as the user's words** → the block is marked as the plugin's, and the system message already tells it to trust tool results, not claims.
- **A conversation whose session was closed** (model change, new conversation) gets a new session with no memory of the write; the note is still sent and does no harm.

- **An edit between the check and `trashFile`** (Decision 3) → a one-read window, and the file goes to the trash, not away (unless the user chose permanent deletion). Accepted.
- **Memory:** up to 100 entries with two texts each → bounded by the cap and the write caps. Large notes edited often by the agent are the worst case.
- **The user expects Ctrl+Z** → the button tooltip and the command name make the separate undo visible. Editor-level undo is a known gap.
- **An older write can't be undone after a newer one on the same note** → refused with "note changed". The user undoes the newer one first. The command always takes the newest, so repeated commands work through the order.

## Migration Plan

- Nothing to migrate: the journal is in memory, and saved replies are unchanged.
- **Rollback:** remove the command, the button and the `record` calls.
