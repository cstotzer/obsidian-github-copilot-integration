# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`. Tests use the `node:test` harness, `loadSource`, the fake `VaultPort` and the recording `Log` fake. Requires `vault-write-tools` merged into `feat/vault-tools`.

## 1. Baseline tests

- [ ] 1.1 Before any code change, add tests against the current code for what this change touches, and record them here with `file:line`:
  - the one-line form of an `allowed-once` card (its text, no buttons);
  - the `applied` result of the write handlers;
  - the command list in `main.ts`.

  List what already covers them first.

  Verify: `npm test` green on the unchanged code; the list recorded below this task.

## 2. Journal and trash in core and the adapter

- [ ] 2.1 Add `trashIfUnchanged` to `VaultPort`, the fake vault and `ObsidianVault` (Decision 3). Verify: adapter tests with the Obsidian stub. `trashed` calls `fileManager.trashFile` once; `changed` and `missing` call it never.
- [ ] 2.2 Add `UndoJournal` (`journal.ts`, Decision 2) with its log lines (Decision 6). Verify: tests against the fake vault:
  - undo an edit (restored), and a create (trashed);
  - refused when the note changed, and when it is missing; the entry stays `applied`;
  - already undone;
  - unknown id;
  - a throwing vault gives `failed` with an error line;
  - `undoLast` takes the newest `applied` entry and does not skip a refused one;
  - the 100-entry cap;
  - `changed` events after record and undo;
  - no note text in any log line;
  - undo works with vault tools off and outside the allowed folders.
- [ ] 2.3 Record applied writes: the write handlers call `journal.record` after `written`/`created`, never after a failure; `VaultTools.journal`. Verify: handler tests. An applied edit and create each add one entry with path, before (or null) and after. A "note changed" failure adds none.

## 3. UI and command

- [ ] 3.1 Add the undo host to `RenderContext` and the Undo button / "Undone" text on the one line (Decision 4). `PermissionView` subscribes through the undo host for its `toolCallId`, re-renders its line on a change and unsubscribes in `destroy()`; the chat view passes `plugin.vaultTools.journal` as `undo` in `renderContext()`. Add the notices helper. Verify: renderer tests with a fake undo host:
  - no entry → no button;
  - `applied` → a button with the tooltip "Available until Obsidian restarts";
  - a click calls `undo` and shows the notice text;
  - `undone` → "Undone" and no button;
  - a denied card has no button;
  - a journal event re-renders only the line of that entry's card, also for a card inside a sub-agent block;
  - `destroy()` unsubscribes.
- [ ] 3.2 Add the command "Undo last agent edit" (`undo-last-agent-edit`, Decision 5), using `undoLast` and the notices. Verify: a `main.ts` test with the Obsidian stub:
  - the command is registered without a hotkey;
  - with no entry, the notice is "No agent edit to undo in this Obsidian session.";
  - with two entries, two runs undo the newer first.

## 4. Docs and manual checks

- [ ] 4.1 Update the docs:
  - `docs/architecture.md`: the `vault-tools` row (undo journal built), and Source files;
  - `docs/known-gaps.md`: the undo rows `vault-write-tools` already added (proposal.md, Known gaps) still match what is built; add a row only for a new gap;
  - check the `vault-tools` row of `docs/product-spec.md` (FR-11 now complete for the first slice).

  Verify: the agent reads the diff of these files.
- [ ] 4.2 Manual checks through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks). First confirm the vault with `obsidian eval code="app.vault.getName()"`, then `npm run build` → `obsidian plugin:reload id=copilot-agents`. For each check, take `obsidian dev:screenshot path=…` and run `obsidian dev:errors`:
  1. Edit `VT/Plan.md` through the agent, then Allow once: the one line shows Undo. Click it (DOM): the note holds the old text (`eval` reads it), and the line says "Undone".
  2. Create `VT/New.md`, then Allow once, then Undo: the note is gone from the vault. With "Deleted files" set to `.trash`, it is in `.trash` (`obsidian eval` lists it).
  3. Edit `VT/Plan.md`, then Allow, then change the note by `eval`, then Undo: the notice "changed since the agent's edit", and the note keeps the `eval` change.
  4. Two edits (`VT/Plan.md`, `VT/Other.md`), then run the command "Undo last agent edit" twice (`obsidian command id=copilot-agents:undo-last-agent-edit` or `eval` of `app.commands.executeCommandById`): `VT/Other.md` is restored first, then `VT/Plan.md`. A third run shows "No agent edit to undo in this Obsidian session."
  5. `obsidian plugin:reload id=copilot-agents`: the earlier card lines show no Undo button.
  6. The log file: info lines "Undo applied" and "Undo refused (note changed)"; no note text.

  The button's look and tooltip (human). Verify: results and screenshot paths recorded here.

## Workflow follow-up

- Run `openspec-verify-change` before archiving. After the three changes are archived, check the M3 gate wording in `docs/product-spec.md` for the first slice.
