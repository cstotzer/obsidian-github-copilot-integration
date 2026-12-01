# Proposal

## Why

After `vault-write-tools` the agent changes notes only after the user approved a diff. But an approved change can still turn out wrong, and Obsidian's editor undo does not cover writes made through the vault. FR-11 and the M3 gate ask that every agent write can be undone. This change adds an undo journal for the current Obsidian run, an Undo button on each applied write, and a command.

The undo was split out of the vault write change while proposing. Writes plus undo came to about 20 tasks. The diff library integration and the broker's preparing step each need their own checks in Obsidian, so one session could not apply both comfortably.

## Decisions

Christoph, 2026-12-01 (as given):

- **Undo:** for the current Obsidian run only: an Undo button on each applied write's card and a command "Undo last agent edit"; undo is refused when the note changed since the write.

Christoph, 2026-12-01, after trying the first build in the dev vault (two gaps, both part of this change):

- **Tell the agent:** after an undo, the conversation the write came from tells the agent with its next user message, so its next reply does not assume the undone change is still there.
- **Log the trigger:** the undo log lines say whether the Undo button or the command triggered it.

## What Changes

- **An undo journal in memory** (`src/core/vault-tools/journal.ts`): one entry per applied write, with the path, the text before (or "created"), the text after, the time and the tool call id. It is empty after Obsidian restarts or the plugin reloads.
- **Undo** restores the before text of an edit, or moves a created note to the trash. It does either only if the note still holds the text the agent wrote. Otherwise it shows a notice with the reason, and nothing changes.
- **An Undo button** on the one-line form of an applied write's card. After an undo the line says "Undone". The button's tooltip says that undo lasts until Obsidian restarts.
- **A command "Undo last agent edit"**: it undoes the newest applied write that hasn't been undone yet.
- **The agent is told about an undo.** After an undo is applied, the conversation the write came from gets a short note. It goes to the agent with that conversation's next user message, before the user's text, and is not shown as part of the user's message in the transcript. It names the note and the tool, says that the user undid the edit or creation and that the note is back to its earlier text (or in the trash), and asks the agent to read it again before relying on it. One note per undo, in order; none for a refused or failed undo; dropped when the conversation is gone. Never note text.
- **The trigger is logged.** The applied and refused undo lines name the trigger: `button` or `command`.
- **Undo ignores the scope and the on/off setting** (agreed by Christoph, 2026-12-01). It only reverses the agent's own write, and only while the note still holds that text. A changed "Allowed folders" or vault tools turned off don't block it.

## Capabilities

### New Capabilities

None (`vault-tools` exists from `vault-read-tools`).

### Modified Capabilities

- `vault-tools`: undoing an agent write, from its card line and from the command; undo refused when the note changed; undo independent of the scope and the setting; undo only for the current run; the agent told about an undo with the next message; undo log points with the trigger.

`chat-session` is not modified: its send path carries the undo note before the user's text, but what the agent is told is part of `vault-tools`' requirement, and the user's message, the transcript and the chat-session log lines stay as they are.

`tool-permissions` is not modified: the card's one line keeps its text and outcome; the Undo button next to it is part of `vault-tools`' undo requirement.

## Settings and log output

- **Settings:** none.
- **Log output:** `vault-tools` adds:
  - info: an undo applied, or refused with its reason, each naming the trigger (`button` or `command`);
  - error: a restore or trash that throws;
  - debug: an undo note queued for a conversation, the notes sent with a message, a note dropped because its conversation is gone.

## Out of scope

- A persisted journal (undo after a restart). M3, if wanted.
- Undo for writes made by the user, or redo.
- Writes through the open editor so that Ctrl+Z undoes them (known gap from `vault-write-tools`).
- Removing folders that a create made (they stay after undo).
- Undo of an older write when a newer write changed the same note since: it is refused as "note changed". Undo the newer one first.

## Known gaps

Found while trying the first build in the dev vault (2026-12-01) and fixed by this change; added to `docs/known-gaps.md` as fixed rows:

- the agent is not told about an undo, so its next reply assumes the undone change is still there;
- the undo log lines don't say whether the button or the command triggered the undo.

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
  - `src/ui/chat/renderers/permission.ts` (the Undo button), `src/ui/chat/context.ts` (an undo host), `src/ui/chat/undo-host.ts` (new: the chat view's undo host);
  - `src/chatView.ts` and `src/main.ts` (the journal, the command, the undo notes);
  - `src/core/vault-tools/undo-notes.ts` (new: the notes for the agent, per conversation);
  - `src/core/chat-session/session-manager.ts` (ties a write's tool call to its conversation; puts the notes before the next message);
  - `docs/architecture.md`, `docs/known-gaps.md`.
- Depends on `vault-write-tools`.
- No dependency.
