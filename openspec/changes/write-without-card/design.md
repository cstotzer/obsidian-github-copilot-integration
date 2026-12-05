# Design: write-without-card

## Context

Today (`release/1.5` at `c303b12`) a write goes like this (ADR 0022, vault-write-tools design.md Decisions 3 to 6):

1. The CLI sends a permission request for `vault_create_note` or `vault_edit_note` (write tools have no `skipPermission`, `src/adapters/sdk/plugin-tools.ts:62-67`).
2. `PermissionBroker.handle` finds the write rule (`writeRuleOf`, `src/core/permissions/broker.ts:155`) and runs `prepareThenRoute` (`broker.ts:169`): the rule's `prepare` (`planEdit` / `planCreate`, `src/core/vault-tools/plan.ts:94`, `:182`) reads the note fresh and stores a plan (`before`, `after`) in `PendingWrites` (`src/core/vault-tools/pending.ts`) under the tool call id. A refusal is denied without a card.
3. The policy answers `ask` for a write (`src/core/permissions/policy.ts:39`); the card shows the plan as a diff (`src/ui/chat/renderers/permission.ts:280`).
4. After Allow once the handler `applyPlan` (`src/core/vault-tools/write-tools.ts:116`) takes the plan and writes it with `replaceIfUnchanged` (edit) or `createIfAbsent` (create); a note that changed meanwhile is refused as "note changed".

Several edits to one note in one step are all planned against the same text, so every edit after the first fails as "note changed" (bug of 2026-12-04, PM repo). Since `turn-review` (ADR 0036) every applied write joins the note's review in the Changed notes block, where the user declines it and keeps their own edits. The review binds tool calls to the conversation on `tool-start` as well as on the card (`src/core/chat-session/session-manager.ts:319`), so it keeps working without a card.

## Goals / Non-Goals

**Goals**

- No card for writes while "Agents can change notes" is on, for the chat agent and its sub-agents.
- Edits apply to the note's current text in one read-and-write step; several edits to one note in one step all apply.
- Remove the plan before the card and everything only it used.
- Texts (tool descriptions, system message, setting) say that changes apply at once.
- An integration case for the bug, which also records the order of request, decision and handler.

**Non-Goals**

- `vault_edit_note` with a list of edits (a later, separate change).
- Editor highlights (`change-highlights`).
- Changes to the review set, the Changed notes block, Decline or the declined-notes line.
- Removing the approval card's note-label code (Q7).

## Decisions

### Decision 0 (Accepted). What Christoph accepted

Christoph, 2026-12-05, drafts/agent-write-review.md ("Ok" to the plan and to questions A to C):

- No card for writes while "Agents can change notes" is on; the toggle stays the one switch; no stored setting changes, so no migration. Sub-agents' writes run the same way. Action sessions stay denied.
- "Allowed folders" is still enforced in the handler, on every call.
- Edits apply to the note's current text inside `vault.process`; several edits to one note in one step all apply. Create keeps "fails if a note is there".
- `PendingWrites` and the write rules' `prepare`/`release` go.
- Out: `vault_edit_note` with a list of edits (Christoph, BRIEF thread 2026-12-05 15:50Z, "1").

The constraint in `openspec/config.yaml` "Agent writes to the vault require user approval by default" still holds: "Agents can change notes" is off by default, and turning it on is the user's approval.

### Decision 1 (Q1, Proposed). The toggle is checked in the handler only; the policy allows write tools by rule

`decide()` (`policy.ts`) returns `{ type: 'allow', by: 'rule' }` for a `custom-tool` request whose rule exists, read or write. The `isWrite` exception before the session-approval check (`policy.ts:27-28`) goes: no write has a session scope, so `approvals.covers` never matches one. Action sessions are still denied first (`policy.ts:25`). The policy stays a pure function of the request and the rules.

The toggle is already enforced twice outside the policy: `VaultTools.tools()` offers the write tools only while it is on (`src/core/vault-tools/service.ts:109`), and every write handler starts with `refuseWriteWhenOff` (`src/core/vault-tools/context.ts:32`). A session created while it was on, after the user turned it off, keeps the tools but every call is refused "note changes off", as today.

Why not in the policy: it would need the live settings, and it would only add a second refusal path with a different ending (denied by rule instead of refused by the tool).

### Decision 2 (Q6, new, Proposed). Write tools keep the permission request; no `skipPermission`

Write tools stay without the SDK's `skipPermission`, so each write still reaches the broker and is decided by rule. Reasons: the broker's info line ("Decision: custom-tool vault_edit_note → allowed by rule after N ms") stays the audit line for every write; a failure while deciding still denies (fail closed); action sessions are still denied by the policy. Cost: one request round trip per write, a few milliseconds. `plugin-tools.ts` does not change.

### Decision 3 (Q2, Proposed). The write step is `VaultPort.transform`; the run that wrote gives `before` and `after`

The edit handler runs, in order:

1. `refuseWriteWhenOff`.
2. The argument checks of today's `planEdit` (`old_text` non-empty and at most 50,000 characters, `new_text` a string of at most 200,000, the two not equal).
3. `resolveNoteArg` (path or link, scope; a link's heading or block is ignored) and `stat` (a folder, or no note), as today.
4. `port.transform(path, fn)`. `fn(text)` finds `old_text` in `text` (with today's Windows line-ending fallback), and:
   - one occurrence: builds `after`; if it is longer than 1,000,000 characters it records "too large" and returns `null`; else it records `{ before: text, after }` and returns `after`;
   - none or several: records the count and returns `null`.

   Each run overwrites what the last run recorded. `transform`'s contract says `fn` may run more than once; the text written is the answer of the last run, so the record of the last run is the one that wrote.
5. The outcome: `written` → journal entry with the recorded `before`/`after`, the info line, success; `unchanged` → the recorded refusal (not found, found n times, too large); `missing` → "note missing" (it vanished after `stat`); a throw → the error line and `writeFailed`.

The pure part (find once, Windows fallback, build `after`) becomes `replaceOnce(text, oldText, newText)` in `src/core/vault-tools/plan.ts`, unit-tested without a vault.

`transform` already exists for Decline (turn-review Decision 3) and does what the edit needs. A new port method would duplicate it. `VaultPort.replaceIfUnchanged` loses its only caller and goes (port, `src/adapters/obsidian/vault.ts:123`, `tests/helpers/fake-vault.cjs`, `tests-integration/helpers/folder-vault.cjs`, its tests in `tests/obsidian-vault-write.test.cjs`). `readFresh` stays (`review.ts:160` uses it).

Create runs today's `planCreate` checks (placement, scope, note exists, other case, parent folders) in the handler and then `createIfAbsent`; `exists` (a note appeared after the check) is refused as "note exists".

**Order of several calls.** The handlers run in the order the CLI calls them. `vault.process` reads and writes one note in one step, so two handlers on one note never interleave inside a step: the second sees the first's result. The integration case (task 4.1) records the actual order of request, decision and handler for three parallel calls; the result goes into tasks.md.

### Decision 4 (Q3, Proposed). What goes from the broker, the types and the card, and what stays

Callers checked with `grep` on `c303b12`.

| Goes | Where | Only caller |
| --- | --- | --- |
| `prepareThenRoute`, `writeRuleOf`, `prepared`, `preparing`, `releasePlan`; the plan release in `denyOpen` and `finish` | `broker.ts` | the write path |
| `ToolRule.prepare`, `ToolRule.release`, `PrepareResult`, `WritePreview`, `PermissionAsk.preview` | `src/core/permissions/types.ts` | broker, `write-tools.ts`, `card.ts` |
| `DenyRuleReason` `'refused'` and the `refused` branch of `endingFromRule` | `types.ts`, `src/core/chat/transcript/ending.ts:115` | `prepareThenRoute` |
| `endingFromDenyOpen` | `ending.ts:103` | `prepareThenRoute` |
| `PREPARE_FAILED_FEEDBACK`, `refusedFeedback` | `src/core/permissions/feedback.ts` | `prepareThenRoute` |
| `PermissionCardData.diff` | `src/core/permissions/card.ts` | `ask.preview` |
| `PermissionItem.diff` and its two lines in the reducer | `src/core/chat/transcript/items.ts:147`, `reducer.ts:402`, `:434` | the card's diff |
| `renderDiff`, `DIFF_MAX_CHARS`, the diff key handling (`diffView`, `diffEl`) | `src/ui/chat/renderers/permission.ts` | the card's diff |
| `.copilot-permission-diff*` rules | `styles.css:1311-1320` and around | `renderDiff` |
| `lineCounts` | `plan.ts:52` | `renderDiff`, the "Planned" debug line |
| `PendingWrites`, `pending.ts`, `VaultTools.pendingWrites` | `src/core/vault-tools/` | the write path |
| `NO_APPROVED_CHANGE`, `noteChanged` | `src/core/vault-tools/results.ts:100`, `:106` | `applyPlan` |
| `replaceIfUnchanged` | port, adapter, fakes | `applyPlan` |

**Stays:** `ToolRule.name`, `access`, `describe` (the card and the `ask`'s main argument); the approval card for URL, MCP and sub-agent requests; `denyOpen` for open cards; `REFUSAL_PREFIX` and `refusal()`/`refused()` (handlers' refusals); `EndingReasonCode` `'refused'` (tool results use it); `PermissionItem` and the saved one-line card; `src/ui/chat/renderers/diff-view.ts` (`src/ui/editor/editor-actions.ts` uses it); `readFresh`.

**Stored conversations (scope item 8).** A saved reply never held a card's diff: the reducer drops `diff` when a card is answered (`reducer.ts:433-434`) and `saved.ts` keeps only the one line. An answered write card in a conversation saved before this change shows as before: "Allowed once: vault_edit_note …" (or denied, cancelled). Removing `PermissionItem.diff` changes nothing for those, because they never had it. No migration.

### Decision 5 (Q4, Proposed). A write shows as its tool block, as a read does

No UI change. The tool row (`src/ui/chat/renderers/blocks.ts:189-215`) resolves the call's path or link to the note on each update (`pathTarget`), so an edit's row names the note by its label, and a create's row links the new note once the call ended. While a create given a link runs, the row shows the link's note part as text (the branch at `blocks.ts:207`), as it does today for a create refused before a card. The block's body holds the result ("Edited [[Projects/Plan]]: replaced 1 passage …"). The card-derived note (`noteOfCardFor`, `reducer.ts:200`) is no longer reached for writes and stays for other cards.

### Decision 6 (Q5, Proposed). No new `tool-permissions` line

The broker already logs every decision at info: `Decision: custom-tool vault_create_note → allowed by rule after N ms` (`broker.ts` `logDecision`), without arguments. That says a write ran without a card. The draft's "debug that a write tool was allowed by the toggle" would repeat it; no new line.

### Decision 7 (Proposed). Texts

The exact strings are in the Texts section. The edit tool keeps "For several changes, call it once per change" and adds that each applies to the note as the calls before it left it, so the model knows that parallel calls are fine. Christoph may prefer a shorter setting description; the one below names the block by its title.

### Decision 8 (Q7, new, Proposed). The approval card's note-label code stays

After this change no vault tool shows a card: reads skip the request, writes are allowed by rule. The card's note label (`mainArgNote` on the card and on its "allowed once" line, `permission.ts:98`, `:174-177`, `:198`; the write rules' `describe`) and the tool-permissions requirements "An approval card names a vault tool's note by its label" and "… other main argument without `.md`" are therefore reached by no live card. They stay in this change: removing them touches the card, the reducer, the SDK mapping and two requirements, and a future plugin tool that asks (e.g. a delete) would need them again. Recorded as a found known gap. Alternative: remove them here (about two more tasks).

### Decision 9 (Proposed). ADR 0037, and when 0021 and 0022 are marked

[ADR 0037](../../../docs/adr/0037-agent-note-writes-apply-without-a-card-while-note-changes-are-on.md) records Decisions 1 to 4 and names the superseded sentences:

- ADR 0021, Decision: "Plugin tools register a rule: read tools are allowed, write tools always ask and never offer a session option." Consequences: "The change that brings its first writes adds the diff to the card's reserved detail section, built from the before/after text the rule supplies."
- ADR 0022, Decision: "A write is prepared before its card.", "A write runs only against the approved plan.", "Plans are cleaned up with their card and turn." (each in full); "Its write cards show inside its block and name it."; in "Handlers never throw", the refusals "note changed" and "no approved plan". Alternatives: the reason against "Recompute the change in the handler". Consequences: "Every write tool in M3 … provides `prepare`, and the card shows its plan." and "The broker's `handle` awaits the rule's `prepare` for write tools."

ADR 0037 is drafted as Proposed. Only after Christoph accepts it (gate P), APPLY sets it to Accepted and adds "Superseded in part by 0037" to the status lines of 0021 and 0022 and to `docs/adr/README.md` (task 5.1). If he has not accepted it by then, the task stops and reports.

## Texts

**`vault_create_note` description** (`write-tools.ts`, `CREATE_DESCRIPTION`): replace "The user sees the full text and must approve it." with "The note is created at once; the user reviews the agent's changes afterwards." The rest stays.

**`vault_edit_note` description** (`EDIT_DESCRIPTION`): replace "The user sees a diff and must approve it. For several changes, call it once per change." with "The change applies at once; the user reviews the agent's changes afterwards. For several changes, call it once per change; each applies to the note as the calls before it left it."

**System message, writes on** (`CHAT_SYSTEM_MESSAGE_READ_WRITE`, `src/core/chat-session/session-manager.ts:59`): replace "The user sees each change as a diff and approves or denies it; never claim a change was made unless the tool reported success." with "Each change applies at once; the user reviews the changed notes afterwards and may decline them. Never claim a change was made unless the tool reported success." and "If a change is denied or refused, do not repeat it unchanged; tell the user what happened." with "If a change is refused, do not repeat it unchanged: read the note again, or tell the user what happened."

**Setting description** (`VAULT_WRITE_TOGGLE_DESCRIPTION`, `src/ui/settings/vault-tools-section.ts:12`): "Agents in the chat always read, list and search your notes, only within "Allowed folders". Turn this on to let them also create and edit notes: changes apply at once, without asking. Review them under "Changed notes" above the chat input, where you can decline them. New conversations get the write tools; in open conversations, changes are refused while this is off."

**Edit refusals** (`results.ts`, built with `refused()`, so they start "Not a user decision: the plugin refused this call because"):

| Reason (row) | Message clause |
| --- | --- |
| `old text not found` | "old_text was not found in [[Path]] as it is now, so nothing was written. Read the note again and copy the passage exactly, including spaces and line breaks" |
| `old text found N times` | "old_text occurs N times in [[Path]] as it is now, so nothing was written. Read the note again and include more of the surrounding text so it occurs once" |
| `too large`, `note missing`, `is a folder`, `nothing to change`, `invalid arguments` | as today (`plan.ts`) |

**Create refusal when a note appeared** (`createIfAbsent` → `exists`): reason `note exists`, "[[Path]] exists, so nothing was written. Use vault_edit_note to change it". The same reason and text as the check before the write.

## Log points

Source `vault-tools` unless named. Never note text, `old_text` or `new_text`.

| Point | Level | What | Where | Test |
| --- | --- | --- | --- | --- |
| A write applies | info | `Write applied: <tool> <path> (<before> → <after> characters)`; create: `(new, N characters, placed by <rule>)` (unchanged) | `write-tools.ts`, after `written`/`created` | `tests/vault-write-tools.test.cjs` |
| An edit's passage not once in the current text | warn | `Write refused (old text not found): vault_edit_note <path>`, or `(old text found N times)` (the text `refuse()` already writes) | `write-tools.ts`, after `unchanged` | same, with the recording log fake |
| Other refusals (scope, off, exists, folder, invalid, too large) | warn | as today | `context.ts`, `plan.ts` checks | existing tests, kept |
| A write fails | error | `Writing <path> failed`, error as detail (unchanged) | `write-tools.ts` | existing test, kept |
| Placed new note | debug | as today | `plan.ts` | existing test |
| Write allowed | info (`tool-permissions`) | existing decision line, "allowed by rule" | `broker.ts` `logDecision` | `tests/permission-broker.test.cjs` |
| **Removed** | warn | `No approved change for <id>` | `write-tools.ts:119` | test removed |
| **Removed** | warn | `Write refused (note changed): <tool> <path>` | `write-tools.ts:138` | test removed |
| **Removed** | debug | `Planned <tool> <path>: N lines removed, M added, T ms` | `plan.ts:89` | test removed |
| **Removed** | error (`tool-permissions`) | `Preparing <tool> failed, denied` | `broker.ts` | test removed |

## Libraries considered

| Need | Considered | Pick |
| --- | --- | --- |
| Read and write a note in one step | Obsidian `vault.process` (behind `VaultPort.transform`); `vault.read` + `vault.modify` | `vault.process`: already used by Decline; no key typed meanwhile is lost |
| Diff for the card | `@codemirror/merge` | No longer needed for the card; stays bundled for the editor actions' diff (`diff-view.ts`) |

No new library.

## Evidence table (baseline requirements this change touches)

Tests first (task 1.1) against today's code, before anything moves. Test names are planned.

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| A write after Allow once is written and journaled | `write-tools.ts:116-152` (`applyPlan`) | `write-tools.ts` `applyEdit`/`applyCreate`, no plan | `vault-write-tools.test.cjs` "an edit is written and journaled with the text before and after" |
| Scope refusal ("refused: allowed") | `plan.ts:115` (`resolveNoteArg`), `context.ts:39` (`checkScoped`) | the same calls, in the handler | "an edit outside Allowed folders is refused and writes nothing" |
| "note changes off" | `context.ts:32` (`refuseWriteWhenOff`), called in `plan.ts:96` and `write-tools.ts:123` | `write-tools.ts`, first call of each handler | "a write while note changes are off is refused" |
| Journal entry → review | `write-tools.ts:143`, `journal.ts` `record` | unchanged call, recorded `before`/`after` | "an applied write opens the note's review" |
| Applied-write info line | `write-tools.ts:146`, `:149` | unchanged text | "the applied line names tool, path and sizes, no note text" |
| Read tools allowed by rule | `policy.ts:39` | `policy.ts`, read and write | `permission-policy.test.cjs` |

## Architecture (ADR 0011)

- `src/core/permissions/` (policy, broker, types, card, feedback) and `src/core/chat/transcript/` (ending, items, reducer): removals and the policy change; core only.
- `src/core/vault-tools/` (`write-tools.ts`, `plan.ts`, `results.ts`, `service.ts`; `pending.ts` removed): the handlers on `VaultPort` only.
- `src/core/ports/vault.ts`, `src/adapters/obsidian/vault.ts`: `replaceIfUnchanged` removed; `transform` unchanged.
- `src/ui/chat/renderers/permission.ts`, `styles.css`, `src/ui/settings/vault-tools-section.ts`: card diff removed, description text.
- No new port, folder or `main.ts` wiring. `docs/architecture.md` changes in the permissions and vault-tools entries and the write path (task 5.1).
- Platform: no difference. `vault.process` behaves the same on Windows, macOS and Linux; the Windows line-ending fallback stays.

## Risks / Trade-offs

- **Writes before the user saw them** (prompt injection from a read note or page; Sync picks up unreviewed text) → the toggle is off by default, "Allowed folders", the Changed notes block with Decline, `change-highlights` next; the setting's description says it.
- **The model sends two edits of the same passage** → the second finds no passage and is refused with "read the note again"; no edit undoes another.
- **`transform` runs `fn` more than once** → the last run's record is used, which is the run whose answer was written (Decision 3). A test with a fake vault that runs `fn` twice covers it.
- **A user edit between the agent's read and its write** → applied to the current text, so the user's edit stays; only an edit of the passage itself makes the call fail.
- **Loss of the card's guard against a late handler** (a plan never outlived its turn) → with no plan, a late handler writes what its arguments say, with the setting and scope checked at that moment. The CLI runs handlers only during the turn.

## Migration Plan

No stored setting changes, no migration (ADR 0013). Saved conversations show answered write cards as before (Decision 4). Rollback: revert the branch.

## Open Questions (for gate P)

1. **Q1** toggle checked in the handler only, policy allows writes by rule: Proposed, pick as Decision 1.
2. **Q2** `VaultPort.transform`, last run's record; `replaceIfUnchanged` removed: Proposed, Decision 3.
3. **Q3** what goes and stays: Proposed, Decision 4.
4. **Q4** tool row as for reads, no UI change: Proposed, Decision 5.
5. **Q5** no new `tool-permissions` line: Proposed, Decision 6.
6. **Q6 (new)** write tools keep the permission request (no `skipPermission`): Proposed, Decision 2.
7. **Q7 (new)** the card's note-label code and its two requirements stay, recorded as a found gap: Proposed, Decision 8.
8. **Wording** of the setting description and the system message (Texts): Proposed.
9. **ADR 0037** Proposed; on acceptance APPLY marks 0021 and 0022 "Superseded in part by 0037" (Decision 9).
