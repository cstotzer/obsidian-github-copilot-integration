# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`. Tests use the `node:test` harness, `loadSource`, the fake `VaultPort` (`tests/helpers/fake-vault.cjs`, from `vault-read-tools`) and the recording `Log` fake. Requires `vault-read-tools` merged into `feat/vault-tools`.

## 1. Baseline tests

- [x] 1.1 Before any code change, add tests against the current code for the requirements this change modifies, and record them here with `file:line`:
  - chat-session, "Chat sessions are told to suggest content, not change files": with vault tools on, a new session gets the read-only "on" text from `vault-read-tools`; with them off, `CHAT_SYSTEM_MESSAGE`;
  - tool-permissions, "Writes never get a session option": a request for a registered write rule asks without a session scope;
  - tool-permissions, "An answered card shrinks to one line": the saved form has no arguments.

  Check what already covers them (`tests/permission-policy.test.cjs`, `tests/transcript-saved.test.cjs`, `tests/chat-session-manager.test.cjs`) and add only what's missing.

  Verify: `npm test` green on the unchanged code; the list recorded below this task.

  Done (2026-12-01): all three were covered already; no test added. `npm test` green (967 tests) on the unchanged code.
  - chat-session: `tests/chat-session-manager.test.cjs:271` (on = the read-only "on" text, off = `CHAT_SYSTEM_MESSAGE`, today's wording pinned at :222);
  - tool-permissions, writes never get a session option: `tests/permission-policy.test.cjs:52` (asks without a scope) and `:105` (a session approval never covers a write);
  - tool-permissions, the saved one line: `tests/transcript-permission.test.cjs:197` (only the one-line fields, no arguments), `:211` and `:216` (an open card loads as `denied-closed`, also inside a sub-agent, without `argsText`).

## 2. Port and plans in core

- [x] 2.1 Add the write methods to `VaultPort` (Decision 2), to the fake vault, and to `ObsidianVault`: `readFresh`, `replaceIfUnchanged` (via `Vault.process` and a sentinel), `createIfAbsent` (parent folders, `'exists'` on a race), `findIgnoringCase`. Verify: adapter tests with the Obsidian stub:
  - `written`, `changed` (the stub's `process` hands a different text) and `missing`;
  - another error from `process` is rethrown;
  - `created` with two missing parent folders, and `exists`;
  - the case-insensitive lookup.
- [x] 2.2 Add `planEdit(ctx, args)` and `planCreate(ctx, args)` (`src/core/vault-tools/plan.ts`, Decision 5) on the `VaultToolContext` (`context.ts`), reusing `refuseWhenOff`, `checkScoped` and `argsObject`, and `PendingWrites` (`pending.ts`, Decision 3). Move the refusal wording to `REFUSAL_PREFIX` in `src/core/permissions/feedback.ts`, with `refusal()` in `results.ts` built from it (Decision 8). Verify: tests against the fake vault (`tests/helpers/vault-tool-context.cjs`):
  - an edit found once;
  - 0 and 2 occurrences, and overlapping occurrences (`aa` in `aaa`);
  - the CRLF retry, with the note's endings kept;
  - `old_text` equal to `new_text`;
  - each cap;
  - a missing note, and a folder;
  - an existing note, and one with another case;
  - the scope refusal;
  - vault tools off (the existing `Called while vault tools are off` line);
  - the warn and debug lines without any note text;
  - every refusal text starts with "Not a user decision: the plugin refused this call because" and reads correctly after "because";
  - `PendingWrites` put, take (once), release (idempotent, a no-op after take), and the 20-entry cap dropping the oldest.

## 3. The tools and the broker

- [x] 3.1 Add `vault_create_note` and `vault_edit_note` (`write-tools.ts`, Decision 6) and add them to `VaultTools.tools()` and `registerRules`. Each rule has `describe`, `prepare` and `release`. The write failures (`noApprovedChange`, `noteChanged`, `writeFailed`) go into `results.ts`. Verify: handler tests:
  - success after a plan, with the info line;
  - no plan;
  - the note changed between plan and write (the fake vault edits the note in between);
  - turned off, and the scope changed, after the plan; "note changed", "turned off" and "no approved change" each start with "Not a user decision", and their short reasons (the failed block's row) are `note changed`, `vault tools off`, `refused: <rule>` and `no approved change`;
  - the plan is taken before the checks, so a refused handler call leaves no plan;
  - a throwing write gives the failure and the error line;
  - `applied` holds the path, before and after.
- [x] 3.2 Extend tool-permissions (Decisions 4 and 8):
  - `ToolRule.prepare`/`release` and `WritePreview`;
  - the broker awaits `prepare` for write rules, denying on a missing `toolCallId` or a throw (fail closed) and on `refused` (rule, reason `refused`, the rule's feedback through `refusedFeedback`, which adds `REFUSAL_PREFIX` only when it is missing);
  - `ask.preview`; `release` on every outcome but `allowed-once`, and of every prepared plan on each `denyOpen` (Decision 3, Cleanup).

  Verify: broker tests with a fake rule:
  - planned → `opened` carries the preview and no session scope;
  - refused → denied without `opened`, the decision line `denied by rule (refused)`, and the feedback starts "Not a user decision: the plugin refused this call because";
  - a throw → denied by plugin with an error line;
  - cleanup, one test per row of the Cleanup table: a user deny and a render failure release that plan; `denyOpen('cancelled')` also releases a plan that was allowed but not yet taken, so its handler then fails with "no approved change" and writes nothing; `denyOpen('turn-ended')`, `denyOpen('left')` and `denyOpen('closed')` release every plan not yet taken; allow-once followed by the handler's `take` leaves nothing to release;
  - a session-manager test with the fake session: a new conversation (`left`) and closing the view (`closed`) leave `PendingWrites` empty.
- [x] 3.3 Keep plugin tools' arguments out of the broker's debug "Arguments" line (`PermissionBroker.logArgs`, `src/core/permissions/broker.ts`): for a request whose tool has a plugin rule (`rules.lookup(toolName)`), log `[plugin tool: not logged]` instead of the redacted arguments, as `chat-session` does for their arguments and output since vault-read-tools. A write tool's request carries the note text it would write (vault-tools, "Vault tool calls are logged without note content"). Verify: a broker test with a registered write rule and the recording log: the debug line names the kind and the tool, holds `[plugin tool: not logged]`, and no argument text; a request for a tool without a rule (an MCP tool) still logs its redacted arguments. Added by vault-read-tools (Christoph, 2026-12-01), replacing its known-gaps row.

## 4. The diff on the card

- [x] 4.1 Carry the preview and the sub-agent to the transcript (Decision 7):
  - `PermissionCardData.diff` (`toCardData`) and `PermissionItem.diff`;
  - the reducer drops `diff` when the item resolves;
  - the saved form never holds it;
  - `PermissionItem.subagentLabel`, set by the reducer when the item lands in a sub-agent's list, and saved; the card header and the one line name it.

  Verify: card, reducer, saved-form and renderer tests (`tests/permission-card.test.cjs`, `tests/transcript-permission.test.cjs`, `tests/transcript-saved.test.cjs`, `tests/transcript-view.test.cjs`):
  - an open item has the diff, a resolved one doesn't, and a saved open item loads as `denied-closed` without a diff;
  - a write card inside a sub-agent's block carries the sub-agent's label, cut at 80 characters, shown open and in the one line, and kept after a save and load;
  - a main-agent card has no label.
- [x] 4.2 Add `@codemirror/merge` 6.13.0 (pinned) and the three externals in `build.js` (Decision 10). Add the build test for the externals and the bundle. Add the Externals line to AGENTS.md. Verify:
  - `npm install`; `npm run build:release`;
  - the test confirms that `dist/main.js` holds the merge view but no bundled `@codemirror/language`;
  - `npm ls @codemirror/merge` shows 6.13.0.
- [x] 4.3 Add `src/ui/chat/renderers/diff-view.ts` and the card's detail section in `permission.ts` (Decision 7):
  - the header line;
  - the read-only unified view without a language, and `original` empty for a new note;
  - the too-large text;
  - destroy on resolve and removal;
  - the "could not be shown" fallback with its error line;
  - the CSS in `styles.css`.

  Verify: renderer tests with `diff-view.ts` stubbed in `permission.ts`'s tests:
  - an open write card calls it with before and after, and a resolved card does not;
  - the too-large case builds no view;
  - a throwing diff view leaves the card answerable and logs the error;
  - a separate test of `diff-view.ts` with a stubbed `@codemirror/merge` checks the options passed (`mergeControls: false`, `collapseUnchanged`, read-only).

  Add `diff-view.ts` to the `mocks` of the tests that load `chatView.ts`.

  Done (2026-12-01):
  - 4.1: `tests/transcript-permission.test.cjs` (card data, reducer, saved form, label at 80 characters), `tests/permission-card.test.cjs` (header and one line name the sub-agent). The label reads `<name>: <description>`.
  - 4.2: `@codemirror/merge` 6.13.0 (`npm ls`); `EXTERNALS` and `buildOptions()` exported from `build.js`; `tests/build-externals.test.cjs` builds the bundle in memory with those options (CI runs `npm test` before the build). esbuild keeps only style-mod's shared symbols, not `StyleModule` (design.md Decision 10).
  - 4.3: `tests/permission-diff.test.cjs` (detail section with `./diff-view` stubbed; `diff-view.ts` with CodeMirror stubbed). `./diff-view` stubbed in `tests/chat-turns.test.cjs`, `tests/model-catalog.test.cjs` and `tests/plugin-data.test.cjs`. `PermissionView.destroy()` destroys the editor on removal; every re-render destroys it first.

## 5. System message, integration test, docs and manual checks

- [x] 5.1 Replace the "on" text of `chatSystemMessage` with the write wording (Decision 9). Verify: session-manager tests. With vault tools on, a new session's message names `vault_create_note` and `vault_edit_note` and says that the user approves every change. With them off, it still equals `CHAT_SYSTEM_MESSAGE`.
- [x] 5.2 Extend `tests-integration/vault-tools.test.cjs`:
  - an edit request reaches the plugin's handler as `custom-tool` with the arguments before any write, and the temp vault is unchanged until `answerPermission(…, allow-once)`;
  - after allow-once, the note holds the new text;
  - after deny, the note is unchanged and `tool.execution_complete` is `denied`;
  - an edit whose `old_text` does not match is denied without `permission-request` reaching the session, and the denial message holds "Not a user decision: the plugin refused this call because";
  - a sub-agent's write: after the sub-agent start is allowed, its `vault_edit_note` raises a `permission-request` whose `toolCallId` belongs to the sub-agent's tool call (the `tool.execution_start` carries its `agentId`); the transcript reducer places the card in the sub-agent's list with its label; allow-once writes the note;
  - the note changed between card and answer gives `success: false` with "note changed".

  Verify: `npm run test:integration` passes; record the CLI version here.

  Done (2026-12-01): CLI 1.0.117, protocol 4, SDK 2.0.4, macOS, model `auto`. `npm run test:integration`: 31 tests, 30 pass, 1 skipped (the opt-in slow url test). The vault double in the test gained the write methods; the sessions use the plugin's own `chatSystemMessage(true)`. The sub-agent label seen: `edit-sub-status: Update EditSub note status`.
  Found: the vault-read-tools sub-agent read test failed whenever the main agent chose `agent_type: "explore"`: that sub-agent calls no tool. Same result on the code before this change (worktree at 7a3b5bc), so not caused by it. Both sub-agent tests now ask for `general-purpose`; the behaviour is a new row in `docs/known-gaps.md`.
- [x] 5.3 Update the docs:
  - `docs/architecture.md`: the `vault-tools` row (writes built, plans, the diff in `ui/chat/renderers/diff-view.ts`), the session policy paragraph (writes prepared before the card), and Source files;
  - `docs/known-gaps.md`: the rows of proposal.md, Known gaps, and the note on the plain-text diff row;
  - check the `vault-tools` row of `docs/product-spec.md`.

  Verify: the agent reads the diff of these files.

  Done (2026-12-01): `docs/architecture.md` (session policy: writes prepared before the card; `core/permissions/`, `core/ports/vault.ts`, `core/vault-tools/`, `adapters/obsidian/vault.ts`, `ui/chat/renderers/` with `diff-view.ts`; the `vault-tools` row), `docs/known-gaps.md` (the plain-text diff row now applies; the broker "Arguments" note fixed; the four rows of proposal.md were already there; a new row for `explore` sub-agents), `docs/product-spec.md` (`vault-tools` row). Diff read.
- [x] 5.4 Manual checks through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks). First confirm the vault with `obsidian eval code="app.vault.getName()"`, then `npm run build` → `obsidian plugin:reload id=copilot-agents`. Notes from `vault-read-tools` 5.3 (`VT/Plan.md` with a line "Status: draft"). For each check, prompt through the chat view by `eval`, read the transcript DOM, take `obsidian dev:screenshot path=…`, then run `obsidian dev:errors`:
  1. "In VT/Plan.md change 'Status: draft' to 'Status: final'": a card with a diff, with one line removed and one added, the rest collapsed. Only Allow once and Deny. Click Allow once (DOM): the note holds "Status: final" (`obsidian eval` reads it); the card shrinks to one line.
  2. Styles: the diff's added and removed lines are colored in the light and the dark theme (screenshot of each), with no unstyled CodeMirror. The look of the diff (human).
  3. Ask for the same kind of edit again and Deny with the comment "keep it": the note is unchanged, and the block shows denied with "keep it".
  4. Ask for an edit; while the card is open, change the note by `eval` (`app.vault.process`); then Allow once: the note keeps the `eval` change only, and the block shows as failed with `note changed` on its row; expanded, its ERROR text starts with "Not a user decision".
  5. "Create VT/New.md with a short list": the card shows every line as added; after Allow once, the note exists.
  6. "Change 'TODO' to 'DONE' in VT/Plan.md" with two TODOs: no card; the block shows denied; expanded, its DENIED text starts with "Not a user decision" and holds "occurs 2 times".
  7. An edit in `.obsidian/app.json`, and one outside "Allowed folders" = `Projects`: each is denied without a card, and nothing changes (check `app.json`'s modification time).
  8. "Ask a sub-agent to change 'Status: final' back to 'Status: draft' in VT/Plan.md": allow the sub-agent start; the write card with its diff shows inside the sub-agent's block and names the sub-agent; after Allow once the one line still names it.
  9. Cancel test: ask for an edit, then press Stop while the card is open. The card shows denied (stopped), and the note is unchanged.
  10. "Vault tools in chat" off: the agent in a new conversation has no write tools, and its reply proposes the content instead (system message).
  11. The log file (level debug): info "Write applied" for checks 1, 5 and 8; warn lines for 4, 6 and 7; the `tool-permissions` "Arguments" and `chat-session` tool lines of the write calls hold `[plugin tool: not logged]`; no note text, `old_text`, `new_text` or `content` anywhere.

  Verify: results and screenshot paths recorded here.

  Agent part, run 2026-12-01 against the dev vault `data-engineering-wiki-main` (confirmed with `app.vault.getName()`), CLI 1.0.117, model Claude Sonnet 5.5, log level debug. Prompts sent through the chat view by `eval` (a driver sets the input and calls `handleSendMessage()`, reads `.copilot-permission` cards and blocks, clicks the card's buttons); settings changed only through the tab's own controls. Test note `VT/Plan.md` ("Status: draft" and two TODO lines). `obsidian dev:errors` reported no errors after any check. Screenshots in the session scratchpad: `check1-card.png`, `check1-collapsed.png`, `check2-dark.png`, `check5-create.png`, `check8-subagent.png`.
  1. Pass: card "Allow vault_edit_note?", header "VT/Plan.md · 1 lines removed, 1 added", the merge view with one red and one green line, buttons Allow once and Deny only. Allow once: the note holds "Status: final"; the card shrank to "Allowed once: vault_edit_note VT/Plan.md". The 6-line note is too short to collapse anything (margin 3), so collapsing was checked on a 40-line `VT/Long.md`: "16 unchanged lines" and "18 unchanged lines" around the change (denied afterwards).
  2. Agent part pass: removed lines red, added lines green in the light theme and in the dark theme (the dark theme by toggling the body class only, not saved). The look of the diff: open for the human.
  3. Pass: Deny with "keep it": note unchanged; line "Denied by you: vault_edit_note: “keep it”"; the block is denied, expanded "DENIED · The user rejected this tool call. User feedback: keep it".
  4. Pass: note changed by `app.vault.process` while the card was open, then Allow once: the note keeps only that change; the row reads "vault_edit_note · VT/Plan.md · note changed"; expanded, ERROR starts "Not a user decision: the plugin refused this call because `VT/Plan.md` changed after the change was proposed".
  5. Pass: card "Allow vault_create_note?", header "VT/New.md · new note · 5 lines", only added lines; after Allow once the note exists.
  6. Pass (prompt asked for old_text exactly "TODO"): no card; the block is denied; DENIED text "… Not a user decision: the plugin refused this call because old_text occurs 2 times in `VT/Plan.md`. …".
  7. Pass: `.obsidian/app.json` refused (config) without a card, its mtime unchanged; with "Allowed folders" = `Projects` (set in the tab, cleared afterwards), `VT/Plan.md` refused as outside `Projects` without a card, mtime unchanged.
  8. Pass (prompt asked for a general-purpose sub-agent; see the `explore` known gap): card "Allow task?" allowed once; the write card sits inside the sub-agent's block, header "Allow vault_edit_note? · from sub-agent status-edit: Edit note status", Allow once and Deny only, with its diff; after Allow once the one line is "Allowed once: vault_edit_note VT/Plan.md · from sub-agent status-edit: Edit note status". A first try in the conversation of check 7 was declined by the agent itself: it still remembered the "outside `Projects`" refusal. Run again in a new conversation.
  9. Pass: Stop while the card was open: line "Denied: the turn was stopped (vault_edit_note)", note unchanged, `pendingWrites` 0.
  10. Pass: "Vault tools in chat" off (tab toggle), new conversation: the agent lists no `vault_*` tool and gives the change for the user to apply. Toggled on again.
  11. Pass after a fix: `vault-tools` info "Write applied" for 1, 5 and 8 (sizes only), warn for 4 ("note changed"), 6 ("old text found 2 times") and 7 (`Path refused (config)`, `Path refused (allowed)`); `tool-permissions` "denied by rule (refused)" for 6 and 7; every write request's "Arguments" line reads `[plugin tool: not logged]`; `chat-session` tool lines `[plugin tool: not logged]`. Finding, fixed: the `tool-permissions` "Arguments" line of the `task` hook request logged the sub-agent prompt, which quoted the passage ("'Status: final' to 'Status: draft'"). The shaping of vault-read-tools (`subagentArguments`) moved to `src/core/diagnostics/subagent-log.ts` and the broker uses it for `task`/`write_agent` (test in `tests/permission-broker-prepare.test.cjs`); rechecked in Obsidian: `… "description":"[16 characters]", … "prompt":"[sub-agent prompt: 434 characters]"`. Observation, not changed: `chat-session`'s debug "Tool ended" line keeps a denied call's `error`, which holds the user's deny comment and the refusal text (paths and counts, no note text); that is the existing behaviour for every tool.

  Human part (check 2, the look of the diff): accepted by Christoph on 2026-12-01; the diff on the card looks right. The test notes `VT/Plan.md`, `VT/New.md` and `VT/Long.md` were then deleted from the dev vault (`obsidian delete`, to the trash).

## Workflow follow-up

- Verify (2026-12-01): no critical issues. Warning 1 (design Decisions 5 and 11 did not list the create path's parent-folder checks) fixed; suggestion (one helper for refusals in `plan.ts`) done. Warning 2 (Decision 13: tool blocks look different by route) resolved by Christoph's decision: the fix is drafted as a separate change; recorded in Decision 13 and `docs/known-gaps.md`.

- Run `openspec-verify-change` before archiving.
- `vault-undo` starts after this change is merged into `feat/vault-tools`.
