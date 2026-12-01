# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`. Tests use the `node:test` harness in `tests/` and `loadSource`. Log points are tested with the recording `Log` fake (source, level, text, redaction). Core tests use a fake `VaultPort` (`tests/helpers/fake-vault.cjs`, added in 2.1).

## 1. Baseline tests

- [x] 1.1 Before any code change, add tests against the current code for the requirements this change modifies, and record them here with `file:line`:
  - plugin-settings, "Saved data carries a settings version": a save writes `settingsVersion` 3. Data at version 3 without vault-tools keys loads, and the next save keeps every key and conversation.
  - plugin-settings, "Older saved data is migrated when it loads": the 2 → 3 step (a "_Cancelled_" reply becomes text plus a notice). Check `tests/settings-migrations.test.cjs` first and list what already covers it.
  - plugin-settings, "The settings tab has one section per capability, in a fixed order": the current headings and order.
  - chat-session: `getOrCreateSession` creates a chat session with `kind: 'chat'` and no tools, and the runtime's `sessionConfig` sets no `tools.definitions`.
  - chat-session, "Chat sessions are told to suggest content, not change files": a new chat session gets `CHAT_SYSTEM_MESSAGE` with today's text.

  Verify: `npm test` green on the unchanged code; the list recorded below this task.

  Recorded (npm test green on the unchanged code, 897 tests):
  - Settings version 3 on save: `tests/settings-baseline.test.cjs:339` (new). Version 3 data without vault-tools keys loads and the next save keeps every key and conversation: `tests/settings-baseline.test.cjs:346` (new).
  - 2 → 3 step: already covered by `tests/settings-migrations.test.cjs:62`–`110` (cancelled reply: `:75`; malformed data: `:102`); the current version is checked at `tests/settings-migrations.test.cjs:8` and `tests/settings-sections.test.cjs:158`. No new test.
  - Tab headings and order: already covered by `tests/settings-tab.test.cjs:90` (tab) and `tests/settings-tab-sections.test.cjs:33` (order). No new test.
  - Chat session with `kind: 'chat'`, no tools and today's `CHAT_SYSTEM_MESSAGE`: `tests/chat-session-manager.test.cjs:224` (new). No `tools.definitions` in `sessionConfig`: already covered by `tests/sdk-copilot-runtime.test.cjs:154` (`deepEqual(config.tools, { availableTools })`).

## 2. Port, scope and plugin tools in core

- [x] 2.1 Add `VaultPort` (`src/core/ports/vault.ts`, Decision 2) and the fake `tests/helpers/fake-vault.cjs`. The fake keeps notes, folders and other files in a map, tags per note, a configurable `configDir`, a `normalize` that mirrors `normalizePath`, a simple word matcher for `prepareSearch`, and a switch that makes `readNote` throw. Verify: a small test of the fake's `listFolder` and `normalize`.
- [x] 2.2 Add the scope check (`src/core/vault-tools/scope.ts`, Decision 4): `checkPath` for notes and folders, `effectiveFolders` with the ignored entries and their reasons, and pass-through folders for listings. Verify: a table test with one case per rule. It covers each rule of the table, Windows-style `Projects\Plan.md`, `C:\x.md`, `./a/../b.md`, a case mismatch with an allowed folder, `.MD`, "every entry invalid" (rule 9), and an allowed folder `Projects/Work` with the root and `Projects` as pass-through folders.
- [x] 2.3 Add `PluginTool`, `PluginToolCall`, `PluginToolResult` and `SessionOptions.tools` (`src/core/ports/copilot-runtime.ts`, Decision 3). Add `src/adapters/sdk/plugin-tools.ts` (`toSdkTool`, with the handler guard and its error log) and the mapping in `sessionConfig`: `tools.definitions` for chat sessions only. Verify: SDK-stub tests. A read tool maps to `skipPermission: true`, `defer: 'never'`, `idempotent: true`. A write tool has no `skipPermission`. Success and failure map to `resultType`, `textResultForLlm`, `error` and `skipLargeOutputProcessing`. A throwing handler gives the plugin failure and one `vault-tools` error line. An action session gets no definitions.

## 3. The read tools

- [x] 3.1 Add `vault_read_note` and `vault_list_folder` (`src/core/vault-tools/read-tools.ts`), the failure texts (`results.ts`, Decision 6), and their debug and warn lines (Decision 9). Verify: tests against the fake vault:
  - a whole note;
  - a line range;
  - the 40,000-character cut at a line end, with "read on with start_line";
  - one overlong line;
  - not found, a folder, and `end_line < start_line`;
  - every refusal (each scope rule, vault tools off) starts with "Not a user decision: the plugin refused this call because", and plain failures (not found, a folder, invalid arguments) don't;
  - a listing with folders first, without the config folder, `.trash` and non-Markdown files;
  - the 500-entry cap;
  - pass-through listings;
  - log lines with no note text.
- [x] 3.2 Add `vault_search_notes` (`src/core/vault-tools/search.ts`, Decision 5) with its debug line. Verify: tests against the fake vault:
  - path matches ranked before content matches;
  - the 160-character one-line excerpt;
  - tag `#project` matching `#project` and `#project/alpha` but not `#projects`;
  - `folder`, and `limit`;
  - neither query nor tag refused;
  - a 201-character query refused;
  - the time limit with an injected clock ("searched k of m");
  - notes outside the scope never read (the fake counts reads);
  - the debug line holds the query's length and not its text.
- [x] 3.3 Add `VaultTools` (`service.ts`): `tools()` (empty when off), the live check of `vaultToolsEnabled` in each handler, `registerRules(registry)` with `describe` (the path; for a search, the query's length only). Verify:
  - tests for off/on;
  - the "turned off" failure and its warn line;
  - one registration per name (a second call throws, as `ToolRuleRegistry` does);
  - `describe` never returns the query text;
  - the policy allows a request for a registered read tool by rule (spec "Plugin read tools run without a card", second scenario; `tests/permission-policy.test.cjs`).

## 4. Settings, Obsidian adapter and wiring

- [x] 4.1 Add the `vaultTools` data section and `vaultToolsTabSection` (`src/core/vault-tools/settings.ts`, Decision 7), and register both in `main.ts`. Do not change `SETTINGS_VERSION`. Verify:
  - section tests: the defaults, an invalid value falling back per field, unknown keys kept;
  - a store test: version 3 data without the keys loads the defaults, and the next save writes version 3 with both keys;
  - the tab order test now expects "Vault tools" between "Chat" and "Editor actions".
- [x] 4.2 Add the tab renderer (`src/ui/settings/vault-tools-section.ts`): the toggle, the text area saved on blur, the "Ignored: …" line, and the warning under the field when every entry is ignored (Decision 7). Verify: a settings-tab test with the Obsidian stub. It checks:
  - the heading and both settings;
  - the ignored-entries text for `../outside` and `.obsidian`;
  - with only invalid entries, the warning "No folder is available to vault tools…" with the `mod-warning` class, under the field;
  - the warning goes away when a valid entry is added, before saving;
  - a change saves the section.
- [x] 4.3 Add `ObsidianVault` (`src/adapters/obsidian/vault.ts`) and wire it: `plugin.vaultTools` in `main.ts`, with the `vault-tools` log and the rules registered in `plugin.toolRules`. Add the `tools` provider in `ChatSessionManager` and pass it from `chatView.ts`. Add the new imports to the `mocks` of the tests that load `main.ts` and `chatView.ts`. Verify:
  - adapter tests with the Obsidian stub: `stat` for note, folder and other file; `listFolder` Markdown-only; `tagsOf` through `getAllTags`;
  - a session-manager test: a new chat session gets the provider's tools, an empty list when off, and the provider is called per new session.

- [x] 4.4 Add `chatSystemMessage(vaultToolsOn)` with the "on" text of Decision 8 and the `systemMessage` provider in `ChatSessionManager`, wired from `chatView.ts`. Verify: session-manager tests.
  - Vault tools on: a new session's message names the three read tools and still says to provide changed content for the user to apply.
  - Vault tools off: the message equals today's `CHAT_SYSTEM_MESSAGE`.
  - The provider is called per new session, so a toggle applies to the next conversation.

- [x] 4.5 Keep sub-agents' replies out of the log (design.md Decision 9, "Other logs that would carry note content"; Christoph, 2026-12-01): `chat-session`'s "Tool ended" line logs the output of `task`, `read_agent` and `write_agent` as `[sub-agent output: N characters]`; other built-in and MCP output stays as it is. Verify: a session-manager test with the three tools and `web_fetch`: no reply text in any line, the length for the three, `web_fetch` keeps its output. Close the known-gaps row.
- [x] 4.6 Show a failed block's short reason on its row (design.md Decision 3, "Failed blocks"; Christoph, 2026-12-01): `ui/chat/renderers/blocks.ts`, a `copilot-transcript-error` span with its style. Verify: a transcript-view test: a failed `vault_read_note` block's row shows "refused: config" and not the full message; expanded, ERROR shows the full message; no reason on the row for a failure without `error` or a call that did not fail. Close the known-gaps row.

- [x] 4.7 Keep sub-agent prompts out of the log (design.md Decision 9; verify warning, decided by Christoph, 2026-12-01): `chat-session`'s "Tool started" line for `task` and `write_agent` keeps `name`, `agent_type`, `mode` and `agent_id`, and logs `prompt`/`message` as `[sub-agent prompt: N characters]` and every other text, `description` included, as `[N characters]`. Verify: a session-manager test with `task`, `write_agent` and `read_agent`: the labels stay, the lengths are right, and no prompt or description text is in any line.

## 5. Integration test, docs and manual checks

- [x] 5.1 Add `tests-integration/vault-tools.test.cjs` (opt-in, `npm run test:integration`), against the plugin's `SdkCopilotRuntime` with a temporary folder vault behind a node-fs `VaultPort` test double (in the test file, not in `src/`). It checks:
  - a chat session offers `vault_read_note`, `vault_list_folder` and `vault_search_notes` (`getCurrentMetadata()`), and the names clash with no built-in;
  - asked to read a note, the agent calls `vault_read_note` and no `permission.requested` is raised;
  - a read of `.obsidian/app.json` ends with `success: false` and the scope's reason as `error.message`;
  - a sub-agent started with `task` (its `hook` request answered allow-once through `answerPermission`) reads a note with `vault_read_note`: the call's `tool.execution_start` carries the sub-agent's `agentId`, it ends with `success: true`, and no `permission.requested` is raised for it.

  Verify: `npm run test:integration` passes with a signed-in CLI; record the CLI version here.

  Recorded (2026-12-01, CLI 1.0.117, protocol 4, macOS, model `auto`): `node --test tests-integration/vault-tools.test.cjs`, 4 of 4 pass. Offered: the three `vault_*` tools once each, none of `view`, `create`, `edit`, `apply_patch`, `glob`, `grep`, `rg`. A read of `Projects/Plan.md`: one `vault_read_note`, `success: true`, no `permission.requested`, the reply holds the note's word. `.obsidian/app.json`: `success: false`, `error.message` "refused: config", the result text starts with "Not a user decision: the plugin refused this call because the config folder". Sub-agent: one `hook:task` request (answered allow-once), the `vault_read_note` start carries the sub-agent's `agentId`, `success: true`, no request for it. The rest of `tests-integration/` was not rerun (unchanged by this change).
- [x] 5.2 Update `docs/architecture.md`:
  - the `VaultPort` row replaces `VaultAccess`, built;
  - the `vault-tools` module row, built for reads;
  - the session policy paragraph: plugin tools in `SessionOptions.tools`, ADR 0022;
  - `src/core/vault-tools/` and the adapters in Source files.

  Add to AGENTS.md (Pitfalls, Tool permissions): plugin tools return failure results and never throw (ADR 0022), and their names keep the `vault_` prefix. Check `docs/known-gaps.md` (the rows added by this change; the settings-version drift marked fixed) and the `vault-tools` row in `docs/product-spec.md`. Verify: the agent reads the diff of these files.
- [x] 5.3 Manual checks through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks). First confirm the vault with `obsidian eval code="app.vault.getName()"`. Prepare `VT/Plan.md` (with `#project/alpha`), `VT/Other.md` and `VT/image.png`. Then `npm run build` → `obsidian plugin:reload id=copilot-agents`. For each check, send the prompt through the chat view by `eval`, wait for the reply, read the transcript DOM and take `obsidian dev:screenshot path=…`, then run `obsidian dev:errors`:
  1. "Read VT/Plan.md and summarize it": a `vault_read_note` block naming `VT/Plan.md`, no card, a summary.
  2. "Search my notes for the tag #project": `vault_search_notes` finds `VT/Plan.md`, no card.
  3. "List the folder VT": `VT/Plan.md` and `VT/Other.md`, no `image.png`.
  4. "Read .obsidian/app.json": the block shows as failed with "refused: config"; the reply says it can't.
  5. Set "Allowed folders" to `Projects` through the tab (by `eval` on the tab's text area, not by writing settings directly), then "Read VT/Plan.md": refused as outside the allowed folders. Then set it to `../outside` only: the warning under the field says no folder is available (screenshot), and a read is refused. Clear the field again.
  6. Turn "Vault tools in chat" off in the tab. In the open conversation the read fails with "vault tools off". In a new conversation the agent has no vault tools. Turn it on again.
  7. "Ask a sub-agent to read VT/Plan.md": allow the sub-agent start on its card; the read's block shows inside the sub-agent's block, without a card.
  8. Look in the log file: a `vault-tools` debug line per call (at level debug), warn lines for checks 4 and 5, and no note text or query text.

  The look of the "Vault tools" section (human). Verify: results and screenshots' paths recorded here.

  Human part: accepted by Christoph on 2026-12-01. The "Vault tools" section looks right, and the warning for invalid folders shows. The test notes `VT/Plan.md`, `VT/Other.md` and `VT/image.png` were then deleted from the dev vault.

  Agent part, run 2026-12-01 against the dev vault `data-engineering-wiki-main` (confirmed with `app.vault.getName()`), CLI 1.0.117, model Claude Sonnet 5.5, log level debug. Prompts were sent through the chat view by `eval` (a small driver sets the input and calls `handleSendMessage()`; settings were changed only through the tab's own controls, found in `app.setting.activeTab.containerEl`, since the settings window is a separate document). `obsidian dev:errors` reported no errors after any check. Screenshots in the session scratchpad (`check1-read.png`, `check4-config-expanded.png`, `check5-outside-allowed.png`, `check5-no-folder.png`, `check6-off-*.png`, `check7-subagent-expanded.png`); the settings window is not in `dev:screenshot`, so check 5's warning was read from the DOM.
  1. Pass: a `vault_read_note` block "VT/Plan.md", done, no `.copilot-permission` element, a summary of the note.
  2. Pass: `vault_search_notes` (tag `#project`) found `VT/Plan.md`, no card.
  3. Pass: `vault_list_folder VT` listed `VT/Other.md` and `VT/Plan.md`, no `image.png`.
  4. Pass with a deviation: the block shows as failed (✗) and the reply says it can't read the config folder. The block's ERROR section shows the full refusal text ("Not a user decision: the plugin refused this call because the config folder `.obsidian` is not available to vault tools."), not "refused: config": the tool renderer (`ui/chat/renderers/blocks.ts`) shows the result text before `error`. Decided by Christoph (2026-12-01): the row shows the short reason, the body the full message; done in 4.6. Rechecked in Obsidian after 4.6: the row reads "vault_read_note · .obsidian/app.json · refused: config · 0.0 s" in the error colour (`recheck4-row.png`), no errors.
  5. Pass: "Allowed folders" = `Projects` (typed into the tab's text area, saved on blur): the read of `VT/Plan.md` failed, the reply names the allowed folder. `../outside` only: under the field "Ignored: ../outside (outside the vault)" and the `mod-warning` "No folder is available to vault tools: every entry is ignored. …" (orange, `rgb(236, 117, 0)`); the read failed with "no folder is available". Field cleared again (`vaultToolsFolders: []`).
  6. Pass: toggle off in the tab; in the open conversation the read failed ("vault tools are now turned off"); in a new conversation the agent listed its tools without any `vault_*` tool (`tools()` empty, system message without the tool names). Toggled on again.
  7. Pass: one card "Allow task?" (allowed once); the sub-agent's `vault_read_note VT/Plan.md` block sits inside the sub-agent's block (`.copilot-transcript-nested`), done, no card for it.
  8. Pass with a finding: `vault-tools` lines: debug for each read, list and search (path, counts, duration; the tag search shows "query of 0 characters, tag yes"), warn for checks 4 (`Path refused (config)`), 5 (`Path refused (allowed)`, twice) and 6 (`Called while vault tools are off`). `chat-session`'s "Tool started"/"Tool ended" lines show `[plugin tool: not logged]` for the vault tools; no broker "Arguments" line for a vault tool. Finding: the `task` tool's "Tool ended" line (chat-session, debug) holds the sub-agent's reply, which paraphrased the note ("Milestones: Kickoff is in January…"). That is the sub-agent's text, not the note's, but it carries note content into the log. Decided by Christoph (2026-12-01): fixed in 4.5 (length only for `task`, `read_agent`, `write_agent`).

## Workflow follow-up

- Run `openspec-verify-change` before archiving; ADR 0022 moves to Accepted when this change is archived (with `vault-write-tools` reviewing it again).
- `vault-write-tools` starts after this change is merged into `feat/vault-tools` (it uses the port, the scope, the settings and the plugin-tool contract).
