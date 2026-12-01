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
| `src/core/vault-tools/journal.ts` (new) | `UndoJournal`: entries, `record`, `undo(id)`, `undoLast()`, `entryFor(toolCallId)`, change events (core `Emitter`) |
| `src/core/ports/vault.ts`, `src/adapters/obsidian/vault.ts` | `trashIfUnchanged(path, expected) → 'trashed' \| 'changed' \| 'missing'` |
| `src/core/vault-tools/write-tools.ts`, `service.ts` | the handlers call `journal.record(…)` after `written`/`created`; `VaultTools.journal` |
| `src/ui/chat/context.ts` | `RenderContext.undo?: UndoHost` (`entryFor`, `undo`, `subscribe`) |
| `src/ui/chat/renderers/permission.ts` | the Undo button and the "Undone" text on the one line; `PermissionView` subscribes to its entry's changes and unsubscribes in `destroy()` |
| `src/chatView.ts` | passes `plugin.vaultTools.journal` as `undo` in `renderContext()` |
| `src/main.ts` | the command `undo-last-agent-edit`; the notices |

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
- **`undo(id)`:**
  - edit: `replaceIfUnchanged(path, after, before)`;
  - create: `trashIfUnchanged(path, after)`;
  - `written`/`trashed` → `state = 'undone'`;
  - `changed`/`missing` → refused, and the entry stays `applied` (spec: the button stays, so the user can try again);
  - a throw → `failed`.
- **`undoLast()`:** the newest entry with `state === 'applied'`. It does not skip entries whose undo would be refused: the user should hear why the newest can't be undone, not have an older write undone silently.
- **Events:** `changed` with the entry id after `record` and after each `undo`, so the UI updates the one line.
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
  - `applied` → the line text, then an icon button "Undo" (`aria-label` "Undo this edit", tooltip "Undo this edit. Available until Obsidian restarts.");
  - `undone` → the line text, then " · Undone".

  Without an entry (a reload, older than 100, or not applied), the line is unchanged.
- **Notices** (`main.ts` helper used by the button and the command):
  - undone: "Undid the agent's edit of `<path>`." / "Moved `<path>` to the trash.";
  - refused: "`<path>` changed since the agent's edit; not undone." / "`<path>` no longer exists; not undone." / "This edit is already undone.";
  - failed: "Could not undo the edit of `<path>`. See the log.";
  - nothing to undo: "No agent edit to undo in this Obsidian session."
- **Updates:** each answered `PermissionView` with a `toolCallId` subscribes through `undo.subscribe` and re-renders its own line when the journal's `changed` event names its entry; `destroy()` unsubscribes. The keyed list cannot do this (it updates only changed item objects), and this also reaches cards inside sub-agent blocks.
- **Button style:** a plain icon button, like Copy and Insert (ADR 0020). It is not the warning style: undo restores, it does not discard user data, and it refuses when it would.

### 5. The command

`this.addCommand({ id: 'undo-last-agent-edit', name: 'Undo last agent edit', callback: … })` in `main.ts`. No default hotkey (Ctrl+Z is the editor's).

### 6. Log points

Source `vault-tools`.

| Level | Where | What | Redaction |
|---|---|---|---|
| info | `journal.ts` | `Undo applied: <path> (restored \| moved to trash)` | path only |
| info | `journal.ts` | `Undo refused (<note changed \| note missing \| already undone \| unknown entry>): <path>` | path only |
| error | `journal.ts` | `Undo of <path> failed` with the error as a detail; a notice tells the user | logger redaction |
| debug | `journal.ts` | `Journal: recorded <tool> <path>; <n> entries[, dropped oldest]` | path only |

The brief listed undo refusals at info. They are the user's own action with a clear outcome, not an anomaly, so not warn. Never note text.

### 7. Platform differences

- `trashFile` maps to the OS trash on each platform (Obsidian's setting). Linux without a trash service falls back as Obsidian does. Undo has nothing of its own to handle.
- Line endings: undo writes back the exact before text, so the endings are kept.

## Risks / Trade-offs

- **An edit between the check and `trashFile`** (Decision 3) → a one-read window, and the file goes to the trash, not away (unless the user chose permanent deletion). Accepted.
- **Memory:** up to 100 entries with two texts each → bounded by the cap and the write caps. Large notes edited often by the agent are the worst case.
- **The user expects Ctrl+Z** → the button tooltip and the command name make the separate undo visible. Editor-level undo is a known gap.
- **An older write can't be undone after a newer one on the same note** → refused with "note changed". The user undoes the newer one first. The command always takes the newest, so repeated commands work through the order.

## Migration Plan

- Nothing to migrate: the journal is in memory, and saved replies are unchanged.
- **Rollback:** remove the command, the button and the `record` calls.
