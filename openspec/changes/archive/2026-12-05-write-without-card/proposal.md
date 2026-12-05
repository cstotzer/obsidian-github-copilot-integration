# Proposal: write-without-card

## Why

A user who works on notes with the agent turned "Agents can change notes" on on purpose. With it on, an approval card per write adds clicks but little safety, and it causes a bug: several edits to one note in one step are all planned against the note's original text, so every edit after the first fails as "note changed" and the agent proposes them again, with more cards. Since `turn-review`, every applied write joins the note's open review in the Changed notes block, where the user accepts or declines it per note and keeps their own edits. That review is now the place to say no, so the card can go.

This is change 2 of 3 from the draft "agent writes apply at once and are reviewed in the note", which Christoph accepted on 2026-12-05 ("Ok" to the plan and to questions A to C). `turn-review` is merged (PR 50); `change-highlights` follows.

## What Changes

- **BREAKING (user-visible): no approval card for writes.** While "Agents can change notes" is on, `vault_create_note` and `vault_edit_note` run without a card, for the chat agent and its sub-agents. The policy allows them by rule, as it does the read tools. The permission request still reaches the plugin and is logged as "allowed by rule". Action and inline-edit sessions still get no tools.
- **"Allowed folders" is still enforced** in the handler on every call. A refused path ends as a failed tool call ("refused: …" on its row), never as a card.
- **Edits apply to the note's current text.** The handler looks for `old_text` in the note as it is at the moment of the write, inside one read-and-write step (`vault.process`). It must occur exactly once there; otherwise nothing is written and the agent is told to read the note again. Several edits to one note in one step all apply, one after the other: the plugin runs its own writes to one note through a per-note queue, so it does not depend on how Obsidian orders simultaneous `vault.process` calls. Create still fails when a note is at the path. The journal, and so the review, records the text before and after the step that actually wrote.
- **The plan before a card goes:** `PendingWrites`, the write rules' `prepare` and `release`, the broker's prepare path, the "no approved change" and "note changed" refusals, `VaultPort.replaceIfUnchanged`, and the write card's diff. Answered write cards in conversations saved before this change keep showing as their one line, as they do today.
- **Texts say it.** The descriptions of both write tools and the chat system message for writes on stop saying that the user approves each change. The setting's description says that changes apply at once and that the user reviews them in the Changed notes block above the chat input.
- **Integration case:** three parallel `vault_edit_note` calls on one note in one step all apply, with no card. It also logs the order of request, decision and handler for the three calls, as the bug report's probe asks.
- **New ADR 0037 "Agent note writes apply without a card while note changes are on", accepted by Christoph on 2026-12-05 (gate P).** It supersedes the parts of ADR 0021 (write tools always ask) and ADR 0022 (a write is prepared before its card and runs only against the approved plan) that this change ends.

### Trade-off

Without the card, a note or web page the agent reads can make it write before the user saw anything, and Obsidian Sync picks up text the user has not reviewed. The safety net is the toggle (default off, so writes still need the user's consent by default), "Allowed folders", the Changed notes block with Decline, and the editor highlights of `change-highlights` (next change). The setting's description says that changes apply at once and where to review them.

## Out of scope

- `vault_edit_note` taking a list of edits in one call: a later, separate change (Christoph, BRIEF thread 2026-12-05 15:50Z, "1").
- Editor highlights (gutter bar, removal marker): `change-highlights`.
- Any change to the review set, the Changed notes block, Decline or the declined-notes line, beyond what the new write path needs to keep them working.
- Per-chunk Accept/Decline, reviews that survive a restart, Reading view marks, a file-explorer dot, `rewind-note-edits`.
- Removing the approval card's note-label code (it now serves no vault tool; its two requirements go, the code stays; design.md, Decision 8).
- The user guide and the known-gaps register, which are updated after the merge.

## Settings and log output

- **plugin-settings:** no stored setting is added, renamed or removed, so there is no migration (ADR 0013). Only the description of "Agents can change notes" changes.
- **diagnostics-logging:** in `vault-tools`, the applied-write info line and the write-failed error line stay; a new warn line when an edit's `old_text` does not occur exactly once in the current text (tool, path, missing or several). The plan-path lines go: "No approved change for …", "Write refused (note changed): …" and the debug line "Planned …". `tool-permissions` gets no new line: its existing decision line already says "allowed by rule" for a write (design.md, Q5).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-permissions`: removed "Writes never get a session option", "A plugin write that cannot be done is denied without a card", "An approval card names a vault tool's note by its label" and "An approval card shows a vault tool's other main argument without `.md`"; added "Plugin write tools run without a card"; modified "Permission decisions are logged without arguments" (no refusal before a card, a write allowed by rule) and "A card from a sub-agent names the sub-agent" (an MCP call as its example).
- `vault-tools`: create and edit run without a card while note changes are on, edits apply to the current text and several edits in one step all apply; removed the write card's diff, "A write runs only if the note is still as shown", "A denied write changes nothing" and "Write cards name the note by its label"; modified the setting's description, sub-agent writes, "Vault writes are logged without note content" and the create-link scenarios; added how a write shows in the chat.

## Known gaps

From the PM register (`known-gaps.md`):

- **Fixes:** "Several `vault_edit_note` calls on one note in one turn: each gets its own approval card with a diff against the note before any edit, the first allowed edit is written, and every later one fails …" (bug `bugs/2026-12-04-several-edits-one-note.md`).
- **Partly fixes:** "One passage per `vault_edit_note` call: several changes to one note need several calls and several approval cards." One passage per call stays; there are no cards, and several calls in one step work.
- **Fixed by removal (the write card goes; stored conversations never kept the diff):**
  - "The diff on an approval card for a write will be plain text, without Markdown highlighting."
  - "An approval card for a change that is too large to show as a diff says "Too large to show as a diff: X → N lines." …"
  - "The diff on the write card of a new note shows an empty red "removed" line above the added text." (`diff-view.ts` stays for the editor actions, which never pass a missing "before".)
  - "A write card shows the tool's description as written for the agent, …"
- **Found:** unreachable note-label code on approval cards, kept for a future plugin tool that asks. `mainArgNote` on the card and its "allowed once" line, and the write rules' `describe`, serve no vault tool after this change, because reads skip the permission request and writes get no card. Its two tool-permissions requirements are removed here; the code stays (Christoph, gate P, B1; design.md, Decision 8).

## Impact

- `src/core/permissions/`: `policy.ts`, `broker.ts`, `types.ts`, `card.ts`, `feedback.ts`, `rules.ts`; `src/core/chat/transcript/` (`ending.ts`, `items.ts`, `reducer.ts`).
- `src/core/vault-tools/`: `write-tools.ts`, `plan.ts`, `note-queue.ts` (new), `pending.ts` (removed), `service.ts`, `results.ts`; `src/core/ports/vault.ts`; `src/adapters/obsidian/vault.ts`.
- `src/core/chat-session/session-manager.ts` (system message); `src/ui/settings/vault-tools-section.ts`; `src/ui/chat/renderers/permission.ts`, `styles.css`.
- Tests in `tests/`, `tests/helpers/fake-vault.cjs`, `tests-integration/vault-tools.test.cjs`, `tests-integration/helpers/folder-vault.cjs`.
- `docs/architecture.md`, `docs/adr/0037-…` (new, Accepted at gate P); ADR 0021 and 0022 get a "Superseded in part by 0037" line (task 5.1).
- No new library, no SDK or CLI change.
