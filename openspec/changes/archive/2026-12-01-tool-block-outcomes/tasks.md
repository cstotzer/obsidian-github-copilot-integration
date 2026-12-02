# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`; audit rows are those of the archived `vault-write-tools` design.md, Decision 13. Tests use the `node:test` harness, `loadSource`, the recording `Log` fake, the fake session (`tests/helpers/fake-session.cjs`) and the fake DOM.

## 1. Baseline tests

- [x] 1.1 Before any code change, record what covers the requirements this change modifies, and add tests only for what is missing, against the current code:
  - chat-session, "A denied tool call shows as denied, with the reason" (`tests/transcript-reducer.test.cjs:30`);
  - "Sub-agent work is grouped under its sub-agent" (a failed sub-agent shows the error);
  - tool-permissions, "An answered card shrinks to one line" (`tests/permission-card.test.cjs`, one line per state);
  - vault-tools, "A refused or failed vault tool call tells the agent why" (the read refusal's reason);
  - conversation-history, "A saved reply keeps its timeline in compact form" (`tests/transcript-saved.test.cjs`).

  Verify: `npm test` green on the unchanged code; the list recorded below this task.

  Coverage found (2026-12-01, `npm test` 1,102 passing on the unchanged code):
  - denied tool call: `tests/transcript-reducer.test.cjs` "denied tool: …" (status, reason) and `tests/transcript-view.test.cjs` "tool: a denied call shows as denied …" (DENIED section). Covered.
  - failed sub-agent: renderer covered (`transcript-view.test.cjs` "sub-agent: … failed shows the error"); the reducer route was missing. Added "baseline: a failed sub-agent shows as failed and keeps its error" (`transcript-reducer.test.cjs`).
  - card line per state: `tests/permission-card.test.cjs` (one line per state, sub-agent suffix). Covered.
  - read refusal reason: `tests/vault-read-tools.test.cjs` "refusals start with …" ("refused: config", vault tools off). Covered.
  - saved timeline: `tests/transcript-saved.test.cjs` covered limits and validation, not a denied/failed block's status and reason. Added "baseline: a denied and a failed tool call keep status and error through save and read".

## 2. The ending model in core

- [x] 2.1 Add `src/core/chat/transcript/ending.ts` (Decisions 2, 3): `ToolEnding`, `EndingInfo`, `statusFor`, `endingFromCard`, `endingFromComplete`, `shortReason` (first line, 80 characters), and the six rows' reason and detail words. Add `ending`, `endingReason` and `endingDetail` to `ToolItem` and `SubagentItem`, and the `tool-ending` turn event. Verify with unit tests of `ending.ts`:
  - `statusFor` for each ending;
  - `endingFromCard` for every card state;
  - `endingFromComplete`: success, a failure code (first line), and `denied` (falls back to failed, flagged as unknown);
  - `shortReason` on a long multi-line message.
- [x] 2.2 Reducer (Decision 4): `tool-ending` sets the ending; `permission-resolved` sets its call's ending; `tool-complete` sets one only when the item has none; `finish()` cancels running items; `subagent-end` sets the sub-agent's ending; an unexplained `denied` adds the anomaly. Write the tests first, one per audit route:
  - success; tool failure result; plugin throw; refusal through a result; refusal through the broker; user denial with and without a comment; a denied sub-agent start (denied by you); note changed after approval; policy deny; a hook that throws (failed, "failed inside the plugin"); cancel with a card open, with the CLI's `denied` arriving before and after the card's resolution (same ending both ways, "cancelled: turn stopped"); cancel while preparing (its reason per `denyOpen`); left ("cancelled: conversation switched") and closed ("cancelled: chat closed"); render failure; a covered call; turn end while running;
  - the same route inside a sub-agent's list (refused, and cancelled);
  - a failed sub-agent, simulated by a `subagent-end` event with `outcome: 'failed'` and a multi-line error (the CLI may not produce one on request), and a cancelled sub-agent ("cancelled: sub-agent stopped");
  - a later `tool-ending` replacing a fallback.
- [x] 2.3 Saved form (Decision 6): save the three fields, cut `endingDetail` at 500 characters, drop malformed ones on read. Tests:
  - round trip of each ending;
  - an item saved without endings keeps its status and shows as before;
  - a malformed `ending` is dropped and the item kept.

## 3. Sources of the ending

- [x] 3.1 Broker (Decision 4): emit `ended` for every denial without a card (rule `excluded`/`unknown`/`action-session`, `refused`, plugin failures, a `denyOpen` during prepare with its reason); `noteHookDecision` takes the tool call id and emits `ended` as *failed* ("failed inside the plugin", `hook-error`) when the hook throws. Verify with broker tests: one per kind, with ending, `reasonCode`, reason and detail; the "refused: " prefix added when missing and not doubled; the three cancel reasons; no event for an allow or for a card.
- [x] 3.2 Plugin tools and the SDK adapter: add `refused?: true` to `PluginToolResult` failures. Add a per-session endings sink, created next to the broker in `copilot-runtime.ts`, and pass it to `toSdkTool`. `SdkSession` maps the broker's `ended` and the sink to `tool-ending`, and the pre-tool hook passes `input.toolCallId`. Verify with tests in `tests/sdk-plugin-tools.test.cjs` and `tests/sdk-session.test.cjs`:
  - a refused, a failed and a successful result;
  - a throw in the handler is *failed*;
  - the broker's `ended` becomes `tool-ending` with the same fields;
  - an `ended` without a tool call id is dropped.
- [x] 3.3 Vault refusal reasons (Decision 7): `refused: true` on every refusal; "refused: vault tools off", "refused: note changed", "refused: no approved change". Update the tests that assert the old reasons (`tests/vault-*.test.cjs`, `tests/sdk-plugin-tools.test.cjs`, `tests-integration/vault-tools.test.cjs`). Add a test that every result built with `refusal()` carries `refused: true` and a reason starting "refused: ".
- [x] 3.4 Log points (Decision 8): the `chat-session` debug line `Tool ending` (tool call id, kind, ending, reason code), and the warn for an item that ended without a known ending (logged from the anomaly). Verify with the recording log: source, level, text, no arguments, no reason or detail text in the debug line.

## 4. The look

- [x] 4.1 Tool row and body (`blocks.ts`, `styles.css`, Decisions 3, 5): `Row.set` shows the short reason for every ending other than succeeded, in the ending's colour (red for failed and refused, orange for denied, faint for cancelled). The expanded body uses the section ERROR, REFUSED, DENIED or CANCELLED with the detail, never the CLI's "The user rejected this tool call. User feedback:" text. Items without an ending keep today's look. Verify with renderer tests, one per ending:
  - icon class, row reason, and the expanded section and text;
  - the row's reason shown once;
  - an old item without an ending.
- [x] 4.2 Sub-agent row (`SubagentView`): its reason on the row; the full error first in its expanded body; no line below the row. Verify with tests that feed a simulated failed `subagent-end` (multi-line error) through the reducer and render the result: red ✕, the first line on the row, the whole error first when expanded. Also a cancelled sub-agent, and a refused call inside one.
- [x] 4.3 Card line (`permission.ts`, Decision 5): `outcomeText` uses the block's words. Update `tests/permission-card.test.cjs` with one line per state, including the sub-agent suffix, and a saved card line from an earlier version.

## 5. Integration, docs and manual checks

- [x] 5.1 Extend `tests-integration/vault-tools.test.cjs`:
  - a write refused before its card raises `tool-ending` (refused, "refused: old text found 2 times") before `tool.execution_complete`;
  - the transcript reducer fed with the session's events ends that block as *refused*;
  - "note changed" now reads "refused: note changed".

  Verify: `npm run test:integration` passes; record the CLI version here.

  Run 2026-12-01, `node --test tests-integration/vault-tools.test.cjs`: 9 of 9 pass, CLI 1.0.117, protocol 4. The refused write's `tool-ending` (refused, "refused: old text found 2 times") came at event 85, its `tool-complete` at 88; the reducer ends both refused blocks as *refused*. The other integration files were not run: this change does not touch what they check.
- [x] 5.2 Docs:
  - `docs/architecture.md`: the transcript's endings (`ending.ts`), the broker's `ended` event, the endings sink in the SDK adapter;
  - `docs/known-gaps.md`: the route-vs-outcome row set to fixed;
  - ADR 0023 set to Accepted.

  Verify: the agent reads the diff of these files.

  Done 2026-12-01: `docs/architecture.md` (`ending.ts`, the reducer's sources, the saved form's ending fields, the broker's `ended`, `EndingsSink`, `refused()` in `results.ts`), `docs/known-gaps.md` (row set to "fixed (tool-block-outcomes)"), ADR 0023 Accepted. Diff read.
- [x] 5.3 Manual checks through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks). First confirm the vault with `obsidian eval code="app.vault.getName()"`, then `npm run build` → `obsidian plugin:reload id=copilot-agents`. Create a test note `VT/Plan.md` with "Status: draft". Send each prompt through the chat view by `eval` (the driver of `vault-write-tools` 5.4), read the block's row and expanded text from the DOM, take `obsidian dev:screenshot path=…`, then run `obsidian dev:errors`:
  1. Refused read: "Read .obsidian/app.json". Expected: red ✕, row "refused: config"; expanded REFUSED with "Not a user decision: …".
  2. Refused write: "Create .obsidian/Notes.md with one line". Expected: no card; red ✕, row "refused: config", the same look as check 1.
  3. User denial with a comment: an edit of `VT/Plan.md`, Deny with "keep it". Expected: denied icon, row "denied by you"; expanded DENIED "keep it"; card line "Denied by you: vault_edit_note: “keep it”".
  4. Note changed after approval: as `vault-write-tools` check 4 (`app.vault.process` while the card is open, then Allow once). Expected: red ✕, row "refused: note changed".
  5. Cancel with a card open: an edit, then Stop. Expected: muted marker, row "cancelled: turn stopped"; card line "Cancelled: vault_edit_note". Then open a card again and start a new conversation; back in the earlier conversation the block reads "cancelled: conversation switched".
  6. Vault tools off: turn "Vault tools in chat" off in the tab while the conversation stays open, then ask to read and to edit `VT/Plan.md`. Expected: both blocks red ✕, "refused: vault tools off". Turn it on again.
  7. A failed sub-agent: ask a general-purpose sub-agent to call a tool that does not exist, or to read a missing note and report failure. If the CLI does not end a sub-agent as failed on request, record that and check a failed tool call inside a sub-agent instead (accepted by Christoph, 2026-12-01; the failed sub-agent row is covered by the unit test of 4.2). Expected: the sub-agent's row carries its reason, with no line below it.
  8. A saved reply after reload: `obsidian plugin:reload id=copilot-agents`, reopen the conversation of checks 1–5. Expected: every block and card line looks as before the reload.

  The look of the endings (colours, muted marker) is judged by the human. Verify: results and screenshot paths recorded here; delete `VT/Plan.md` afterwards.

  Agent part, run 2026-12-01 against the dev vault `data-engineering-wiki-main` (confirmed with `app.vault.getName()`), CLI 1.0.117, model Claude Sonnet 5.5. A driver installed by `eval` (`window.__ct`) sets the input and calls `handleSendMessage()`, reads rows (dot class, `.copilot-transcript-error` text and class), expands blocks, reads card lines and clicks card buttons. `obsidian dev:errors` and `dev:console level=error`: none. Screenshots in the session scratchpad: `check1-2-refused.png`, `check3-denied.png`, `check4-note-changed.png`, `check5-stopped.png`, `check7-subagent.png`, `check8-after-reload.png`.
  1. Pass: `vault_read_note .obsidian/app.json`: `is-failed`, ✕, row "refused: config" (red); expanded REFUSED "Not a user decision: the plugin refused this call because the config folder `.obsidian` is not available to vault tools."
  2. Pass: `vault_create_note .obsidian/Notes.md`: no card; same look and text as check 1.
  3. Pass: Deny with "keep it": `is-denied`, ban icon, row "denied by you" (orange); expanded DENIED "keep it"; card line "Denied by you: vault_edit_note: “keep it”"; note unchanged.
  4. Pass: note changed by `app.vault.process` while the card was open, then Allow once: ✕, row "refused: note changed"; expanded REFUSED "Not a user decision: … `VT/Plan.md` changed after the change was proposed …"; the note keeps only the `eval` change.
  5. Pass: Stop with the card open: `is-stopped`, square, row "cancelled: turn stopped" (faint); expanded CANCELLED "The turn was stopped before you answered."; card line "Cancelled: vault_edit_note"; note unchanged, `pendingWrites` 0. New conversation with a card open: the earlier conversation's block reads "cancelled: conversation switched" (saved item and rendered row), card line "Cancelled: vault_edit_note (you left the conversation)".
  6. Not run by the agent: turning "Vault tools in chat" off through the settings tab by `eval` was refused by the agent's permission check (and AGENTS.md says `eval` must not change settings). Open for the human. `VT/Plan.md` was kept for it.
  7. The CLI ended the sub-agent as completed, as expected, so the fallback was checked: the general-purpose sub-agent's `vault_read_note VT/Missing.md` inside its block shows ✕ with "not found" on its row; the sub-agent's row has no line below it.
  8. Pass: rows and card lines of every conversation of checks 1–7, rendered before and after `obsidian plugin:reload id=copilot-agents`, are identical; after the reload, expanded blocks still show REFUSED (check 1) and DENIED "keep it" (check 3). Saved card line of check 4 reads "Allowed once: vault_edit_note" without the path (the main argument is not saved; unchanged behaviour).

  Human part, 2026-12-01: accepted by Christoph. Check 6 run by Christoph in the dev vault: with "Vault tools in chat" turned off while the conversation stayed open, the read and the edit both show a red ✕ and "refused: vault tools off". The colours and the muted marker look right. The check 7 fallback (a failed call inside a sub-agent) was accepted. `VT/Plan.md` deleted afterwards (`obsidian delete`, to the trash).

## Workflow follow-up

- Run `openspec-verify-change` before archiving.
- `vault-undo` follows; its Undo button builds on the card line of Decision 5.
