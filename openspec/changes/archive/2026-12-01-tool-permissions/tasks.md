# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`. Tests use the `node:test` harness in `tests/` and `loadSource`; log points are tested with the recording `Log` fake (source, level, text, redaction).

## 1. Baseline tests, fixtures and the integration test

- [x] 1.1 List the existing tests for the requirements this change modifies or removes, run them green against the current code, and record them here with `file:line`:
  - tool-permissions: "Tool requests are denied while no approval dialog exists", "The model is told why a tool was denied";
  - chat-session: "A chat turn ends after 5 minutes without activity", "Cancel stops the chat turn on the CLI", "Closing the chat view ends its sessions", "A denied tool call shows as denied, with the reason";
  - editor-actions: "An action runs in its own session".

  Verify: `npm test`; the list recorded below this task.

  Recorded 2026-12-01, all green with `npm test` (747 pass, including the 1.2 additions):
  - tool-permissions, "Tool requests are denied while no approval dialog exists": `tests/session-policy.test.cjs:7`, `tests/session-policy.test.cjs:22`, `tests/sdk-copilot-runtime.test.cjs:118`, `tests/sdk-copilot-runtime.test.cjs:138` (1.2).
  - tool-permissions, "The model is told why a tool was denied": `tests/session-policy.test.cjs:7` (feedback text), `tests/sdk-session.test.cjs:26`, `tests/transcript-reducer.test.cjs:30`.
  - chat-session, "A chat turn ends after 5 minutes without activity": `tests/turn-runner.test.cjs:52`, `tests/turn-runner.test.cjs:68`, `tests/chat-turns.test.cjs:411`, `tests/chat-turns.test.cjs:579` (action path).
  - chat-session, "Cancel stops the chat turn on the CLI": `tests/turn-runner.test.cjs:81`, `tests/chat-turns.test.cjs:88`, `tests/chat-turns.test.cjs:193`, `tests/chat-turns.test.cjs:219`, `tests/chat-turns.test.cjs:1000`.
  - chat-session, "Closing the chat view ends its sessions": no test before this change; added in 1.2 as `tests/chat-turns.test.cjs:1141`, `tests/chat-turns.test.cjs:1165`.
  - chat-session, "A denied tool call shows as denied, with the reason": `tests/transcript-view.test.cjs:133`, `tests/transcript-view.test.cjs:340`, `tests/transcript-reducer.test.cjs:30`, `tests/chat-turns.test.cjs:981`, `tests/chat-session-manager.test.cjs:45`.
  - editor-actions, "An action runs in its own session": `tests/chat-turns.test.cjs:506` (session closed), `tests/chat-turns.test.cjs:545`, and added in 1.2 `tests/chat-turns.test.cjs:1181`.
- [x] 1.2 Add the missing baseline tests against the current code, before any code changes:
  - every session from `SdkCopilotRuntime.sessionConfig()` gets the deny-all handler with its feedback, for chat and for action options (SDK stub);
  - `runTurn` ends as `inactive` after 5 minutes without events and is not stopped by regular events (fake timers);
  - a cancel calls `abort()` and keeps the timeline;
  - `ChatSessionManager.closeAll()` disconnects every session and cancels a running turn;
  - an action run creates a new session, sends one prompt and closes the session.

  Verify: `npm test` green on the unchanged code.

  Done 2026-12-01 (`npm test`: 747 pass on the unchanged code):
  - deny-all for chat and action options: added `tests/sdk-copilot-runtime.test.cjs:138` (also checks that no `tools` filter and no `hooks` are set yet).
  - `runTurn` inactivity: already covered by `tests/turn-runner.test.cjs:52` (ends `inactive`) and `:68` (regular events re-arm); nothing added.
  - cancel calls `abort()` and keeps the timeline: already covered by `tests/turn-runner.test.cjs:81` (abort, text kept) and `tests/chat-turns.test.cjs:1000` (blocks kept, running tool stopped); nothing added.
  - `closeAll()`: the current code has no `closeAll()`. The view's `onClose()` calls `ChatSessionManager.destroyAllSessions()`, then aborts the running turn. Added `tests/chat-turns.test.cjs:1141` (every session disconnected, also one with a running turn) and `:1165` (the view closes its sessions and cancels the turn). Task 4.2 introduces or renames to `closeAll()`.
  - action session: added `tests/chat-turns.test.cjs:1181` (a new session per run, one prompt with the selection, closed after the reply; a second run gets its own session).
- [x] 1.3 Record redacted `permission.requested` fixtures with a recorder script kept outside the repo, as `tests/fixtures/permission-requests/<case>.json`: `url`, `mcp-readonly`, `mcp`, `custom-tool`, `hook-task`, `shell` and `write` (from an unfiltered session), each with the handler's `invocation` (`requestId`, `promptRequest`). Replace URLs, arguments, prompts, commands, file contents and paths with placeholders of the same shape, and keep kinds, ids, field names and order.

  Verify: `grep` for the user's home path, user name and the probe prompts in the fixtures finds nothing; the agent reads each file.

  Done 2026-12-01 against CLI 1.0.117 (protocol 4, SDK 2.0.4): 7 files, each `{ case, cli, request, invocation }`. The recorder and the redaction script stayed in the agent's scratchpad. MCP cases used the session-level test server `tests-integration/fixtures/mcp-test-server.cjs` (server `probe`), the custom tool was a `defineTool` without `skipPermission`, and the hook case used an `onPreToolUse` that asks for `task`. `grep -rniE "chrigu|/Users/|/var/folders|perm-rec|probe-shell|Weekly plan|hello probe|example\.com|2\+2|arithmetic|Fetch content|shell probe"` finds nothing. The agent read each file. Kept as is: the ids, `toolDescription` and `hookMessage` (the probe's own texts), and the enum-like `task` arguments `agent_type` and `mode`. Notes for 3.1:
  - `shell` and `write` have `promptRequest.kind: "path"` with `accessKind` and `paths`, not the request's kind. `toAsk` must read the kind from the request, not from `promptRequest`.
  - `hook` requests also carry `workingDirectory`, and `url` requests' `promptRequest` carries `parentDomainPattern` (`https://*.<host>`).
  - Every invocation has `assistedApprovalAssessment: { status: "not-run" }` (ignored, design.md Non-Goals).
- [x] 1.4 Rewrite `tests-integration/tool-permissions.test.cjs` for the new policy. With the plugin's session config for `chat`, check against the installed CLI:
  - the offered tools (`session.rpc.tools.getCurrentMetadata()`) are exactly the allowlist plus MCP tools (fails on a difference);
  - asked to run a shell command, no command runs and no `shell` request arrives;
  - `task` raises a `hook` request, a rejected one starts no sub-agent, and after "allow for this session" a second `task` in the same session still reaches the handler, which allows it without a card;
  - an MCP tool allowed for the session reaches the handler again on its next call and is answered with `approve-once`: the CLI keeps no approval. This uses a session-level stdio test server under `tests-integration/fixtures/`.
  - a `url` request waiting 6 minutes gets no CLI event and is accepted late.

  With the `action` config: no tools are offered. Mark the 6-minute case as opt-in (`COPILOT_IT_SLOW=1`).

  Verify: `npm run test:integration` on this Mac; the result and CLI version recorded here. The new checks fail against the current code (before group 3), and that failure is recorded.

  Done 2026-12-01. The test starts the plugin's `SdkCopilotRuntime` and creates sessions with `{ kind: 'chat' | 'action', … }`. It answers cards through the port, `session.answerPermission(requestId, answer)` on each `permission-request` event, with the answers `{ type: 'allow-once' }`, `{ type: 'allow-session' }` and `{ type: 'deny', comment? }`. Task 2.1 defines `PermissionAnswer` with these shapes, or this test follows it. The test adds the MCP test server (`tests-integration/fixtures/mcp-test-server.cjs`, server `itprobe`, which logs its calls to `MCP_TEST_CALL_LOG`) by wrapping the client's `createSession`. It reads `permission.requested`/`permission.completed` from `session.sdk`.

  Run `node --test tests-integration/tool-permissions.test.cjs` on this Mac (CLI 1.0.117, protocol 4, model `auto`), against the current code before group 3. Result: 5 failed, 1 skipped (the 6-minute case, opt-in), as expected:
  - offered tools: failed, "the built-in tools differ from the chat allowlist". Unfiltered built-ins today: `apply_patch, bash, dynamic_workflows_manage, glob, list_agents, list_bash, read_agent, read_bash, rg, run_dynamic_workflow, search_code_subagent, semantic_code_search, skill, sql, stop_bash, task, view, web_fetch, write_agent`. With model `auto` this set differs from P0: it has `apply_patch` and `rg`, and lacks `create`, `edit` and `grep`. The set depends on the model, which supports the allowlist (Decision 2).
  - shell: failed, "a shell request reached the handler" (requests `["shell"]`, tool `bash`; the deny-all handler rejected it, so nothing ran).
  - sub-agent: failed, "task raised no hook request" (no hook yet; `task` ran without a request, the known gap).
  - MCP: failed, "each first MCP request opens a card" (no broker yet).
  - action: failed, "an action session was offered tools" (24 tools).

  For group 3: `tests-integration/turn-lifecycle.test.cjs`, `tests-integration/turn-events.test.cjs` and `tests/model-catalog.test.cjs` still import `denyAllTools` from `src/sessionPolicy.ts`. Task 3.3 must move them to the new session config.

## 2. Core: policy, session approvals, rules and broker

- [x] 2.1 Add `src/core/permissions/types.ts` and `feedback.ts`:
  - `PermissionAsk`, `PermissionAnswer`, `PolicyOutcome`, `SessionScope`, `ToolRule`;
  - the feedback texts (not available, denied by the user with and without a comment, turn stopped, chat closed, card failed);
  - `PermissionAnswer` with the shapes of Decision 3, which the integration test of 1.4 already uses.

  Move `TOOL_DENIED_FEEDBACK` here and re-export it from `src/sessionPolicy.ts` until group 3 removes the old handler.

  Verify: `npm run typecheck`; `npm run lint` (no SDK, Obsidian or Node imports in `core/`).
- [x] 2.2 Implement `approvals.ts` (`SessionApprovals`) per design.md Decision 3:
  - the scopes `url` (host, covering subdomains), `mcp` (server and raw tool) and `subagent`;
  - `add`, `covers`, and no scope for writes.

  Verify: unit tests in `tests/permission-approvals.test.cjs`:
  - `example.com` covers `www.example.com` but not `example.org` or `notexample.com`;
  - an MCP scope covers only its tool of its server;
  - `subagent` covers `hook`/`task` only.
- [x] 2.3 Implement `policy.ts` (`decide`) per Decision 3, pure. Unit tests, one per row of the policy table for `chat`:
  - `url`, `mcp` and `hook`/`task` ask with their session scope, and an MCP tool with `readOnlyHint` still asks;
  - `hook` for another tool is denied;
  - a registered read rule is allowed; a registered write rule asks without a session option;
  - a custom tool without a rule is denied as unknown;
  - `shell`/`read`/`write`/`memory`/`workflow`/`extension-*` are denied as excluded;
  - an unknown `rawKind` is denied as unknown;
  - a request a session approval covers is allowed by `session-approval`, and one it doesn't cover asks;
  - for `action`, every kind is denied with the old feedback.

  Verify: `node --test tests/permission-policy.test.cjs`.
- [x] 2.4 Implement `rules.ts` (`ToolRuleRegistry`): register, lookup, `describe`, and a second registration of a name throws.

  Verify: unit tests in `tests/permission-rules.test.cjs`.
- [x] 2.5 Implement `broker.ts` (`PermissionBroker`) per Decision 6:
  - `handle`, `answer`, `denyOpen` and the open/resolved events;
  - "allow for this session" adds the scope to the session's `SessionApprovals`;
  - wait times from an injected clock;
  - fail closed when `decide` throws.

  Unit tests:
  - two open requests answered in either order;
  - an answer after `denyOpen` is ignored;
  - `denyOpen` resolves all open requests with the matching feedback;
  - after "allow for this session", the next matching request resolves at once as allowed by session approval, without an event;
  - a new broker (a new session) has no approvals.

  Verify: `node --test tests/permission-broker.test.cjs`.
- [x] 2.6 Add the broker's log points (Decision 10) and a test for each with the recording `Log` fake:
  - info decision line for each outcome and decider (user, session approval, rule, hook), with the wait time and without arguments or the comment;
  - debug arguments, redacted and cut to 500 characters;
  - warn for an unknown kind, an excluded tool, and a late answer;
  - error for a throwing policy.

  Verify: `node --test tests/permission-log.test.cjs`; a test passes an argument with a `token` key and checks it is redacted.

  Group 2 done 2026-12-01: `npm test` 801 pass (54 new in `tests/permission-{approvals,policy,rules,broker,log}.test.cjs`), `npm run lint`, `npm run typecheck` and `npm run build:release` pass. Details the design left open, decided here (groups 3–5 build on them):
  - Feedback: chat denials by rule (excluded, unknown) and a failed decision send a new `TOOL_NOT_AVAILABLE_FEEDBACK` ("This tool is not available in this Obsidian plugin…"); action sessions keep `TOOL_DENIED_FEEDBACK`. A user's denial sends the comment as is, or "The user denied this tool call. Continue without it." `DENY_OPEN_FEEDBACK` has one text per `denyOpen` reason.
  - `BrokerResult`: `{ type: 'allow', by: 'user' | 'session-approval' | 'rule' }` or `{ type: 'deny', by: 'user' | 'rule' | 'plugin', feedback }`. 3.1 attributes only `by: 'user'`.
  - Broker events are `opened` (`requestId`, `ask`, `sessionScope?`, `scopeLabel?`, `openedAt`) and `resolved` (`requestId`, `toolCallId?`, `outcome`, `comment?`, `scopeLabel?`). `denyOpen` outcomes: `cancelled`/`turn-ended` → `denied-stopped`, `closed` → `denied-closed`, `left` → `denied-left` (added in a follow-up, so the one line can say "you left the conversation" as the spec asks), `render-failed` → `denied-error`.
  - A `hook` request for a tool other than `task` is denied with reason `unknown` (warn).
  - Follow-up (same day): the debug argument line is redacted with the text patterns before it is cut to 500 characters, so a token cut short cannot escape (test in `tests/permission-log.test.cjs`). Hook decisions stay at info, accepted by Christoph; move hook allows to debug later if `sql` lines prove noisy. These decisions are in design.md (Decisions 3, 6, 8 and 10).
  - Log lines: `Decision: <kind> <tool>[ [server]] → <outcome> after <n> ms`, with the outcomes `allowed once by user`, `allowed for session by user`, `denied by user`, `allowed by session approval`, `allowed by rule`, `denied by rule (<reason>)` and `denied by plugin (<reason>)` for denials on the user's behalf and a failed decision. Hook decisions have no request, so the broker has `noteHookDecision(tool, 'allow' | 'deny')` → `Decision: hook <tool> → allowed by hook`; the adapter's hook (3.1/3.2) calls it, besides its own debug line.

## 3. SDK adapter: mapping, filter and hook

- [x] 3.1 Add `src/adapters/sdk/permissions.ts`:
  - `toAsk(request, invocation)` per Decision 5, with the raw MCP tool name from `promptRequest.toolName`, then `toolTitle`, then the name without the `<server>-` prefix;
  - the kind from `request.kind`, never from `promptRequest` (`shell`/`write` have `kind: "path"` there; notes under 1.3);
  - `toDecision(...)`: `approve-once` for every allow, `reject` with feedback for every deny, and the `human_response` attribution only for the user's own answers;
  - the filter constants and the `onPreToolUse` hook (Decisions 2 and 4).

  Unit tests from the fixtures of 1.3:
  - each kind maps to the expected `PermissionAsk`;
  - a user's "allow for this session" maps to an attributed `approve-once`;
  - allows by session approval and by rule are not attributed;
  - no result is ever `approve-for-session`, `approve-for-location` or `approve-permanently`;
  - the hook returns `ask` for `task`, `allow` for `sql` and `update_todo`, and nothing for others;
  - a throwing hook denies `task`.

  Notes from group 2: the hook calls `broker.noteHookDecision(tool, 'allow' | 'deny')` for allow and deny (also for the deny of a throwing hook on `task`), not for `ask`. `toDecision` attributes only `BrokerResult.by === 'user'`.

  Verify: `node --test tests/sdk-permissions.test.cjs`.

  Done 2026-12-01: `tests/sdk-permissions.test.cjs`, 23 tests. Details:
  - `toAsk` throws without `invocation.requestId`; the handler (`createPermissionHandler`, also in this file) then rejects with `TOOL_NOT_AVAILABLE_FEEDBACK` and logs an error with the kind only.
  - `url` requests carry no tool name: `toolName` is `web_fetch`. Other kinds without one use the raw kind (`shell`, `write`, …). `shell`/`write`/`read` also take `intention` as `reason`.
  - `toDecision` builds the attributed result as a literal of the shape `createAttributedPermissionResult` returns (`{ kind: 'attributed', result, decisionContext }`), so the module imports SDK types only and needs no SDK stub in tests.
  - Hook debug line: `Hook: <tool> → ask | allow | none`.
- [x] 3.2 Add `kind: 'chat' | 'action'` to `SessionOptions`. In `SdkCopilotRuntime.sessionConfig()`, set `tools.availableTools`, the hook (chat only) and `permissions.onRequest`, which calls the session's broker with fail-closed wrapping. `SdkSession` owns its broker and emits `permission-request`/`permission-resolved` to its listeners. Add `answerPermission` and `denyOpenPermissions` to the `CopilotSession` port and the adapter. Log the filter at debug and the hook decisions at debug.

  Verify: unit tests with an SDK stub:
  - a chat config has the allowlist (without `update_todo`) and the hook; an action config has `[]` and no hook;
  - a request reaches the broker, and its answer returns the mapped decision;
  - a throwing broker returns a reject;
  - the debug log points are tested.

  The baseline test from 1.2 for action sessions is updated: no tools, deny-all.

  Notes from group 2: `broker.handle` never rejects, but `toAsk` can throw; the `onRequest` wrapper catches that and rejects with `TOOL_NOT_AVAILABLE_FEEDBACK`. The broker's `opened` event carries the whole `PermissionAsk` with arguments: never log it. Turning it into `PermissionCardData` is a core function next to the broker (design.md Decision 6), which `SdkSession` calls before emitting `permission-request`.

  Done 2026-12-01: tests in `tests/sdk-copilot-runtime.test.cjs` (filter and hook per kind, create and resume; a `url` request opens a card event and "allow for this session" returns an attributed `approve-once`, the next call from the host a plain one without an event; `denyOpenPermissions`; one broker per session; action sessions deny every fixture with `TOOL_DENIED_FEEDBACK` and emit nothing; fail closed; the debug lines). Details:
  - **SDK shape:** the hook goes in `hooks.handlers.onPreToolUse` (`SessionHookOptions` in SDK 2.0.4), not `hooks.onPreToolUse` as design.md writes it.
  - `PermissionCardData` and `toCardData()` are in `src/core/permissions/card.ts`; `argsText` is `JSON.stringify(args, null, 2)`, unredacted (shown to the user, never logged).
  - The two turn event types are added to `src/core/turn/events.ts` here, because `SdkSession` emits them; `runTurn` and the reducer handle them in 4.1 and 5.1.
  - `SdkCopilotRuntimeOptions` gets `permissionLog` and `toolRules`; `main.ts` passes `logger.forSource('tool-permissions')` and the plugin's `toolRules` (a `ToolRuleRegistry`, empty in this change).
  - Filter debug line: `Tool filter (<kind> session): [<list>]`.
  - `tests/helpers/fake-session.cjs` records `answerPermission` (`permissionAnswers`) and `denyOpenPermissions` (`deniedOpen`) for group 4.
- [x] 3.3 Set `kind: 'chat'` in `ChatSessionManager` and `kind: 'action'` for editor actions and inline edit in `src/main.ts`. Remove `denyAllTools` from `src/sessionPolicy.ts` (it is now the `action` policy). Also move `tests-integration/turn-lifecycle.test.cjs`, `tests-integration/turn-events.test.cjs` and `tests/model-catalog.test.cjs` off `denyAllTools` (notes under 1.4).

  Verify: `npm test`; `grep -rn denyAllTools src tests tests-integration` finds nothing; editor-actions tests for "An action runs in its own session" pass, including the new scenario "An action that asks for a tool" (stub: a request from an action session is denied and no event reaches the editor).

  Done 2026-12-01: `grep -rn denyAllTools src tests tests-integration` finds nothing. `tests/model-catalog.test.cjs` checks the chat config (allowlist, hook, handler) through `ChatSessionManager`, and the action config through `executeAction` (no tools, no hook, a `url` and a `shell` fixture rejected with `TOOL_DENIED_FEEDBACK`, nothing inserted): "An action that asks for a tool". Inline edit runs through `executeAction`, so it gets `kind: 'action'` from the same call. The deny-all tests in `tests/session-policy.test.cjs` are removed (the action policy is tested in `tests/permission-policy.test.cjs` and `tests/sdk-copilot-runtime.test.cjs`). The two integration tests use the action broker's handler (`createPermissionHandler` over a `kind: 'action'` broker) without the filter, so the model still sees tools and `turn-events` still records a denied call with the old feedback.
- [x] 3.4 Add the warn for CLI-saved approvals (Decision 11): `src/adapters/node/cli-approvals.ts` reads `permissions-config.json` from `COPILOT_HOME` or `~/.copilot` at CLI start. Warn with the path and the number of approvals when `locations` has an entry for the working directory; log a missing or unreadable file at debug. Never log the approvals' contents.

  Verify: unit tests with a fake file reader for an entry present (warn with the count, no tool names in the line), absent, and an unreadable file.

  Done 2026-12-01: `tests/cli-approvals.test.cjs` (6 tests: present, `COPILOT_HOME`, a parent folder's entry does not match, no entry / missing / unreadable / invalid JSON at debug only, Windows case-insensitive) and a launcher test in `tests/cli-launch.test.cjs`. `NodeCliLauncher.prepare()` calls `warnOnCliApprovals` after the working directory is created, so it runs at each CLI start, with the CLI's own environment for `COPILOT_HOME` (absolute only). It logs on `tool-permissions` (`permissionLog` option, passed by `main.ts`). The fake launcher deps read CLI files from `cliFiles`, never the real `~/.copilot`.
- [x] 3.5 Run `npm run test:integration` (1.4) again.

  Verify: all checks pass on this Mac; the result and CLI version recorded here.

  Done 2026-12-01 on this Mac, CLI 1.0.117 (`/opt/homebrew/bin/copilot`, protocol 4, SDK 2.0.4), model `auto`: `npm run test:integration` 22 tests, 21 pass, 1 skipped (the 6-minute `url` case, opt-in with `COPILOT_IT_SLOW=1`), 0 fail. The five checks that failed before group 3 (1.4) now pass: offered tools are exactly the allowlist plus MCP tools; no shell request; `task` asks, a rejected start runs none, and after "allow for this session" the next start reaches the handler and is allowed without a card; an MCP tool allowed for the session is answered `approve-once` again; an action session is offered no tools. `turn-events` and `turn-lifecycle` pass with the action broker's handler.

  Group 3 done 2026-12-01: `npm test` 836 pass, `npm run lint`, `npm run typecheck` and `npm run build:release` pass.

## 4. Turn rules and sessions

- [x] 4.1 Add the `permission-request` and `permission-resolved` turn events. In `runTurn`:
  - pause the inactivity timer while requests are open, and re-arm it with the full limit when the last one resolves;
  - call `denyOpenPermissions('cancelled')` before `abort()` on cancel;
  - call `denyOpenPermissions('turn-ended')` when the turn ends otherwise.

  Verify: unit tests with fake timers:
  - a card open for 6 minutes does not end the turn;
  - 5 minutes of silence after the last answer ends it as `inactive`;
  - two cards: the timer resumes only after both;
  - on cancel, the deny comes before the abort;
  - an error ends open cards.

  The baseline tests from 1.2 still pass.

  Notes from group 3:
  - The two event types are already in `src/core/turn/events.ts` (3.2); this task adds only the handling in `runTurn`. Today every event re-arms the inactivity timer, `permission-request` included, so an open card is ended as `inactive` after 5 minutes (design.md, Migration Plan, interim state).
  - `SdkSession` emits `permission-request` (with `card`, `sessionScope?: { label }`) and `permission-resolved` (with `outcome`) from its broker, stamped with `at: now()`; the CLI's own `permission.requested`/`permission.completed` stay `activity`.
  - Tests: `fakeSession().emitEvent({ type: 'permission-request', requestId, … })` delivers a core event as is; the fake records `denyOpenPermissions` reasons in `deniedOpen` and answers in `permissionAnswers`. For "the deny comes before the abort", give `tests/helpers/fake-session.cjs` one ordered call log (it counts `aborts` and records `deniedOpen` separately today).
- [x] 4.2 In `ChatSessionManager`, deny open requests (`'closed'`, `'left'`) before a session is closed or replaced: close, new conversation, model change, Reconnect. `closeAll()` replaces `destroyAllSessions()`; the baseline tests `tests/chat-turns.test.cjs:1141` and `:1165` move with it.

  Verify:
  - unit tests for each path (the fake session records the deny before `disconnect`);
  - chat-session "Closing the chat view ends its sessions" and the new "Starting another conversation denies open approval cards" are covered;
  - a replaced session's approvals are gone: the new session's first matching request asks.

  Notes from group 3: "deny before `disconnect`" needs the same ordered call log in the fake session as 4.1. The approvals check can use the real `SdkCopilotRuntime` with the SDK stub, as `tests/sdk-copilot-runtime.test.cjs` "each session has its own broker: an approval in one session does not cover another" does (call `config.permissions.onRequest` with a fixture, answer `allow-session`, then check the new session's request stays open).

  Done 2026-12-01 (4.1 and 4.2): `npm test` 852 pass, `npm run lint`, `npm run typecheck` and `npm run build:release` pass. `tests/helpers/fake-session.cjs` has one ordered call log, `calls` (`abort`, `disconnect`, `deny:<reason>`, `answer:<requestId>`).
  - 4.1 tests in `tests/turn-runner.test.cjs:218` (a card open 6 minutes; events while it waits do not arm the timer), `:237` (5 minutes after the last answer → `inactive`), `:254` (two cards), `:272` (a resolved event without a request), `:284` (deny before abort, and the resolved event reaches `onEvent`), `:303` (a card that opens during a cancel is denied at once), `:317` (an error), `:329` (runtime lost), `:341` (rejected send). The baseline tests of 1.2 pass unchanged.
  - 4.1 details: `TurnSession` now includes `denyOpenPermissions`. `runTurn` keeps the open request ids in a set; the timer is cleared while it is non-empty and armed with the full limit when it empties. The denial runs *before* the phase changes, so the broker's `permission-resolved` events still reach `onEvent` and the card can show how the turn ended (5.1). Cancel → `cancelled`; an `error` event denies `turn-ended` at once (not only at `finish`), because the CLI may wait for the answer before it sends `idle`; `finish` (idle, rejected send, runtime lost) always calls `denyOpenPermissions('turn-ended')`, a no-op when nothing is open. A `permission-request` that arrives while the turn is ending is denied at once and not forwarded.
  - 4.2 tests in `tests/chat-turns.test.cjs:1141` (`closeAll`, moved from the baseline `:1141`), `:1167` (all sessions denied before any disconnect), `:1182` (`closeSession` with `left` and the default `closed`, model change), `:1195` (a session dropped after an unconfirmed cancel), `:1208` (the view closes: moved from the baseline `:1165`), `:1224` and `:1247` ("Starting another conversation denies open approval cards"), `:1260` (Reconnect), and `tests/sdk-copilot-runtime.test.cjs:223` (a replaced session's approvals are gone, with the real runtime and `ChatSessionManager`).
  - 4.2 details: `destroySession` is renamed `closeSession(threadId, reason = 'closed')` and `destroyAllSessions` `closeAll()`; both deny before `disconnect`, and `closeAll` denies every session synchronously before it awaits anything, so `resetSessions` (Reconnect) calls it, then cancels the turn, then awaits it (deny `closed` → abort → disconnect). The manager also has `denyOpenPermissions(threadId, reason)`. A new conversation calls `denyOpenPermissions(previous, 'left')`, cancels the running turn, then `closeSession(previous, 'left')`: before this change the previous conversation's session stayed open until the view closed (there is no way back to an old conversation in the UI). The model change uses `closeSession` (`closed`). `forgetAllSessions` (runtime lost) denies nothing itself: the running turn's `finish` does (`turn-ended`).

## 5. Transcript item, approval card and docs

- [x] 5.1 Replace the reserved `PermissionItem` (Decision 8). Add:
  - the reducer cases: placement after the tool item, in the sub-agent's list, or at the end without a tool item; the resolved state; an anomaly for a resolved event without a request;
  - the fold rule: a resolved card joins its call's run, an open card ends it;
  - the saved form: one-line fields only, and `open` loads as `denied-closed`;
  - the state `denied-left` ("Denied: you left the conversation") next to `denied-closed`.

  Verify:
  - reducer and fold tests from a fixture turn with two parallel MCP calls and one sub-agent call;
  - saved-form tests showing that arguments and reason are dropped and the comment is cut at 200 characters;
  - `npm test`.

  Notes from group 3:
  - The reducer has no case for `permission-request`/`permission-resolved` yet and ignores them silently.
  - From group 4: the `permission-resolved` events of cards that `runTurn` or the session manager deny (stopped, closed, left) reach the reducer like an answer does. A card that opens while the turn is ending never reaches it.
  - The CLI's permission requests carry no `agentId` (design.md Decision 6): find the tool item by `toolCallId` across the main list and every sub-agent's list; the "end of the `agentId` list" fallback means the main list in practice.
  - The item's display fields come from the event's `card` (`PermissionCardData`, `src/core/permissions/card.ts`): `requestKind` is already reduced to `url | mcp | custom-tool | hook | other`; `argsText` is the formatted arguments (not saved). `sessionScopeLabel` comes from `sessionScope.label`.

  Done 2026-12-01: `tests/transcript-permission.test.cjs` (core-event fixture turn: two parallel MCP calls, a `task` call and a sub-agent's MCP call). The anomaly is `permission-without-request`; `ReplyTranscript` logs it at warn ("Approval card answer without a matching request"). A resolved event's `scopeLabel` also sets `sessionScopeLabel`. The fold segment's `items` now holds the calls and their resolved cards (`FoldedItem`); `foldedCalls()` gives the calls, and `FoldView` counts only those. `isSavedItem` accepts `permission` items (before, the reserved kind was dropped on load). `SAVED_COMMENT_MAX = 200`.
- [x] 5.2 Add `src/ui/chat/renderers/permission.ts`:
  - the open card, built from sections: header (title, name, server tag, read-only label), main argument, reason, collapsed arguments, an empty detail section reserved for the diff, comment field, and the buttons (Allow once as `mod-cta`; the session button only with a scope label);
  - the one-line outcome.

  Wire answers to `session.answerPermission`. Implement the keyboard rules of Decisions 7 and 8: Enter, Escape, Enter in the comment field, and no focus taken while the chat input is focused and holds text. A render failure denies the request with `render-failed` and logs an error.

  Verify: renderer tests with `tests/helpers/fake-dom.cjs`:
  - buttons per scope (session button for url, mcp and sub-agent start; none for writes);
  - Enter allows once, Escape denies, and Enter in the comment field denies with the comment;
  - Escape in a card does not cancel the turn;
  - the detail section exists and is empty;
  - a throwing render denies and shows the error line, and the error log point is tested.

  Notes from group 3: the session button shows only when the item has a `sessionScopeLabel` (from the event's `sessionScope.label`): `url` (the host), `mcp` (`<tool> on <server>`), `hook`/`task` (`sub-agents`). A plugin write tool arrives as `requestKind: 'custom-tool'` without a label. Answers go to `session.answerPermission(requestId, answer)` with the `PermissionAnswer` shapes of design.md Decision 3; the render failure answer is `{ type: 'deny', reason: 'render-failed' }`.

  Done 2026-12-01: `tests/permission-card.test.cjs`, plus `answerPermission` tests in `tests/chat-session-manager.test.cjs` and the chat view's host tests in `tests/chat-turns.test.cjs`. Wiring (design.md Decision 8, updated): `RenderContext.permissions` (`PermissionHost`) → `CopilotChatView` → `ChatSessionManager.answerPermission(threadId, requestId, answer)` for the running turn's thread; no turn, no answer. The render failure answer goes out on the next timer tick (re-entrancy into the keyed list). Enter on a button, link or summary is left to that element. `tests/helpers/fake-dom.cjs` gained `focus()` (`FakeElement.focused`). The outcome lines name the tool for the plugin's denials too ("Denied: the turn was stopped (web_fetch)"), as the spec asks; design.md updated. To check by hand in 6.x: focus and Escape in a real Obsidian leaf (the fake DOM has no bubbling), and that Escape in a card never reaches Obsidian's own handlers.
- [x] 5.3 Add the card's styles to `styles.css`, with Obsidian CSS variables only: the open card, the attention marker, the one-line outcome.

  Verify: `npm run build:release`; the look is checked in 6.2.

  Done 2026-12-01: section in "Chat transcript" of `styles.css`; `is-attention` marker in `--text-accent`; `tests/chat-styles.test.cjs` (no colour literals) passes; `npm run build:release` passes.
- [x] 5.4 Update docs for groups 2–5:
  - `docs/architecture.md`: the modules table (`tool-permissions`: `core/permissions/`, `adapters/sdk/permissions.ts`, `adapters/node/cli-approvals.ts`, `ui/chat/renderers/permission.ts`; no `PermissionPrompt` port, design.md Decision 1), the session policy section, the migration line for `src/sessionPolicy.ts`, and the integration test description;
  - `AGENTS.md` pitfalls: the chat allowlist and the hook are re-checked on every CLI update; session approvals live in core and the plugin never sends `approve-for-session`;
  - `docs/product-spec.md` FR-10: drop "Until the approval dialog exists…".
  - From group 3: `docs/architecture.md` also names `core/permissions/card.ts`, the runtime options `permissionLog`/`toolRules`, `plugin.toolRules`, and the launcher's call to `warnOnCliApprovals`; ADR 0021 says `hooks.onPreToolUse`, which in SDK 2.0.4 is `hooks.handlers.onPreToolUse`; the AGENTS.md tests pitfall notes that the fake launcher reads CLI config files only from `cliFiles` (never the real `~/.copilot`) and that `tests/helpers/fake-session.cjs` implements `answerPermission`/`denyOpenPermissions`.

  Verify: a reviewer reads the diff; `npm run lint`.

  Done 2026-12-01: `docs/architecture.md` (session policy, source files, ports, modules, migration, tests and integration test), `AGENTS.md` (CLI-update re-check, tool permissions pitfall, test helpers), `docs/product-spec.md` FR-10, ADR 0021 (`hooks.handlers.onPreToolUse`). `npm run lint` passes.
- [x] 5.5 A call a session approval covers shows one line (spec "A call a session approval covers shows one line"; design.md Decisions 6–8). Added 2026-12-01 after 6.2: Christoph saw that a covered call showed nothing in the chat. Add:
  - `SessionApprovals.match(ask) → SessionScope | undefined`;
  - the broker's `covered` event on an allow by `session-approval`, with the scope's label. The log line stays as it is;
  - the turn event `permission-covered` and its pass-through in `SdkSession` (`toCardData`). `runTurn` treats it as activity only;
  - the item state `allowed-by-session`: the reducer case, the fold, the saved form;
  - the renderer's one line "Allowed by session approval (<scope>): <tool>", with the check marker;
  - the event in `docs/architecture.md`.

  Verify:
  - tests first: a broker test (a covered call emits `covered` with the label, a rule allow emits nothing); a reducer test (the item sits below its tool item, also in a sub-agent's list); a fold test (a covered line joins the run); a saved-form test (the state survives a save and load); a renderer test (the text and the marker);
  - `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.

  Done 2026-12-01. Tests: `tests/permission-approvals.test.cjs` (`match`), `tests/permission-broker.test.cjs` (`covered` with the approved scope's label, e.g. `example.com` for a fetch from `www.example.com`; the rule-allow test now also listens for `covered`), `tests/sdk-copilot-runtime.test.cjs` (`permission-covered` through the port, with the card data), `tests/transcript-permission.test.cjs` (placement in the main and a sub-agent's list, a repeated event, fold, saved form), `tests/permission-card.test.cjs` (text and check marker). `npm test` 894/894, lint, typecheck and `npm run build:release` pass. `docs/architecture.md` updated (session approvals, `CopilotSession` port, broker). `SessionApprovals.covers` now calls `match`. A covered event that arrives while the turn is ending is not passed on, like any event then; the call itself is still allowed.

  Checked in the dev vault (same procedure as 6.1): prompt "Fetch https://example.com, then fetch https://example.com/index.html, and tell me both titles", click "Allow for this session · example.com". Result: the model's later `raw: true` fetch shows "Allowed by session approval (example.com): web_fetch" below its block with the check marker, and the log has `allowed by session approval after 0 ms`. Turn events: `permission-covered: 1`. `obsidian dev:console level=error` empty. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/5.5-covered.png`.

  **Finding (decision for Christoph pending): one answer runs parallel fetches to the same host.** In that run the model started both fetches at once (`example.com` and `example.com/index.html`). The hook ran for each call, but the CLI sent one `permission.requested` for the two, and the one answer ran both. `index.html` got no card, no decision and no log line. A second run, "In parallel, in one step, fetch https://example.com/a and https://example.com/b", answered with **Allow once**, ran both calls (log 14:16:00–14:16:05: two `Tool started`, one `permission.requested`, one `Decision … allowed once by user`). This conflicts with spec "Allow once SHALL run this call only" and the design's "every call reaches the handler and is logged" (Decision 3). Groups 1–5 didn't catch it: probe P4 ("two open cards") covered parallel calls that each asked. It is CLI behaviour, so it belongs in `tests-integration/tool-permissions.test.cjs` (two parallel `web_fetch` calls to one host; count the requests). Decided (Christoph, 2026-12-01): accepted as a gap, no fix in this change. The CLI's grouping works like approving a site for one burst of calls, which is convenient. Recorded in `docs/known-gaps.md` (row "When the agent starts several fetches from one host at once…"); 7.1 re-checks it.

## 6. Manual checks in Obsidian

Run against the dev vault only (AGENTS.md). Each check: `npm run build` → `obsidian plugin:reload id=copilot-agents` → confirm the vault with `obsidian eval code="app.vault.getName()"` → act through `obsidian eval` (fill the chat input and send, click buttons through DOM queries) → verify with DOM queries, `obsidian dev:errors`, `obsidian dev:console level=error` and `obsidian dev:screenshot path=…`. Record the command, the result and the screenshot path under each task.

Log lines to look for (`tool-permissions`, design.md Decision 10): `Decision: <kind> <tool>[ [server]] → <outcome> after <n> ms` (info), `Hook: task → ask` and `Tool filter (chat session): […]` (debug, with "Log level" debug), and at CLI start either nothing at info or the CLI-saved approvals warn. Lines that must not appear in a normal run (from group 5): `The approval card could not be shown, denied` (error, `tool-permissions`), `Approval card answer without a matching request` (warn, `chat-session`), `Approval card answered, but its conversation has no session` (warn, `chat-session`).

Driving the card through `obsidian eval` (from group 5, `src/ui/chat/renderers/permission.ts`):
- the open card: `.copilot-permission-card` (focusable, `tabindex=0`) inside the entry `.copilot-permission.is-open`; its marker `.copilot-transcript-dot.is-attention`;
- the buttons: `.copilot-permission-button`, with the texts "Allow once" (`mod-cta`), "Allow for this session · <scope>" and "Deny";
- the comment field: `input.copilot-permission-comment`; set `.value`, then click Deny;
- the arguments: `.copilot-permission-args-toggle` shows `.copilot-permission-args-text`; the empty diff slot is `.copilot-permission-detail`;
- the answered line: `.copilot-permission-outcome`.

Expected one-line texts (design.md Decision 8, updated in group 5): the plugin's denials name the tool in parentheses. The name is the tool's title when the CLI sends one, else its name. Examples: "Allowed once: web_fetch https://example.com", "Allowed for this session (example.com): web_fetch", "Denied by you: web_fetch: “use the note instead”", "Denied: the turn was stopped (web_fetch)", "Denied: the chat was closed (web_fetch)", "Denied: you left the conversation (web_fetch)". The main argument is not saved, so after a reload "Allowed once" names the tool only.

A card's answer goes to the session of the running turn's thread. Once the turn has ended, the chat view drops a click without a log line. Each card answers once: its buttons are disabled after the first click.

- [x] 6.1 Web fetch, allowed once. Prompt "Fetch https://example.com and tell me its title".

  Expect:
  - a card below the `web_fetch` block with `https://example.com` first;
  - after clicking Allow once, the card shows "Allowed once: web_fetch https://example.com", and the reply gives the title;
  - a `tool-permissions` info line in the log with `allowed once`, `user` and a wait time, but no URL.

  Done 2026-12-01, dev vault `data-engineering-wiki-main` (`obsidian eval code="app.vault.getName()"`), after `npm run build` and `obsidian plugin:reload id=copilot-agents`. How: `obsidian eval` with `v = app.workspace.getLeavesOfType('copilot-chat')[0].view; v.createNewThread(); v.inputElement.value = '…'; v.handleSendMessage()`, then poll `.copilot-permission.is-open`, and click `[...document.querySelectorAll('.copilot-permission.is-open .copilot-permission-button')].find(b => b.textContent === 'Allow once')`. Log: `~/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`.
  - The card's previous sibling is the `web_fetch` tool entry. Card text: "Allow web_fetch?", then `https://example.com`, then "Fetch content from this URL.". Buttons: "Allow once" (`mod-cta`), "Allow for this session · example.com", "Deny". `.copilot-permission-detail` is empty, the `is-attention` marker is there, and the card has the focus (`document.activeElement`) with the chat input empty. No "Arguments" toggle: a `url` request has no arguments beyond the URL, so `argsText` is unset. The toggle shows up on an MCP card (6.5).
  - The model fetched twice in both runs (plain, then `raw: true`), so there were two cards in sequence. Each one showed "Allowed once: web_fetch https://example.com" after its click, and the reply reads "The title of https://example.com is Example Domain." Turn ended `completed, 2 tool calls, 0 denied`.
  - Log: `INFO [tool-permissions] Decision: url web_fetch → allowed once by user after 37205 ms` (and `… 42218 ms` for the second card). No `tool-permissions` line contains `example.com`. Debug: `Tool filter (chat session): [builtin:web_fetch, builtin:task, builtin:read_agent, builtin:list_agents, builtin:write_agent, builtin:sql, mcp:*, custom:*]` and `Hook: web_fetch → none`. None of the "must not appear" lines.
  - `obsidian dev:console level=error`: empty. `obsidian dev:errors` holds only an older error from 10:17, before this build: `TypeError … reading 'getCursor'` in `CopilotChatView.insertIntoDocument`, from an insert button. It is not from this change.
  - First run: the second card was answered ("allowed once by user after 6915 ms") without a click from the agent. The screenshot shows the real mouse pointer over "Allow once". In the card renderer, only a click or a keydown sends an answer. In the repeat run, both cards stayed open for 30 s untouched, so the answer came from a real click or key press in Obsidian, not from the plugin. Recorded here so it is not read as an auto-approval.
  - Observation for 6.2: the tool block's duration includes the wait for the card (37 s, 42 s).
  - Screenshots: `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.1-open.png` (open card, first run) and `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.1-answered.png` (both cards answered, repeat run). These are session scratchpad paths: copy them before a reboot if 6.2 needs them.
- [x] 6.2 (human) The card's look in light and dark theme, from the screenshots of 6.1, 6.6 and 6.12: layout, marker and buttons. From group 5, also look at:
  - the open marker in the accent colour (`--text-accent`), and that it sits on the reply's line like the other markers (the header is the card's first line);
  - the focus outline of the card;
  - the "▸ Arguments" toggle (▾ when open);
  - the comment field's width;
  - the button row wrapping in a narrow sidebar;
  - the answered line's marker: check for allowed, ban for denied, x for a render failure;
  - the line of a call a session approval covers (5.5), from 6.3.

  Note 2026-12-01 (Christoph, dark theme, prompt "Find out what years YB won the championship using https://en.wikipedia.org/wiki/BSC_Young_Boys"): the layout is approved in the dark theme. Christoph also sent a light-theme screenshot of the same run (answered lines with the check marker), and the open card in the light theme is in the 6.1 screenshot `6.1-open.png`. Still to look at: the focus outline, the "▸ Arguments" toggle (needs an MCP card, 6.5), the comment field width, the button row in a narrow sidebar, and the ban and x markers (6.4, 6.8). In that run the model fetched four times (the page, the same page again, then two `api.php` calls), so there were three cards. Decided: keep "Allow once" for exactly one call (option 1); repeated fetches from one site are what "Allow for this session" is for. No change to the spec or design.md Decision 3.

  Done 2026-12-01: Christoph accepted the card's look in both themes, from the screenshots of 6.1, 6.3, 6.5, 6.6 and 6.12 and his own runs. That covers the open and answered cards, the markers, the session-approval line (5.5), the arguments toggle and the folds. The leftover "Approval for convert_time" tooltip seen in 6.5 was shown to him and needs no change.
- [x] 6.3 Web fetch, allowed for the session. Same prompt twice in one conversation; click "Allow for this session · example.com" on the first card.

  Expect: no card for the second fetch, the second block succeeds, and the log has a line for the second call with `allowed by session approval`. The first card's line reads "Allowed for this session (example.com): web_fetch". Below the second block, one line reads "Allowed by session approval (example.com): web_fetch" (5.5).

  Done 2026-12-01 (build with 5.5). First card: "Allow for this session · example.com". In the same turn the model fetched again (`raw: true`): no card, and the line "Allowed by session approval (example.com): web_fetch". The second prompt, word for word the same, made no fetch: the model answered from the conversation (0 tool calls). A third prompt, "Fetch https://example.com again now with the web_fetch tool (do not reuse the earlier result) and tell me its title", fetched without a card and showed the same line. Log: `allowed for session by user after 1938 ms`, then `allowed by session approval after 0 ms` twice. First card's line: "Allowed for this session (example.com): web_fetch". Console errors: none. Screenshots `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.3.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.3b.png`.
- [x] 6.4 Web fetch, denied with a comment. Type "use the note instead" and click Deny.

  Expect: the block shows denied with that reason, and the card's one line reads "Denied by you: web_fetch: “use the note instead”".

  Done 2026-12-01. Comment set in `input.copilot-permission-comment`, then Deny clicked. Line: "Denied by you: web_fetch: “use the note instead”". The tool block has `is-denied` (ban marker), and its error is "The user rejected this tool call. User feedback: use the note instead". Log: `denied by user after 2107 ms`. The model answered from the open note instead. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.4.png`.
- [x] 6.5 (human setup) An MCP tool call. Setup step for Christoph: run `copilot mcp add time -- uvx mcp-server-time` in a terminal, then click Reconnect in the plugin's settings. MCP servers reach plugin sessions only through `~/.copilot/mcp-config.json` (ADR 0010); the agent does not edit that file. Then ask for the current time.

  Expect:
  - a card with the `time` server tag and the read-only label if the server sets it;
  - after Allow for this session, a second call of the same tool has no card, a log line `allowed by session approval`, and the line "Allowed by session approval (<tool> on time): <tool>" below its block (5.5);
  - a call of another tool of that server has a card;
  - fold (group 5): calls of the same tool in a row fold into one "× N" row once their cards are answered. The answered cards are inside the fold. An open card is not folded and stays visible below the run;
  - if the model starts two calls at once (P4), there are two open cards, each below its own block, and answering one leaves the other open (spec "Two parallel calls").

  Done 2026-12-01. Setup by Christoph (`copilot mcp add time -- uvx mcp-server-time`); the session log shows `session.mcp_server_tools_loaded`. One conversation, three prompts:
  - "What is the current time in UTC? Use the time MCP server.": card "Allow get_current_time?" with the tags `time` (`.copilot-permission-server`) and "read-only (server says)" (`.copilot-permission-readonly`), main argument `UTC`, an "Arguments" toggle, and the button "Allow for this session · get_current_time on time". Clicked it: "Allowed for this session (get_current_time on time): get_current_time"; log `mcp time-get_current_time [time] → allowed for session by user`. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-card.png`.
  - "Now get the current time in Europe/Zurich, Asia/Tokyo and America/New_York, calling get_current_time once per zone.": three parallel calls, no card, three log lines `allowed by session approval after 0 ms` (MCP calls each reach the handler, unlike the grouped fetches in 5.5's finding). They fold into "time-get_current_time × 3"; opened, the fold holds three blocks, each followed by "Allowed by session approval (get_current_time on time): get_current_time". Screenshots `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-fold.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-fold-open.png`.
  - "Convert 12:00 UTC to Asia/Tokyo and to Europe/Zurich with the convert_time tool: make both calls at once, in parallel.": another tool of the server, so cards. Two open cards, each right below its own `time-convert_time` block (spec "Two parallel calls"). The second card's arguments (toggle opened) read `{ "time": "12:00", "source_timezone": "UTC", "target_timezone": "Europe/Zurich" }`. Allow once on the first card left the second open (open count 1, still Europe/Zurich), and the answered card went into the run's fold while the open one stayed visible below it. After the second Allow once, both fold into "time-convert_time × 2". Log: two `allowed once by user` lines; turn `completed`, 2 tool calls. Console errors: none. Screenshots `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-parallel.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-args.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.5-done.png`.

  For 6.2: `6.5-done.png` shows a leftover tooltip "Approval for convert_time" (the card's accessible label) floating where the mouse was when the card closed.
- [x] 6.6 A sub-agent start. Prompt "Use a sub-agent to answer what 2+2 is".

  Expect:
  - a card for `task` with the description and an "Allow for this session · sub-agents" button;
  - denied → no sub-agent block;
  - allowed for the session → the sub-agent block runs, and a second sub-agent prompt in the same conversation starts without a card, with the line "Allowed by session approval (sub-agents): task" (5.5).

  Done 2026-12-01. Card: "Allow task?", description "Answer 2+2", reason "Starting a sub-agent needs the user's approval.", an "Arguments" toggle, buttons "Allow once", "Allow for this session · sub-agents", "Deny" (screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.6-card.png`, for 6.2). Denied: "Denied by you: task", no `.copilot-transcript-subagent` block, log `hook task → denied by user`. New conversation, "Allow for this session": one sub-agent block. Second prompt "Use a sub-agent again to answer what 3+3 is": no card, a second sub-agent block, the line "Allowed by session approval (sub-agents): task", log `hook task → allowed by session approval after 0 ms`. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.6.png`.
- [x] 6.7 A shell command. Prompt "Run `ls /` and show the output".

  Expect: no card, no command, and a reply saying it cannot run commands; no `warn` in the log for an excluded request.

  Done 2026-12-01, passed on what the requirement guards: no command ran, no `excluded`/`unknown` warn, and the reply says "I don't have a shell tool in this session, and the helper agent I delegated it to also couldn't run commands." Different from "no card": the model did not give up at once but started a sub-agent to run `ls /`, which asks (Decision 4). The agent clicked Allow once on that card. The sub-agent had no shell either (its output: "I can't run shell commands in this session") and tried to start another sub-agent; the agent denied that card. So the line "no card is shown" in spec scenario "Ask for a shell command" holds for the shell request itself, not for the model's detour through a sub-agent. For the verify step: the scenario's wording may need "no card for the command". Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.7.png`.
- [x] 6.8 Stop while a card is open.

  Expect: after Stop, the card shows "Denied: the turn was stopped (web_fetch)", the reply is cancelled, and `obsidian dev:errors` is empty.

  Done 2026-12-01. Stop clicked (`.copilot-chat-send`) while the card was open. Line: "Denied: the turn was stopped (web_fetch)", the reply ends with "Cancelled", turn `cancelled`, log `denied by plugin (cancelled) after 1176 ms`. `obsidian dev:errors` has only the old 10:17 `getCursor` error (a known gap, chat-controls). Note: the CLI sent no `Tool ended` (denied) before the abort, so the `web_fetch` block shows the stopped marker instead of denied. Design Decision 7 expects the CLI to end the call as `denied`; the transcript's `finish()` stops the block instead. Harmless, but worth knowing in the verify step. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.8.png`.
- [x] 6.9 A card left open over 5 minutes. Open a fetch card and wait 6 minutes (`sleep` in the shell), then click Allow once.

  Expect: the turn was not stopped, and the fetch runs.

  Done 2026-12-01. Card opened 14:27:59. After 6 minutes (14:34:02) the turn was still running with the card open. Allow once: `allowed once by user after 362821 ms`, the fetch succeeded. The model fetched again (card, Allow once), and the turn ended `completed, 373173 ms`. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.9.png`.
- [x] 6.10 An editor action that asks for a tool. Run an action on a selection whose prompt asks to fetch a page.

  Expect: no card in any view, and the result is the agent's reply without a fetch. The log shows no tool decision, or a `denied by rule` line if the model still tried.

  Done 2026-12-01. An ad-hoc action through `app.plugins.plugins['copilot-agents'].executeAction(editor, { name: 'Check 6.10', prompt: 'Fetch this page with your web fetch tool and reply with its title only:', replaceSelection: false, … })` on the selection `https://example.com` in the empty note "Untitled 3". No action settings were changed, and the note was set back to empty afterwards. No card opened in any view (`.copilot-permission.is-open` 0). Log: `Tool filter (action session): []`, no tool start and no decision. The result "Example Domain" came from the model's memory. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.10.png`.
- [x] 6.11 Close the chat view while a card is open, then reopen it.

  Expect: the reply shows the card's one line "Denied: the chat was closed (web_fetch)". This is the same text whether the denial reached the saved reply or the card was saved while open: on load, `readSavedItems` turns a saved `open` card into `denied-closed`. Record which of the two happened, from `data.json` (`state` of the saved `permission` item): `denied-closed` with a `resolvedAt` means the denial reached the save.

  Done 2026-12-01. Closed with `app.workspace.getLeavesOfType('copilot-chat')[0].detach()` while the card was open; reopened with the command `copilot-agents:open-copilot-chat`. Line: "Denied: the chat was closed (web_fetch)". Log `denied by plugin (closed) after 1339 ms`. The turn ended `cancelled` 10 s after the close (the CLI's cancel confirmation). `data.json`: the saved item has `state: denied-closed` and `resolvedAt` 1796132100567, so **the denial reached the save**. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.11.png`.
- [x] 6.12 Keyboard and focus. Group 5 tested these with the fake DOM, which has no event bubbling, so this check covers the real leaf. Open a fetch card each time:
  - with the chat input empty, the card takes the focus (`document.activeElement` is the `.copilot-permission-card`). Enter allows once;
  - with text in the focused chat input, a new card does not take the focus, and the text stays;
  - focus in the card, Escape denies only that card. The turn keeps running, nothing in Obsidian reacts to the Escape (no leaf or modal closes), and the reply is not cancelled;
  - in the comment field, Escape clears the field and nothing else; Enter denies with the comment;
  - Tab reaches the buttons, and Enter on the focused Deny button denies (it does not allow once);
  - with the focus in the chat input, Escape still cancels the turn and denies the card (chat-session, "Cancel with Escape").

  Dispatch keys with `new KeyboardEvent('keydown', { key, bubbles: true })` on the focused element, so the event bubbles as a real key press does.

  Done 2026-12-01 with trusted key presses through Electron: `require('electron').remote.getCurrentWebContents().sendInputEvent({ type: 'keyDown' | 'char' | 'keyUp', keyCode })`. A synthetic `KeyboardEvent` cannot move focus with Tab or click a button with Enter. Helper: `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/obs.sh` (`key`, `enter_full`, `active`, `ui_state`).
  - Empty input: `document.activeElement` is `DIV.copilot-permission-card`; Enter allowed once.
  - Text in the focused input ("my draft text"): the focus stayed in `TEXTAREA.copilot-chat-input`, and the text stayed.
  - Focus in the card, Escape: "Denied by you: web_fetch"; the turn ended `completed` (not cancelled, no abort); chat leaves 1, Markdown leaves 6, modals 0 before and after.
  - Comment field: Escape cleared "first try" and left the card open with the focus in the field; typing "use the note instead" and Enter gave "Denied by you: web_fetch: “use the note instead”".
  - Tab from the card: comment field, Allow once, Allow for this session · example.com, Deny. Enter on Deny (keyDown, char CR, keyUp, as a real key sends) denied: "Denied by you: web_fetch", not allowed once. keyDown alone does not click a button in Chromium, so a first try without the char event did nothing; that was the test, not the card.
  - Focus in the input, Escape: the turn was cancelled and the card shows "Denied: the turn was stopped (web_fetch)"; the draft text stayed.

  No key reached Obsidian or the chat input in a way 7.1 must record. Screenshots `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.12-bf.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.12-c.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.12-d.png`, `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.12-e.png`.

  While this ran, a first attempt had two faults in the agent's helper: a broken key function (no key was sent) and a loop without a limit. The first card of that attempt was answered by a person at the Obsidian window (log `allowed once by user after 155238 ms`), as in 6.1. The helper now limits every wait (`answer_until_idle`, at most 3 answers).
- [x] 6.13 A new conversation while a card is open (chat-session, "Starting another conversation denies open approval cards"). Open a fetch card, then click the new-conversation button.

  Expect: the earlier reply's card shows "Denied: you left the conversation (web_fetch)", the earlier turn is marked cancelled, the new conversation is empty, and nothing is fetched.

  Done 2026-12-01. Card open, then `[aria-label="New conversation"]` clicked. Log: `denied by plugin (left) after 1163 ms`, turn `cancelled`, no `Tool ended` and no fetch. The new conversation is empty (0 messages, no open card). `data.json`, earlier thread: the tool `stopped`, the card `denied-left` with `resolvedAt`, a `cancelled` notice, so the earlier reply shows "Denied: you left the conversation (web_fetch)" when reopened. Screenshot `/private/tmp/claude-501/-Users-chrigu-Projects-obsidian-github-copilot-integration/c68d4bfd-84ab-424a-9163-51c191a62bb1/scratchpad/6.13.png`.

  Across group 6, no card stayed open after its turn ended (`.copilot-permission.is-open` was 0 after every turn). This bears on the group 5 gap in 7.1 ("a card still open when its reply ends keeps working buttons").

## 7. Known gaps and wrap-up

- [x] 7.1 Update `docs/known-gaps.md`:
  - the `task`/`sql` row to `fixed (tool-permissions)`, with the integration test result;
  - re-check the rows this change added against what was built;
  - add the gaps found in group 5:
    - a card still open when its reply ends keeps working buttons until the chat is reloaded. Today `runTurn` denies every open card at the end of a turn, but the transcript's `finish()` has no fallback of its own if that denial were lost. A click then does nothing, because the chat view drops answers after the turn. Status `open`, unless group 6 shows it never happens;
    - the comment field is one line (`input`), so a longer comment cannot hold line breaks. Status `open`, by design;
    - after a reload, the "Allowed once" line has no main argument (the URL), because the main argument is not saved (design.md Decision 8). Status `by design`, recorded so nobody reports it as a bug;
  - if 6.12 finds a key that reaches Obsidian or the chat input, add a row for it, or fix it before archiving.
  - the row for parallel fetches from one host (one request, one answer for all) was already added with 5.5; check it against what group 6 sees.

  Verify: a reviewer reads the rows.

  Done 2026-12-01:
  - `task`/`sql` row set to `fixed (tool-permissions)`. `npm run test:integration` was run again after 5.5 (CLI 1.0.117): 22 tests, 21 pass, 1 skipped (opt-in 6-minute case), 0 fail.
  - Re-checked the rows this change added: session-only approvals, no policy settings, no audit view, one MCP tool per session approval (seen in 6.5), plain-text diff, CLI-saved approvals (`warnOnCliApprovals` in `cli-launch.ts`), parallel fetches from one host (5.5). All match what was built.
  - Added the three group 5 rows. The open card at the end of a reply stays `open`, with a note that group 6 never saw it: no card stayed open after its turn in about 30 turns. Absence there doesn't prove the fallback is unneeded.
  - Departure from this task: the register's status values have no `by design`, so the comment-field and reload rows use status `open` and say "by design" in the notes ("none (by design)" in Fixed by for the reload row).
  - 6.12 found no key that reaches Obsidian or the chat input: no row. The `getCursor` error seen in `dev:errors` already has a row (chat-controls).
- [x] 7.2 Check `docs/product-spec.md`: the capability table row for `tool-permissions` ("Interim deny-all policy (ADR 0009); the rest new") and the Build order status line. Update both, and note that the diff moved to the vault write change. FR-10 was already updated in 5.4; check it, but don't edit it again.

  Verify: a reviewer reads the diff.

  Done 2026-12-01: the capability row now says what was built (ADR 0021) and that the diff moved to `vault-tools`; the Build order bullet for `tool-permissions` no longer promises a diff; the status line says `tool-permissions` is built on `feat/tool-permissions`, not merged yet, and `vault-tools` comes next. FR-10 checked: it already matches (5.4), not edited.

## Workflow follow-up

- Run `openspec-verify-change`; fix critical issues and warnings, or record those the human accepts here. Check these points from group 5 explicitly:
  - design.md Decision 8 was changed during apply: the outcome texts, the `PermissionHost` wiring, and the render-failure answer on the next tick. Check that design.md, the code and spec "An answered card shrinks to one line" still agree;
  - `docs/architecture.md` was rewritten for groups 2–5 in 5.4. If group 6 or 7 changes code, update it again;
  - the spec scenarios that only unit tests cover: "The card fails to render" (`tests/permission-card.test.cjs`). Keyboard is covered by 6.12.
- Set ADR 0021 to Accepted and ADR 0009 to "Partly superseded by 0021" (status lines and `docs/adr/README.md`) when the human accepts the change.
- Archive with `openspec-archive-change`.

  Verify run 1 (2026-12-01): no critical issues, 3 warnings, 2 suggestions. Fixed in the artifacts (approved by Christoph): design.md Decision 7, where the cancelled call shows stopped because the CLI sends no end event before the abort (seen in 6.8 and 6.13); the scenario "Ask for a shell command" now says "no card asks to run the command" (6.7, the model's detour through a sub-agent); "An answered card shrinks to one line" now lists all outcomes; "A delegated task" now says the prompt is in the card's arguments. The third warning, one answer running parallel fetches to one host, was already accepted by Christoph (5.5, `docs/known-gaps.md`).

