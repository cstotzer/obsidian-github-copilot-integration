# Proposal

## Why

After `vault-write-tools` the agent changes notes only after the user approved a diff. But an approved change can still turn out wrong, and Obsidian's editor undo does not cover writes made through the vault. FR-11 and the M3 gate ask that every agent write can be undone. This change adds an undo journal for the current Obsidian run, an Undo button on each applied write, and a command.

The undo was split out of the vault write change while proposing. Writes plus undo came to about 20 tasks. The diff library integration and the broker's preparing step each need their own checks in Obsidian, so one session could not apply both comfortably.

## Decisions

Christoph, 2026-12-01 (as given):

- **Undo:** for the current Obsidian run only: an Undo button on each applied write's card and a command "Undo last agent edit"; undo is refused when the note changed since the write.

## What Changes

- **An undo journal in memory** (`src/core/vault-tools/journal.ts`): one entry per applied write, with the path, the text before (or "created"), the text after, the time and the tool call id. It is empty after Obsidian restarts or the plugin reloads.
- **Undo** restores the before text of an edit, or moves a created note to the trash. It does either only if the note still holds the text the agent wrote. Otherwise it shows a notice with the reason, and nothing changes.
- **An Undo button** on the one-line form of an applied write's card. After an undo the line says "Undone". The button's tooltip and a short text in the chat say that undo lasts until Obsidian restarts.
- **A command "Undo last agent edit"**: it undoes the newest applied write that hasn't been undone yet.
- **Undo ignores the scope and the on/off setting** (agreed by Christoph, 2026-12-01). It only reverses the agent's own write, and only while the note still holds that text. A changed "Allowed folders" or vault tools turned off don't block it.

## Capabilities

### New Capabilities

None (`vault-tools` exists from `vault-read-tools`).

### Modified Capabilities

- `vault-tools`: undoing an agent write, from its card line and from the command; undo refused when the note changed; undo independent of the scope and the setting; undo only for the current run; undo log points.

`tool-permissions` is not modified: the card's one line keeps its text and outcome; the Undo button next to it is part of `vault-tools`' undo requirement.

## Settings and log output

- **Settings:** none.
- **Log output:** `vault-tools` adds:
  - info: an undo applied, or refused with its reason;
  - error: a restore or trash that throws.

## Out of scope

- A persisted journal (undo after a restart). M3, if wanted.
- Undo for writes made by the user, or redo.
- Writes through the open editor so that Ctrl+Z undoes them (known gap from `vault-write-tools`).
- Removing folders that a create made (they stay after undo).
- Undo of an older write when a newer write changed the same note since: it is refused as "note changed". Undo the newer one first.

## Known gaps

Already in `docs/known-gaps.md` (added by `vault-write-tools`); this change checks them against what it builds:

- undo is lost when Obsidian restarts or the plugin reloads;
- undoing a created note follows Obsidian's "Deleted files" setting: the system trash, `.trash`, or a permanent delete when the user chose that;
- folders created along with a note stay after undo;
- the journal keeps the last 100 writes; older Undo buttons disappear.

## Impact

- New: `src/core/vault-tools/journal.ts`, unit tests.
- Changed:
  - `src/core/ports/vault.ts` and `src/adapters/obsidian/vault.ts` (`trashIfUnchanged` on `FileManager.trashFile`);
  - `src/core/vault-tools/write-tools.ts` (records applied writes) and `service.ts`;
  - `src/ui/chat/renderers/permission.ts` (the Undo button), `src/ui/chat/context.ts` (an undo host);
  - `src/chatView.ts` and `src/main.ts` (the journal and the command);
  - `docs/architecture.md`, `docs/known-gaps.md`.
- Depends on `vault-write-tools`.
- No dependency.
