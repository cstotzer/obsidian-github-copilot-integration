# Design

## Context

See proposal.md, Why. Today every plugin session gets the same `permissions.onRequest: denyAllTools` from `SdkCopilotRuntime.sessionConfig()` (`src/adapters/sdk/copilot-runtime.ts`), whether it's a chat or an action session. No tool filter and no hooks are set, so a chat session is offered 27 tools (probe P0 below). `runTurn` (`src/core/turn/run-turn.ts`) re-arms a 5-minute timer on every event. The transcript reserves `PermissionItem { kind, id, toolCallId }` (`src/core/chat/transcript/items.ts`) without a reducer case or a renderer. The architecture plan already names the target: `core/permissions/` for the policy, and a `PermissionPrompt` the UI provides (docs/architecture.md, Modules per capability).

The decisions in this file implement the rules of [ADR 0021](../../../docs/adr/0021-tool-permission-policy-filter-and-approval-card.md) (Proposed), which supersedes the deny-by-default part of ADR 0009. It relies on ADR 0011 (core without SDK types), ADR 0015 (named log sources), ADR 0019 (the `permission` item) and ADR 0020 (a row on the line of markers).

## Goals / Non-Goals

**Goals:**

- One place in core that decides every request, tested as a pure function for every kind.
- The SDK appears only in `src/adapters/sdk/`: request mapping, decision mapping, filter and hook.
- A card that the user can answer with the keyboard. It never blocks the transcript when it fails.
- The extension points `vault-tools` needs: a rule per plugin tool, and a slot on the card for the diff its writes bring.

**Non-Goals:**

- Persisting approvals, and approvals stored in the CLI. The plugin sends no `approve-for-session`, `approve-for-location` or `approve-permanently`.
- The diff on the card (moved to the vault write change, Decision 9).
- Managed or "assisted" approvals (the CLI's `assistedApprovalAssessment`). The plugin ignores them; the probes showed `status: not-run`.
- The sandbox options of `SessionPermissionOptions`.

## Probe results

Probes of 2026-12-01: CLI 1.0.117 (`/opt/homebrew/bin/copilot`, native `darwin-arm64` package), protocol 4, SDK 2.0.4, macOS. The setup matched the plugin's spawn: stdio, `mode: 'coding-agent'`, working directory `~/Library/Application Support/copilot-agents/workspace`, user signed in. For MCP the probes used a session-level stdio test server with two tools (`clock_now`, marked `readOnlyHint`; `echo_text`), because the user's `~/.copilot/mcp-config.json` is empty. The scripts and raw output stay outside the repo.

**P0: the tools a session is offered** (`session.rpc.tools.getCurrentMetadata()` after one turn).
- With no filter, 27 tools: `bash`, `read_bash`, `list_bash`, `stop_bash`, `view`, `create`, `edit`, `glob`, `grep`, `web_fetch`, `task`, `read_agent`, `write_agent`, `list_agents`, `sql`, `skill`, `dynamic_workflows_manage`, `run_dynamic_workflow`, `search_code_subagent`, `semantic_code_search`, and the MCP tools (5 of the built-in `github-mcp-server`, 2 of the test server).
- `update_todo`, `report_intent` and `think` are not in the list on 1.0.117.
- **Addendum 2026-12-01 (task 1.4, model `auto`):** which built-ins a session gets depends on the model. That run offered 19 built-ins, with `apply_patch` and `rg` instead of `create`, `edit` and `grep`. The allowlist (Decision 2) does not depend on this list.

**P1: event order for one call** (web fetch, approved once, then rejected in a new session).
- Order: `tool.execution_start` → `permission.requested` (same `toolCallId`, within 1–10 ms) → `permission.completed` → `tool.execution_complete`.
- The handler's request carries `kind: "url"`, `url`, `intention`, `toolCallId`.
- With the `human_response` attribution, `permission.completed` reports `decisionSource: "human_response"` and `result.kind` `approved` or `denied-interactively-by-user` (with the feedback).
- A rejected call ends with `success: false` and `error: { code: "denied", message: "The user rejected this tool call. User feedback: <feedback>" }`.
- **Consequence:** the tool block always exists before its card, so the card goes right below the block, keyed by the tool call id. The existing denied status and reason (chat-transcript) show a user's denial without new mapping.

**P2: the filter of Decision 2** (`update_todo` was never in it; it doesn't exist on 1.0.117).
- `availableTools: ["builtin:web_fetch", "builtin:task", "builtin:read_agent", "builtin:list_agents", "builtin:write_agent", "builtin:sql", "mcp:*", "custom:*"]` leaves 13 tools: those 6 built-ins, the 5 `github-mcp-server` tools and the test server's 2. `mcp:*` keeps the built-in GitHub MCP server.
- Asked to run `echo probe-123 && ls /`, the model had no shell. It delegated to `task`, and that sub-agent (and a nested one) also had no shell and reported so. No command ran.
- Asked to list its tools, it named exactly the 13.
- Asked to read `/etc/hosts`, it tried `web_fetch` with `file://`, which the tool refuses ("file protocol not supported"). No permission request was raised.
- `availableTools: []` leaves 0 tools.
- **Sub-agents inherit the filter.** A sub-agent additionally has the internal `tool_search_tool`, which only searches the offered tools. It is not a built-in that can be filtered, and it is harmless.
- **Without the hook, `task` ran without a permission request**, here twice nested. That's the known gap.

**P3: `hooks.onPreToolUse`.**
- The hook fires for every tool call, including `sql`, `task`, and the calls inside a sub-agent (seen for its `tool_search_tool`).
- Returning `{ permissionDecision: "ask", permissionDecisionReason }` for `task` raises a permission request that the handler sees:
  - `kind: "hook"`, `toolName: "task"`, `toolCallId`;
  - `toolArgs`: `name`, `agent_type`, `description`, `mode`, `prompt`;
  - `hookMessage`: the reason, or "No reason provided".
- Reject ends the call as `denied` ("Denied by user via preToolUse hook prompt: … feedback: …") and starts no sub-agent. Approve-once starts it.
- Returning `allow` for `sql` lets it run. `sql` never raised a request anyway.
- **P3 holds.**

**P4: custom tools.** A `defineTool` tool without `skipPermission` raised one request with `kind: "custom-tool"`, `toolName`, `toolDescription`, `args`. One with `skipPermission: true` raised none. The model ran the two calls in parallel: two `tool.execution_start` events came before either request.

**P5: session approvals** (`approve-for-session`; the handler counts its calls).
- **MCP, one tool:** `approval: { kind: "mcp", serverName, toolName: "clock_now" }`. The next call of `clock_now` skipped the handler.
- **MCP, raw name required.** The request's `toolName` is the namespaced `probe-clock_now`, while `promptRequest.toolName` (in the handler's second argument) and `toolTitle` carry the raw name. An approval sent with the namespaced name is accepted (`approved-for-session`) but never matches: the next call asks again.
- **MCP, whole server:** `toolName: null` covered every tool of the server.
- **Custom tool:** `approval: { kind: "custom-tool", toolName }`. The next call skipped the handler.
- **URL:** `{ kind: "approve-for-session", domain: "example.com" }` (no `approval`). A fetch of `https://example.com/index.html` skipped the handler.
- **No events, no log.** Calls a session approval covers raise neither `permission.requested` nor `permission.completed`.
- **No carry-over.** A new session in the same CLI asked again.
- **Consequence:** CLI-side session approvals would skip the plugin's handler, so those calls would be neither decided nor logged by the plugin, and the MCP name trap would fail silently. The plugin therefore keeps session approvals in core and answers each covered call with `approve-once` (Decision 3, Session approvals). The probe still documents the CLI's behaviour for a later change.

**P6: approvals saved in the standalone CLI.**
- **Location approvals apply.** The TUI's "don't ask again here" sends `approve-for-location` with a `locationKey`. The CLI writes it to `~/.copilot/permissions-config.json` (`{ locations: { "<folder>": { tool_approvals: [...] } } }`). After an `approve-for-location` in a test folder:
  - a new session in that folder skipped the handler, also from a newly started CLI process;
  - a session in the plugin's working directory still asked;
  - an entry for the parent folder did not apply to a session in a child folder (exact path).
- **`allowedUrls` doesn't apply.** Permanent URL approvals (`allowedUrls` in `~/.copilot/settings.json`) did not reach an SDK session: a fetch still raised a `url` request. The TUI applies them itself.
- **Consequence:** only an approval the user saved for the plugin's own working directory would bypass the plugin. Nobody runs the CLI there on purpose, but it can't be ruled out (Decision 11).
- Both user files were restored after the probe.

**P7: a request waiting 6 minutes.**
- The handler held a `url` request for 360 s. The CLI sent **no event** in that time.
- It accepted the late rejection, ended the call as `denied` and completed the turn.
- **Consequence:** the CLI has no timeout of its own for a waiting request. The plugin pauses its inactivity timer while a card is open (Decision 7), because no event would keep the timer alive.


None of the probes contradicts the decisions (proposal.md, Decisions). Decisions 1, 2 and 3 there are implemented by Decisions 2, 3 and 4 below.

## Decisions

### 1. Where the code goes

| Folder | New or changed |
|---|---|
| `src/core/permissions/` (new) | `types.ts`: `PermissionAsk`, `PermissionAnswer`, `PolicyOutcome`, `SessionScope`, `ToolRule`. `policy.ts`: `decide(ask, context) → PolicyOutcome`, pure. `approvals.ts`: `SessionApprovals`, the session approvals of one session. `rules.ts`: `ToolRuleRegistry` for plugin tools. `broker.ts`: `PermissionBroker`, one per session; it runs the policy, holds the session's approvals, opens and closes requests, and logs. `feedback.ts`: the texts sent to the agent. `card.ts`: `PermissionCardData` and `toCardData(opened)` (Decision 6). |
| `src/core/ports/copilot-runtime.ts` | `SessionOptions.kind: 'chat' \| 'action'` |
| `src/core/ports/copilot-session.ts` | `answerPermission(requestId, answer)`, `denyOpenPermissions(reason)` |
| `src/core/turn/events.ts`, `run-turn.ts` | `permission-request` and `permission-resolved` turn events (the types are added with the adapter, task 3.2, because `SdkSession` emits them); the inactivity pause; cancel denies open requests (task 4.1) |
| `src/core/chat/transcript/` | `PermissionItem` filled in, a reducer case, the fold, the saved form |
| `src/core/chat-session/session-manager.ts` | `kind: 'chat'`; `closeSession(threadId, reason = 'closed')` (replaces `destroySession`), `closeAll()` (replaces `destroyAllSessions`) and `denyOpenPermissions(threadId, reason)`; denies open requests before it closes or replaces a session |
| `src/chatView.ts` | close, Reconnect, model change and new conversation go through these (Decision 7) |
| `src/adapters/sdk/permissions.ts` (new) | SDK request → `PermissionAsk` (`toAsk`); `BrokerResult` → SDK decision (`toDecision`); attribution; the filter per kind; the `onPreToolUse` hook (`createPreToolUseHook`); the fail-closed `onRequest` (`createPermissionHandler`) |
| `src/adapters/sdk/copilot-runtime.ts`, `session.ts` | one broker per session, for create and resume; `sessionConfig(options, broker)` uses the kind; `SdkSession` owns its broker and emits its events. New runtime options `permissionLog` (the `tool-permissions` log) and `toolRules` (default: an empty registry) |
| `src/adapters/node/cli-approvals.ts` (new) | reads the number of CLI-saved approvals for the working directory (Decision 11) |
| `src/adapters/node/cli-launch.ts` | `NodeCliLauncher.prepare()` calls `warnOnCliApprovals`; new options `permissionLog` and `readTextFile` |
| `src/ui/chat/renderers/permission.ts` (new) | the card and the one-line outcome |
| `src/main.ts` | `kind: 'action'` for actions and inline edit (inline edit runs through `executeAction`); `plugin.toolRules`, a `ToolRuleRegistry`; passes the `tool-permissions` log to the runtime factory and the launcher |
| `src/sessionPolicy.ts` | loses `denyAllTools` and `TOOL_DENIED_FEEDBACK` (to `core/permissions/`); `getWorkspaceDirectory` and `PLUGIN_ID` stay until a change touches them |

**The port is the session, not a new `PermissionPrompt`.** The architecture table names `PermissionPrompt` (ui). A separate prompt port would duplicate what ADR 0019 already gives: requests reach the UI as turn events through the transcript, and answers go back through the session (`answerPermission`). The table gets updated (task 5.4).

*Alternative:* a `PermissionPrompt` port injected into the adapter, which the chat view implements. Rejected: the card would then live outside the transcript model, its placement and saving would need their own code, and action sessions would need a fake prompt.

### 2. The tool filter per session kind

| Session kind | `tools.availableTools` | Hook |
|---|---|---|
| `chat` | `builtin:web_fetch`, `builtin:task`, `builtin:read_agent`, `builtin:list_agents`, `builtin:write_agent`, `builtin:sql`, `mcp:*`, `custom:*` | `onPreToolUse` (Decision 4) |
| `action` (actions, inline edit) | `[]` | none |

- **An allowlist, not an exclude list.** A built-in tool that a future CLI adds stays hidden until a change reviews it and adds it. *Alternative:* `excludedTools: ['builtin:bash', 'builtin:view', …]`. Rejected: every CLI update could add an unreviewed tool that runs (P0 lists tools such as `skill` and `run_dynamic_workflow` that ADR 0009 never saw).
- **`update_todo`** belongs to proposal Decision 1, but CLI 1.0.117 has no such tool (P0), so it is not in the filter. The hook still allows it (Decision 4), so adding it to the allowlist later is the only step if a CLI brings it back.
- **Excluded:**
  - `bash`/`*_bash`, `view`, `create`, `edit`, `apply_patch`, `glob`, `grep`, `rg`: shell and file tools (which ones a session gets depends on the model, P0). File access belongs to `vault-tools`.
  - `skill`, `dynamic_workflows_manage`, `run_dynamic_workflow`, `search_code_subagent`, `semantic_code_search`: built-ins outside proposal Decision 1.
- **Second layer.** The handler stays as a second layer for both kinds: the `action` broker denies everything, and the `chat` policy denies `shell`, `read`, `write` and the other kinds no chat tool should raise (Decision 3), with a warn (Decision 10).
- The filter lists are exported constants in `adapters/sdk/permissions.ts` (`CHAT_AVAILABLE_TOOLS`, `ACTION_AVAILABLE_TOOLS`, `availableToolsFor(kind)`) and are logged at debug when a session is created: `Tool filter (<kind> session): [<list>]`. The integration test checks them with `getCurrentMetadata()` (task 1.4).
- **Updating the CLI** re-checks them. That's an AGENTS.md pitfall, next to the SDK patch checks.
- The CLI's permission mode stays `manual`. The plugin never sets `allow-all`, and nothing in the chat input reaches the CLI's `/allow-all` (the plugin sends prompts, not CLI slash commands).

### 3. The policy and the session approvals

`decide(ask, { kind, rules, approvals }) → PolicyOutcome`, where `PolicyOutcome` is one of:

- `{ type: 'allow', by: 'rule' | 'session-approval' }`
- `{ type: 'deny', by: 'rule', feedback, reason: 'excluded' | 'unknown' | 'action-session' }`
- `{ type: 'ask', sessionScope?: SessionScope }`

The function is pure: no clock, no log. The broker logs (Decision 10).

**`PermissionAsk`** (core, built by the adapter):

- `requestId`, `kind` (`'url' | 'mcp' | 'custom-tool' | 'hook' | 'shell' | 'read' | 'write' | 'memory' | 'other'`), `rawKind`;
- `toolCallId?`, `agentId?`, `toolName`, `toolTitle?`;
- `mcpServer?`, `mcpTool?` (the raw tool name: from `promptRequest.toolName`, else `toolTitle`, else the name with the `<server>-` prefix removed);
- `readOnlyHint?` (MCP `readOnly`; shown on the card only), `mainArg?`, `args?` (JSON value);
- `reason?` (`intention`; `hookMessage` unless it is "No reason provided"; or the tool description);
- `url?`.

**`PermissionAnswer`** (core; sent by the card through `answerPermission`):

- `{ type: 'allow-once' }`
- `{ type: 'allow-session' }`. For a request without a session scope (a write), the broker treats it as `allow-once` and adds no scope.
- `{ type: 'deny'; comment?: string }`: the user's denial.
- `{ type: 'deny'; reason: 'render-failed' }`: from the renderer (Decision 8).

The integration test (task 1.4) already answers with these shapes.

**Policy table (chat sessions):**

| Request | Raised by | Default answer | Session option | Session scope (kept in core) |
|---|---|---|---|---|
| `url` | `web_fetch` | ask | yes | the URL's host; covers its subdomains |
| `mcp` | any MCP tool, read-only label or not | ask | yes | one tool: server + raw tool name |
| `hook` for `task` | the pre-tool hook (Decision 4) | ask | yes | sub-agent starts |
| `hook` for any other tool | (the hook asks only for `task`) | deny by rule, warn | — | — |
| `custom-tool` with a rule `read` | plugin read tools (`vault-tools`, `semantic-context`) | allow by rule. The tool is defined with `skipPermission: true`, so normally no request arrives; this is the second layer. | — | — |
| `custom-tool` with a rule `write` | plugin write tools | ask | **no** | — |
| `custom-tool` without a rule | a tool from outside the plugin | deny by rule, warn (unknown) | — | — |
| `shell`, `read`, `write` | built-ins the filter hides | deny by rule, warn (excluded) | — | — |
| `memory`, `workflow`, `extension-management`, `extension-launch`, `extension-env-access` | tools the filter hides | deny by rule, warn (excluded) | — | — |
| any other kind | a newer CLI | deny by rule, warn (unknown) | — | — |

Before the table applies, a request that a session approval covers is allowed by `session-approval`, except for writes, which never have one. The `action` session kind denies every request by rule, with the old feedback text ("Tools are not available in this Obsidian plugin…").

**Session approvals** (`SessionApprovals`, proposal Decision 5).

- One instance per session, owned by that session's broker. It holds scopes: `{ type: 'url', host }`, `{ type: 'mcp', server, tool }`, `{ type: 'subagent' }`.
- "Allow for this session" adds the card's scope and answers this call with `approve-once`.
- Every later request goes through the handler as before. When an approval covers it, the plugin answers `approve-once`, without a card, and logs the call at info as "allowed by session approval".
- The CLI never holds an approval: the plugin sends no `approve-for-session`.
- The instance lives in memory and is dropped with the session (close, new conversation, model change, Reconnect, unload). It is never saved.
- *Alternative:* send `approve-for-session` with the CLI's scopes (P5). Rejected:
  - covered calls would skip the handler, so they'd get no log line;
  - two places would decide;
  - an MCP scope with the namespaced name is accepted but never matches (P5);
  - `hook` requests have no CLI scope at all.

  The cost is one round trip per covered call, which is acceptable.
- A URL approval for `example.com` covers `example.com` and its subdomains (`www.example.com`), as the CLI's own domain approval does. An MCP approval is keyed by server and raw tool name, both taken from the request.

**Plugin tool rules.**

- `ToolRuleRegistry.register({ name, access: 'read' | 'write', describe?(args) → { mainArg? } })`.
- `read` tools are defined with `skipPermission: true` (P4), so they never raise a request (proposal Decision 2).
- `write` tools are defined without it, so every call asks, and the policy never offers a session option for them (proposal Decision 3).
- A rule can be registered once per name. Registering again throws: there's one owner per tool.
- This change registers no tool. Tests use fake registrations. The vault write change extends `describe` with the before/after text for the diff (Decision 9).

**Failure.** The broker wraps `decide` and the whole handler. Any exception gives `deny`, with feedback that the tool is not available, and an error log line (fail closed).

**Feedback texts** (`feedback.ts`).

- Action sessions keep the old text (`TOOL_DENIED_FEEDBACK`: "Tools are not available in this Obsidian plugin…").
- Chat denials by rule (excluded, unknown) and a failed decision send `TOOL_NOT_AVAILABLE_FEEDBACK`: "This tool is not available in this Obsidian plugin. Answer without it, and tell the user if the request needs it."
- A user's denial sends the user's comment as is, or, without one, "The user denied this tool call. Continue without it."
- Each `denyOpen` reason has its own text (`DENY_OPEN_FEEDBACK`), e.g. "The user stopped the turn before answering. Do not run this tool."
- A `hook` request for a tool other than `task` is denied with reason `unknown`.

### 4. The hook for unrequested tools

`hooks.onPreToolUse(input)` in chat sessions. In SDK 2.0.4 the session option is `hooks.handlers.onPreToolUse` (`SessionHookOptions`); this file writes `hooks.onPreToolUse` for short.

| `toolName` | Returns | Why |
|---|---|---|
| `task` | `{ permissionDecision: 'ask', permissionDecisionReason: 'Starting a sub-agent needs the user's approval.' }` | raises a `hook` request (P3). A session approval for sub-agent starts is applied by the broker when that request arrives. |
| `sql`, `update_todo` | `{ permissionDecision: 'allow' }` | the session's own todo database (proposal Decision 1) |
| anything else | `undefined` (no opinion) | the normal permission path decides |

- The hook runs for sub-agents' calls too (P3), so a nested `task` asks as well, or is covered by the same session approval.
- Each hook decision is logged at debug: `Hook: <tool> → ask | allow | none`. An `allow` is also noted with the broker (`noteHookDecision`, Decision 6); an `ask` is not, because it arrives as a request.
- If the hook throws, it returns `{ permissionDecision: 'deny' }` for `task`, notes the deny with the broker and logs an error; for other tools it returns `undefined`. If the note itself throws, the deny stands without its log line.

*Alternative:* exclude `task` and drop sub-agents from chat. Rejected: sub-agents are part of FR-4 and of proposal Decision 1.

### 5. The adapter mapping

`src/adapters/sdk/permissions.ts`:

- `toAsk(request, invocation) → PermissionAsk`, one case per SDK kind:
  - `url`: `mainArg` = url, `reason` = intention.
  - `mcp`: `toolName` = request `toolName` (namespaced), `toolTitle`, `mcpServer` = `serverName`, `mcpTool` = the raw name, `readOnlyHint` = `readOnly`, `args`, `mainArg` from the first string argument.
  - `custom-tool`: name, description, args; the rule's `describe` adds `mainArg`.
  - `hook`: `toolName`, `toolArgs`, `hookMessage`; for `task`, `mainArg` = `description`, and the prompt is in `args`.
  - `shell`: `fullCommandText` as `mainArg`.
  - `write`: `fileName`.
  - `read`: `path`.
  - anything else: `kind: 'other'`, `rawKind` kept.
  - `toolName`: the request's `toolName`; `url` requests carry none, so `web_fetch`; other kinds without one use the raw kind (`shell`, `write`, …).
  - `shell`, `write` and `read` also take `intention` as `reason` (they are denied without a card, but the log describes them).
  - `requestId` comes from `invocation.requestId`. Without one, `toAsk` throws and the handler denies (below).
- The kind always comes from `request.kind`, never from `invocation.promptRequest`. For `shell` and `write`, `promptRequest` has `kind: "path"` with `accessKind` and `paths` (fixtures, task 1.3). `promptRequest` is read only for the raw MCP tool name. `parentDomainPattern` (url), `workingDirectory` (hook) and `assistedApprovalAssessment` are not used.
- `toDecision(result) → PermissionRequestResult | AttributedPermissionResult`:
  - user allow once, user allow for this session → `{ kind: 'approve-once' }`, wrapped in `createAttributedPermissionResult(result, { source: 'human_response', responseCapability: 'interactive', surface: 'sdk', outcome: 'prompted_user' })` (P1);
  - user deny → `{ kind: 'reject', feedback }`, attributed the same way;
  - allowed by a session approval or a rule → `{ kind: 'approve-once' }`, not attributed: the CLI must not count it as a fresh human answer;
  - denied by a rule, or by the plugin on the user's behalf (cancel, close, leaving the conversation, render failure) → `{ kind: 'reject', feedback }`, not attributed.
- The attributed result is built as a literal of the shape `createAttributedPermissionResult` returns (`{ kind: 'attributed', result, decisionContext }`), so the module imports SDK types only and its tests need no SDK stub.
- The plugin never sends `approve-for-session`, `approve-for-location`, `approve-permanently` or `approve-read-only-for-session`.
- `createPermissionHandler(broker, log, rules)` is the session's `onRequest`: `toDecision(await broker.handle(toAsk(…)))`. Any exception (a request without an id, a mapping or broker error) rejects with `TOOL_NOT_AVAILABLE_FEEDBACK` and logs an error that names the kind only.

Tests: the mapping is tested from recorded, redacted `permission.requested` fixtures (`tests/fixtures/permission-requests/<kind>.json`, saved in task 1.3): url, mcp (read-only and not), custom-tool, hook/task, a `shell` and a `write` from an unfiltered session, and an invented unknown kind.

### 6. The broker and the turn events

`PermissionBroker` (core, one per session, created by the SDK adapter with the policy, the registry, the session kind, a clock and the `tool-permissions` log):

- `handle(ask) → Promise<BrokerResult>`: runs the policy. On `allow` or `deny` it resolves at once and logs. On an allow by `session-approval` it also emits `covered`, with the label of the scope that `SessionApprovals.match(ask)` returns. On `ask` it records an open request `{ ask, sessionScope, openedAt }` and emits `permission-request`.
- `answer(requestId, PermissionAnswer)`: resolves the request, adds the scope to `SessionApprovals` for "allow for this session", emits `permission-resolved`, and logs. An answer for a request that is not open (already denied by a cancel or a close) is ignored with a warn: "card answered after its turn ended".
- `denyOpen(reason: 'cancelled' | 'closed' | 'left' | 'render-failed' | 'turn-ended')`: denies every open request, with feedback such as "The user stopped the turn before answering.", and emits `permission-resolved` for each. Outcomes: `cancelled` and `turn-ended` → `denied-stopped`, `closed` → `denied-closed`, `left` → `denied-left`, `render-failed` → `denied-error`.
- `noteHookDecision(toolName, 'allow' | 'deny')`: logs a decision the pre-tool hook made without a request (Decision 4). The adapter's hook calls it for `allow` and `deny`, not for `ask`: an `ask` arrives as a request and gets its own line.
- `handle` never rejects. It resolves with a `BrokerResult`: `{ type: 'allow', by: 'user' | 'session-approval' | 'rule' }` or `{ type: 'deny', by: 'user' | 'rule' | 'plugin', feedback }`. `by: 'plugin'` marks denials on the user's behalf (cancel, close, leave, render failure) and a failed decision. The adapter attributes only `by: 'user'` (Decision 5).
- The broker's own events are `opened` (`requestId`, `ask`, `sessionScope?`, `scopeLabel?`, `openedAt`), `resolved` (`requestId`, `toolCallId?`, `outcome`, `comment?`, `scopeLabel?`) and `covered` (`requestId`, `toolCallId?`, `ask`, `scopeLabel`, `at`). `opened` and `covered` carry the whole `PermissionAsk`, arguments included: a subscriber never logs them.
- Building the `PermissionAsk` from the SDK request happens in the adapter before `handle`, and can throw. The adapter's handler wraps it and denies (fail closed, Decision 3).
- `SdkSession` subscribes to the broker and passes its three events to the session's listeners, mixed with the mapped SDK events; each `on()` listener gets its own broker subscription, removed with it. `toCardData(opened)` in `core/permissions/card.ts` turns an `opened` event into `PermissionCardData` (display fields, arguments formatted), so the adapter does no formatting. The SDK's own `permission.requested` and `permission.completed` stay `activity`.
- `PermissionCardData`: `requestKind` (`url | mcp | custom-tool | hook | other`), `toolName`, `toolTitle?`, `mcpServer?`, `readOnlyHint?`, `mainArg?`, `argsText?` (`JSON.stringify(args, null, 2)`, unredacted: shown to the user, never logged), `reason?`.
- **No `agentId` from the CLI.** Permission requests carry no agent id (fixtures, task 1.3), so `permission-request` has `agentId` only if a future request supplies one. A sub-agent's card is placed by its `toolCallId` (Decision 8, Reducer).

**Turn events** (`src/core/turn/events.ts`):

- `{ type: 'permission-request'; requestId; toolCallId?; agentId?; card: PermissionCardData; sessionScope?: { label } }`, where `PermissionCardData` is the display part of `PermissionAsk`, with the arguments already formatted.
- `{ type: 'permission-resolved'; requestId; toolCallId?; outcome: 'allowed-once' | 'allowed-session' | 'denied-user' | 'denied-stopped' | 'denied-closed' | 'denied-left' | 'denied-error'; comment?; scopeLabel? }`

- `{ type: 'permission-covered'; requestId; toolCallId?; card: PermissionCardData; scopeLabel }`, for a call a session approval covers. `card` comes from `toCardData` like a request's.

Calls allowed by a rule emit no event. A call a session approval covers emits `permission-covered`: no card, one line (Decision 8). Before this, covered calls showed nothing in the chat and only the log named the approval (found in 6.2).

### 7. Turn rules

- **Inactivity pause.** `runTurn` keeps the open requests by `requestId` from the two events, so a `permission-resolved` without a request changes nothing. While one is open, the inactivity timer is cleared, and other events do not re-arm it. When it drops to zero, the timer is armed with the full 5 minutes. No upper limit applies while a card waits: P7 shows the CLI waits too, and the user can always click Stop.
- **Cancel.** `onAbort` calls `session.denyOpenPermissions('cancelled')` before `session.abort()`. The CLI gets the rejection first, then the abort. It sends no end event for the call before the abort (manual checks 6.8 and 6.13, CLI 1.0.117), so the transcript's `finish()` marks the call stopped and the reply cancelled, as spec "Cancel while a tool runs" says. The card shows the denial. The denial runs before the turn stops passing events on, so the broker's `permission-resolved` events still reach `onEvent` and the card shows how the turn ended (Decision 8).
- **Turn ends otherwise.**
  - An `error` event denies open requests at once (`turn-ended`), because the CLI may wait for the answer before it sends `idle`.
  - `finish` (idle, a rejected send, the runtime lost) always calls `denyOpenPermissions('turn-ended')`; with nothing open it does nothing.
  - A `permission-request` that arrives while the turn is ending is denied at once and not passed on.
  - `permission-covered` opens nothing: it does not pause the inactivity timer and needs no denial. The covered call is already allowed when the event is emitted.
  - Inactivity can't end a turn while a card is open.
- **Close and leave.** Dropping a session drops its session approvals.
  - `ChatSessionManager.closeAll()` and `closeSession()` deny before `disconnect()`.
  - `closeAll` denies every session before it awaits any disconnect. Reconnect (`resetSessions`) calls it, cancels the turn, then awaits it: deny `closed` → abort → disconnect. Closing the view awaits it, then cancels the turn.
  - A new conversation calls `denyOpenPermissions(previous, 'left')`, cancels the turn, then `closeSession(previous, 'left')`. The previous conversation's session no longer stays open until the view closes (the UI has no way back to an old conversation).
  - A model change closes the session with `closed`.
  - A lost runtime (`forgetAllSessions`) denies nothing itself; the turn's `finish` does.
- **Several cards.** Each request is keyed by its `requestId`, so answers never cross. Parallel calls (P4) open several cards.
- **Escape.** In the chat input, Escape cancels the turn, and so denies every card. With the focus inside a card, Escape denies that card only, and the event does not reach the chat input's handler.

### 8. The transcript item and the card

**Item** (`items.ts`), replacing the reserved shape:

```ts
interface PermissionItem {
  kind: 'permission';
  id: string;                 // the request id
  toolCallId?: string;
  state: 'open' | 'allowed-once' | 'allowed-session' | 'allowed-by-session' | 'denied-user' | 'denied-stopped' | 'denied-closed' | 'denied-left' | 'denied-error';
  requestKind: 'url' | 'mcp' | 'custom-tool' | 'hook' | 'other';
  toolName: string; toolTitle?: string; mcpServer?: string; readOnlyHint?: boolean;
  mainArg?: string; argsText?: string; reason?: string;
  sessionScopeLabel?: string; // e.g. "example.com", "get_time on time", "sub-agents"; absent = no session option
  comment?: string;
  openedAt: number; resolvedAt?: number;
}
```

**Reducer.**

- `permission-request` inserts the item right after the tool item with the same `toolCallId`, in the list the tool item is in (the main list or its sub-agent's), found by `toolCallId` across all lists. Without a tool item, the card goes at the end of the list for `agentId` (main if absent; the CLI sends none today, Decision 6).
- `permission-resolved` sets the state, the comment and `resolvedAt`.
- `permission-covered` inserts an item in state `allowed-by-session`, placed like a request, with `sessionScopeLabel` from the event's `scopeLabel` and `resolvedAt = openedAt`. It is resolved from the start, so it joins a fold run, and it is saved like an answered card (the state is saved; no settings version change).
- A `permission-resolved` without a request is an anomaly, logged by the caller as chat-session does today.

**Fold.** The fold of consecutive MCP calls treats a resolved permission item as part of the call before it, so a run of the same MCP tool still folds. An open card ends a run, so it stays visible.

**Saved form.**

- Only `id`, `toolCallId`, `state`, `requestKind`, `toolName`, `toolTitle`, `mcpServer`, `sessionScopeLabel`, `comment` (cut to 200 characters) and the times are saved. No arguments, no reason.
- An item saved while `open` (a save during a turn) loads as `denied-closed`.
- No settings version change: the item kind is already in the union, and older versions keep unknown items (ADR 0019).

**Card layout** (a row on the reply's line, ADR 0020; the marker is the attention colour while open):

```
●  Allow web_fetch?                       [github-mcp-server] [read-only (server says)]
   https://example.com                     ← main argument, monospace, wraps
   "Fetch the page title"                  ← the agent's reason, muted, when sent
   ▸ Arguments                             ← all arguments, collapsed JSON
   (diff slot: empty in this change; the vault write change fills it)
   [ Comment for Copilot (optional)              ]
   [Allow once]  [Allow for this session · example.com]  [Deny]
```

- Allow once is the call to action (`mod-cta`, ADR 0020 Consequences). The other two are plain buttons. The session button appears only when the item has a `sessionScopeLabel`.
- **The diff slot.** The renderer builds the card from sections: header, main argument, reason, arguments, a detail section, comment, buttons. The detail section is empty for every kind in this change, so the vault write change adds its diff there without reshaping the card.
- **Keyboard.**
  - The card is focusable (`tabindex=0`). It takes the focus when it opens only if the chat input is not focused or is empty.
  - With the focus in the card, but not in the comment field: Enter allows once, Escape denies.
  - In the comment field, Enter denies with the comment and Escape clears the field.
  - Buttons have accessible names.
- **One line after the answer:** marker plus text, for example:
  - "Allowed once: web_fetch https://example.com"
  - "Allowed for this session (example.com): web_fetch"
  - "Allowed by session approval (example.com): web_fetch" (a covered call, never a card)
  - "Denied by you: web_fetch: “use the note instead”"
  - "Denied: the turn was stopped (web_fetch)"
  - "Denied: the chat was closed (web_fetch)"
  - "Denied: you left the conversation (web_fetch)"
  - "Denied: the card could not be shown (web_fetch)"

  The tool shown is the title when there is one, else the name; the main argument is not saved, so a reloaded "Allowed once" line names the tool only. The marker shows allowed (check) or denied (ban); a render failure shows the failed marker.
- **Answers reach the session** through `RenderContext.permissions` (`PermissionHost`: `answer`, `chatInputBusy`, the `tool-permissions` log). The chat view sends them to `ChatSessionManager.answerPermission(threadId, …)` for the thread of the running turn; after the turn ends an answer is dropped. A card answers once; its buttons are disabled after the first answer.
- **Render failure.** The renderer is wrapped like the other renderers (chat-session, "A part of the transcript that fails to render does not break the chat"). On an exception it logs an error from `tool-permissions`, shows the error line, and calls `answerPermission(id, { type: 'deny', reason: 'render-failed' })` on the next timer tick: the answer emits `permission-resolved` synchronously, which would otherwise update the view while the keyed list is still building it. The `denied-error` line then replaces the error line.

### 9. Libraries, and the diff moved out

**The diff moves to the vault write change.** Built-in write tools are excluded (Decision 2), and this change registers no plugin write tool, so no request here carries a change to show. The requirement, the library and the `build.js` externals move to the change that brings the first real writes. That change also defines how a write rule supplies its before/after text (`describe`). This change keeps the card's detail section (Decision 8) and the rule "writes ask, no session option".

The library choice made while proposing stays recorded for that change:

| Option | Version, licence | Verdict |
|---|---|---|
| `@codemirror/merge` | 6.13.0, MIT | **Picked for the vault write change.** Obsidian already ships CodeMirror 6, and `unifiedMergeView` gives a one-column, read-only diff (`collapseUnchanged`) that fits the chat width. Obsidian Git uses it too. That change adds `@codemirror/language`, `@lezer/common` and `@lezer/highlight` to `external` (Obsidian provides them) and bundles `style-mod`. |
| `diff2html` | 3.4.67, MIT | Rejected: its own CSS, side-by-side is too wide for a sidebar, no Markdown highlighting. |
| `src/inlineDiffView.ts` | in repo | Rejected: bound to an open editor. |
| `diff` | 9.0.0, BSD-3 | Not needed: no UI, and the merge view computes its own diff. |
| `@codemirror/lang-markdown` | 6.5.3, MIT | Not planned: it pulls in `lang-html` and `@codemirror/autocomplete`. The diff will be plain text (known gap). |
| a policy library | — | None. The policy is a table and a function. |

**This change adds no dependency and does not touch `build.js`.**

### 10. Log points

Source `tool-permissions` (new, ADR 0015).

| Level | Where | What | Redaction |
|---|---|---|---|
| info | broker | Each decision: kind (`url`, `mcp`, `hook`, …), tool name, MCP server, outcome and who decided (`user`, `session approval`, `rule`, `hook`, or `plugin` for denials on the user's behalf and a failed decision), wait time in ms. Format: `Decision: <kind> <tool>[ [server]] → <outcome> after <n> ms`, with the outcomes `allowed once by user`, `allowed for session by user`, `denied by user`, `allowed by session approval`, `allowed by rule`, `denied by rule (<reason>)` and `denied by plugin (<reason>)`. Example: `Decision: url web_fetch → denied by user after 4012 ms`. A call covered by a session approval gets its own line. Hook decisions (`noteHookDecision`) have no wait time: `Decision: hook sql → allowed by hook`. They stay at info, so every `sql` call writes a line; moving hook allows to debug is left for later if that proves noisy. | No arguments, URL, comment or diff |
| debug | broker | The request's arguments, redacted (structural and text patterns) before they are cut to 500 characters, so a token cut short cannot slip past the patterns | broker and logger redaction (ADR 0015) |
| debug | adapter | The tool filter applied when a session is created: `Tool filter (<kind> session): [<list>]` | — |
| debug | adapter | Each hook decision: `Hook: <tool> → ask \| allow \| none`. `ask` for `task` then shows up as a broker decision for the `hook` request. | — |
| debug | adapter (node) | CLI-saved approvals not found: the file does not exist, could not be read (with the error code), is not valid JSON, or has no entry for the working directory | path only |
| warn | broker | A request of an unknown kind: denied (`rawKind` named) | — |
| warn | broker | A request for an excluded tool (`shell`, `read`, `write`, …): should not happen with the filter | — |
| warn | broker | A card answered after its turn ended (the request is no longer open) | — |
| warn | adapter (node) | At CLI start: the number of approvals the standalone CLI saved for the plugin's working directory, which apply without a card (Decision 11). Their contents are not logged. | count and path only |
| error | broker, adapter | The policy, the handler or the hook threw: denied, fail closed. Adapter lines: `Handling a permission request failed, denied (kind <kind>)`, `The pre-tool hook failed for <tool>` | error passed as a detail |
| error | renderer | The card failed to render: denied, the transcript keeps working | error passed as a detail |

"Diff size in lines" from the task's debug list goes with the diff to the vault write change.

### 11. Approvals saved in the standalone CLI

P6 shows that a location approval saved by the standalone CLI for the plugin's working directory applies without a card. The plugin does not write such approvals, and nobody normally runs `copilot` in that folder.

- At each CLI start, `adapters/node/cli-approvals.ts` reads `<COPILOT_HOME or ~/.copilot>/permissions-config.json`.
- When `locations` has an entry for the working directory, the plugin logs a warn with the path and the number of approvals in it.
- A missing or unreadable file, invalid JSON and a file without an entry are logged at debug.
- It runs from `NodeCliLauncher.prepare()` after the working directory is created, so at each CLI start, and never fails the launch.
- `COPILOT_HOME` is read from the CLI's own environment (the one it is launched with) and used only when absolute; else `<home>/.copilot`.
- The entry must match the working directory exactly (P6), ignoring a trailing separator, and case-insensitively on Windows. The count is the length of its `tool_approvals`.
- The warn names the count, the working directory and the file, and tells the user to remove that entry to be asked again.
- The plugin does not edit the file: it is the user's configuration (ADR 0010).

*Possible fix, not in this change:* a working directory per session (a fresh folder each time), so no location can match. It changes ADR 0009's working-directory decision, so it is left to a later change if the warn is ever seen (known gaps).

## Risks / Trade-offs

- **The CLI renames or adds built-ins** → the allowlist hides new tools by default. The integration test lists the offered tools and fails on a difference, and AGENTS.md adds the re-check to the CLI update pitfall.
- **The hook is the only thing that makes `task` ask** → the integration test checks that `task` raises a `hook` request. If a CLI update stops calling the hook, the test fails, and the fallback is to drop `builtin:task` from the allowlist.
- **One round trip per covered call** (session approvals in core) → measured by the probes at 1–4 ms per request. That's negligible against a tool call.
- **A card waits forever** → by design (P7). The status line still shows the turn running, and Stop always works.
- **Focus stealing** → the card takes the focus only when the chat input is not focused or is empty.

## Migration Plan

- **Interim state between task groups.** From group 3 on, chat sessions decide requests with the broker, but until group 5 lands, nothing shows a card or answers it. In group 3 a request that asked stayed open, and the turn ended as `inactive` after 5 minutes with the request still open (the CLI waits forever, P7). Since group 4 the inactivity limit pauses while a request is open, so the turn waits until the user clicks Stop, which denies the request. The branch is not released between groups.

- No settings migration (Decision 8, Saved form).
- Existing conversations keep working. Their sessions are new after a reload anyway, and session approvals are never saved.
- **Rollback:** restore `denyAllTools` in `sessionConfig` and drop the filter. Older versions ignore saved permission items in replies, as they do any unknown item (ADR 0019).
