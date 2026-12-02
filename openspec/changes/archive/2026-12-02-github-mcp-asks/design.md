# Design

## Context

See proposal.md (Why). Today a chat session's config (`sessionConfig()` in `src/adapters/sdk/copilot-runtime.ts`) sets the tool filter (`CHAT_AVAILABLE_TOOLS`, with `mcp:*`), the pre-tool hook, inline agents and the permission handler. It sets no `policy`. The handler maps each `mcp` request to a core `PermissionAsk` (`toAsk()` in `src/adapters/sdk/permissions.ts`: `serverName`, `toolTitle`, the raw tool name from `promptRequest`, `readOnly`, the first string argument). The core broker (`src/core/permissions/`) asks with a session option per server and tool, and answers covered calls with approve-once (ADR 0021). Nothing in `src/` reads `managedApprovalRequired` or `managedSettingsEnabled`.

SDK 2.0.4 types (`node_modules/@microsoft/copilot-sdk/dist/types.d.ts`):

- `SessionPolicyOptions.managedSettings?: ManagedSettings`, with `ManagedSettings.permissions?: ManagedSettingsPermissions` (`ask`, `deny`, `allow`, `limitTo`, two mode switches). The CLI validates the rules at session creation and rejects malformed ones. The policy is startup-only and not persisted: it must be sent again on resume, and leaving it out on resume clears it.
- The SDK sets `managedSettingsEnabled` on the handler's invocation when `policy.managedSettings` is present. Only the SDK's own `approveAll` reads it, and the plugin does not use `approveAll`.
- `PermissionRequest.managedApprovalRequired` marks requests that a managed rule forced to ask.

### Explore run (2026-12-02, signed in, CLI 1.0.117, SDK 2.0.4, the plugin's chat session config)

- Without a policy, the built-in GitHub server's read-only tools run without any permission request: `get_file_contents`, `search_code`, `search_users`, `get_copilot_space`, `list_copilot_spaces`. In `manual` mode the CLI auto-approves read-only requests of its built-in server. A user server's tools still ask, even when they are marked read-only. Write tools such as `issue_write` raise normal `mcp` requests.
- In `notes-explorer-agent` manual check 5.2, the agent read notes from the vault's public GitHub repository this way, with no card.
- With `policy.managedSettings.permissions.ask: ['Mcp(github-mcp-server)']`, those calls raise ordinary `mcp` requests (`serverName: 'github-mcp-server'`, `toolTitle`, `readOnly: true`, `managedApprovalRequired: true`), and the broker shows the normal MCP card. Deny blocks the call, approve-once runs it, and a user server is unaffected. No hook or broker change is needed.
- A malformed rule fails `session.create`. That fails closed, but it breaks chat.
- Also found: the CLI reads the user's `~/.copilot/settings.json` for the GitHub server's toolsets, so the user's own settings can widen the GitHub tools offered in plugin chat sessions (`mcp:*` lets them through). `list_agents`, `read_agent` and `write_agent` run without a request: `write_agent` gives an already-approved sub-agent a new task without a card.

### Probes for this change

Run on 2026-12-02 (macOS, CLI 1.0.117, protocol 4, signed in) with the plugin's own `SdkCopilotRuntime`, chat session config and broker. The policy was added by wrapping `client.createSession`, as `withMcpServer` does in `tests-integration/tool-permissions.test.cjs`. The user server is that file's stdio fixture `itprobe` (`echo_text`, and `clock_now` marked read-only). The GitHub read is `get_file_contents` of `README` in the public repository `octocat/Hello-World`.

**P1, rule scope.**

| Rule | Result |
| --- | --- |
| `'Mcp'` (bare) | Rejected: `session.create` fails with "Invalid managed MCP permission rule: expected Mcp(server[/tool])". A bare family is not a valid rule. |
| `'Mcp(*)'` | Accepted. GitHub read: one `mcp` request (`github-mcp-server`, "Get file or directory contents", `readOnly: true`, `managedApprovalRequired: true`), one card with scope "get_file_contents on github-mcp-server" and main argument `octocat`. Deny: `denied-interactively-by-user`, the tool ended unsuccessfully, and the reply said the read was rejected. User server, allow once: `echo_text` and `clock_now` raised exactly one request and one card each, both approved and run once (the fixture logged `echo_text`, `clock_now`). Their requests now also carry `managedApprovalRequired: true`. |
| `'Mcp(github-mcp-server)'` | Same GitHub result. User server: one request and one card per call, without `managedApprovalRequired`. |
| no rule (baseline) | User server: one request and one card per call, as with either rule. |

A malformed rule, for comparison: `['Mcp(github-mcp-server', 'Nope(x)']` gave a JSON-RPC error `-32603` "Request session.create failed with message: session construction failed: GenericFailure, [fetchManagedSettings] Unexpected response format: permissions.ask.0: Invalid rule format: … permissions.ask.1: Unsupported managed permission rule family 'Nope'; expected Bash, Shell, PowerShell, Read, Edit, Write, Domain, Mcp, or CustomTool".

Result: the bare rule does not exist. `Mcp(*)` is the CLI's form for "every MCP server". It behaves like the named rule for GitHub, and a user server still asks exactly once, not twice.

**P2, sub-agents.** Answered by Christoph's follow-up run (2026-12-02 10:00), not re-probed. Without a rule, a sync sub-agent's `get_file_contents` ran without a request. With `Mcp(github-mcp-server)` it raised a normal `mcp` request and waited, both in a sync sub-agent (`task`) and in a background sub-agent's follow-up sent by `write_agent`. The broker showed the normal card each time. The pre-tool hook also fires for sub-agent tool calls. The integration cases in task 3.2 re-check this with the chosen rule, `Mcp(*)`.

**P3, session approval.** Rule `Mcp(*)`, every card answered with "Allow for this session". First GitHub read: one request, one card, approved, the tool ran. Second turn, the same tool: a second `mcp` request (`managedApprovalRequired: true`) reached the plugin's handler. The broker answered approve-once by session approval, the CLI reported `approved`, the session emitted one `permission-covered` event, and the tool ran (the reply gave the README's length). No second card. `managedApprovalRequired` does not stop a session approval held in the plugin, and the CLI accepts an approve-once that is not attributed to the user.

## Goals / Non-Goals

**Goals:**

- Every MCP call in a chat session reaches the plugin's broker, whichever server it comes from, with the card, session approvals and logging unchanged.
- A CLI update that rejects the rule shows up in the integration tests and, in the field, as a named error in the log.

**Non-Goals:**

- Any change in `src/core/` or `src/ui/`. The broker, the card and the transcript already handle `mcp` requests.
- Using the other managed-settings fields (`deny`, `allow`, `limitTo`, the mode switches) or `github.fetchManagedSettings`.

## Decisions

### 1. The rule is `Mcp(*)`, not the named GitHub rule

P1 shows that a bare `Mcp` is rejected and that `Mcp(*)` behaves like `Mcp(github-mcp-server)` for GitHub reads, while user servers still ask exactly once. `Mcp(*)` matches ADR 0021's "every MCP call asks" literally. It also covers a built-in server that a later CLI adds, which the named rule would miss until a change adds it.

Alternatives:

- `Mcp(github-mcp-server)`: narrower, and it leaves user servers' requests exactly as today (no `managedApprovalRequired`). But it depends on the built-in server's name, and every new built-in server would need its own rule.
- `Mcp(github-mcp-server/<tool>)` per tool: exact, but every toolset a CLI or the user's settings add would run without a card until listed.

The cost of `Mcp(*)`: user servers' requests also carry `managedApprovalRequired: true`. The plugin does not read that field, and P1 and P3 show no change in behaviour.

### 2. One constant next to the allowlist, added by `sessionConfig()` for chat only

`src/adapters/sdk/permissions.ts` gets `CHAT_MANAGED_ASK_RULES: readonly string[] = Object.freeze(['Mcp(*)'])`. Its comment says why: the CLI auto-approves read-only tools of its built-in MCP servers in `manual` mode, and the rule turns them into requests; re-check after every CLI update. A helper `managedPolicyFor(kind)` returns `{ managedSettings: { permissions: { ask: [...CHAT_MANAGED_ASK_RULES] } } }` for `chat` and `undefined` for `action`, the same shape as `availableToolsFor(kind)`. `sessionConfig()` spreads `policy` in for chat only. Because `createSession()` and `resumeSession()` both build their config with `sessionConfig()`, the rule is sent again on resume, as the SDK requires.

The rule is an SDK detail (the rule vocabulary belongs to the CLI), so it stays in the SDK adapter. Core and the `SessionOptions` port do not change (ADR 0011). Action and inline-edit sessions get no policy: they have no tools, so there is nothing to ask about, and a policy would only add a way for their creation to fail.

Alternative: put the rule in core as part of `SessionOptions`. It would be a CLI rule string in core, with no second user.

### 3. No change to the card, the broker or the handler

The probed requests have the same shape as any `mcp` request, so `toAsk()` maps them as before and the card shows server, title, main argument and the read-only label. `managedApprovalRequired` is not read. Per the SDK's comment, the field tells hosts that use the CLI's Assisted Permissions whether a human answer is still needed. The plugin does not use them: the broker always decides, and P3 shows that its approve-once by session approval is accepted.

### 4. A rejected rule is logged where the adapter can name it

If `client.createSession()` or `client.resumeSession()` throws, and the message matches the CLI's managed-rule errors (`/managed (MCP )?permission rule|Invalid rule format/i`), the adapter logs an error under `tool-permissions` that names the rules, then rethrows the original error. The chat's existing "Failed to create Copilot session" error (`chat-session`) still follows. Other errors pass through without the extra line. The session is not retried without the rule: that would silently reopen the gap.

### 5. Amend ADR 0021, no new ADR

The decision does not change ADR 0021: every MCP call asks, and session approvals stay in core. Only the mechanism is new. ADR 0021 gets one line under "Defaults per kind": MCP calls of the CLI's built-in servers are made to ask through a session managed-policy rule (`policy.managedSettings.permissions.ask: ['Mcp(*)']`, github-mcp-asks).

### Architecture and libraries

- Folders: `src/adapters/sdk/` only (`permissions.ts`, `copilot-runtime.ts`). No new port, no core or UI change.
- Libraries: none. This is an SDK session option (`policy.managedSettings`, SDK 2.0.4), not a new dependency.
- Platforms: none differ. The policy is session config on the same JSON-RPC connection, over TCP on Windows and stdio on macOS and Linux. The probes ran on macOS only.

### Log points

| Source | Level | When | Text | Redaction |
| --- | --- | --- | --- | --- |
| `tool-permissions` | debug | each chat session config (create and resume), next to the existing "Tool filter" debug line | `Managed ask rules (chat session): [Mcp(*)]` | rules are constants; nothing to redact |
| `tool-permissions` | error | `createSession`/`resumeSession` fails with a managed-rule error | `The Copilot CLI rejected the managed permission rules [Mcp(*)]; the chat session was not created`, with the error as details | the error goes in as details so the logger's redaction sees it; no prompt or arguments are involved |

Unchanged: the broker's info line per decision already names the kind, the tool and the MCP server, and never the arguments. Action sessions log no rules line. No new sources (ADR 0015).

## Risks / Trade-offs

- [A CLI update rejects `Mcp(*)` or changes the rule grammar, so every chat session fails to create] → The integration case "a session with the rule is created" (task 3.1) fails first. The error line names the rules, so a field report points straight at it. AGENTS.md's CLI-update pitfall lists the rule. Failing closed is accepted: a chat that cannot start beats one whose GitHub reads skip the card.
- [A CLI update stops honouring the rule for built-in servers, so they run silently again] → The integration case "a GitHub read raises an `mcp` request" fails.
- [A CLI update makes the managed rule ask twice for user servers (a managed prompt plus a normal one)] → The integration case "a user server's tool asks once" counts requests and cards per call.
- [The GitHub cases depend on the signed-in account and on github.com] → They read a public repository (`octocat/Hello-World`) and skip, as the other cases do, when the CLI is not signed in. A network failure fails the case visibly.
- [The CLI also reads managed policy from MDM or the account. The SDK unions `ask` rules across layers] → The plugin's rule only adds asks. It cannot weaken a stricter enterprise policy.
- [`write_agent` still re-tasks an approved sub-agent without a card] → Out of scope. With the rule, that sub-agent's MCP calls ask (P2). Recorded in known-gaps.

## Migration Plan

None. No stored data or settings change. Rollback is removing the `policy` key.

## Open Questions (resolved)

Answered by Christoph on 2026-12-02, after the proposal:

1. **Rule choice:** `Mcp(*)` is accepted. Decision 1 stands, including its cost: user servers' requests also carry `managedApprovalRequired: true`.
2. **Manual checks:** 5.1 and 5.2 stay "(human)", because they need "Vault tools in chat" turned off and back on.
3. **The `write_agent` case (task 3.4b):** the test prompt tells the model explicitly to send the follow-up with `write_agent`. If no `write_agent` call is seen, the case fails with the message "model did not use write_agent (not a permission failure)".
