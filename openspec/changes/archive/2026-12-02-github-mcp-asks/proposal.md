# Proposal

## Why

ADR 0021 and the `tool-permissions` requirement "MCP tools ask first" say every MCP call shows an approval card. The CLI's built-in GitHub MCP server breaks that rule. In `manual` mode, CLI 1.0.117 auto-approves the read-only tools of its built-in server without sending a request: `get_file_contents`, `search_code`, `search_users`, `get_copilot_space` and `list_copilot_spaces`. In manual check 5.2 of `notes-explorer-agent`, the agent read notes from the vault's public GitHub repository this way, with no card and no log line from the broker. A user-configured server's read-only tools still ask, so only the built-in server is affected.

SDK 2.0.4 lets the host give a session a managed permission policy (`policy.managedSettings.permissions.ask`). An `ask` rule for MCP makes these calls raise ordinary `mcp` permission requests, which the existing broker turns into the normal MCP card. The probes for this change (design.md) show this works for the main agent, for sync and background sub-agents, and with "Allow for this session". The broker and the card need no change.

## What Changes

- **Policy rule:** chat sessions get `policy.managedSettings.permissions.ask: ['Mcp(*)']`, an `ask` rule for every MCP server, built-in or configured by the user. The rule lives in one constant, `CHAT_MANAGED_ASK_RULES`, next to `CHAT_AVAILABLE_TOOLS` in `src/adapters/sdk/permissions.ts`, with a comment on why. It is passed on create and on resume. Action and inline-edit sessions are unchanged: they have no tools and get no policy.
- **Card and broker:** unchanged. A GitHub read shows the normal MCP card: server, tool title, main argument, the server's read-only label, and "Allow for this session" for that one tool. The requests carry `managedApprovalRequired: true`, which the plugin does not read. The broker's approve-once for a session approval is accepted (P3).
- **Logging:** one `tool-permissions` debug line at session creation names the managed `ask` rules. If the CLI rejects a managed rule when the session is created, one `tool-permissions` error line names the rules, and the error goes on to the caller unchanged.
- **Tests:** unit tests for the session config (chat on create and resume carries the rule, action does not) and the two log points. New integration cases: a GitHub read raises an `mcp` request and deny blocks it; a user server's tool asks once; a GitHub read in a sync sub-agent and in a background sub-agent's `write_agent` follow-up raises an `mcp` request; a session with the rule is created. The last case guards against a CLI update that rejects the rule format and would break chat.
- **Docs:** ADR 0021 gets one line naming the managed-policy rule as the mechanism. `docs/known-gaps.md` gets three rows (see below). `AGENTS.md`: the CLI-update pitfall also re-checks the managed rule.

Out of scope:

- Hiding the GitHub server (`mcp.disabledServers`).
- MCP server settings (roadmap row `mcp-servers`).
- Changes to the pre-tool hook or to the broker's `hook` mapping.
- Changing how `write_agent` or `read_agent` ask.
- Trusting a server's read-only hint.
- The GitHub toolsets that the user's `~/.copilot/settings.json` adds (recorded as an open gap).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tool-permissions`: "MCP tools ask first" names the CLI's built-in MCP servers (the GitHub server) explicitly, and gains scenarios for a GitHub read's card, a denied GitHub read, "Allow for this session" covering one GitHub tool, a GitHub read in a sub-agent, and a user server's tool asking exactly once.

## Impact

- Code: `src/adapters/sdk/permissions.ts` (`CHAT_MANAGED_ASK_RULES`, `managedPolicyFor(kind)`), `src/adapters/sdk/copilot-runtime.ts` (`sessionConfig()` adds `policy`; `createSession()`/`resumeSession()` log a rejected managed rule). No core change, no new port, no UI change.
- Tests: `tests/sdk-permissions.test.cjs`, `tests/sdk-copilot-runtime.test.cjs`, `tests/model-catalog.test.cjs` (if its exact-config assertions need the new key), `tests-integration/tool-permissions.test.cjs`.
- Docs: `docs/adr/0021-…` (one line), `docs/known-gaps.md`, `AGENTS.md` (CLI-update pitfall). `docs/architecture.md`: one clause in the SDK adapter entry; the structure does not change.
- Settings (`plugin-settings`): none added or changed.
- Log output (`diagnostics-logging`): one new `tool-permissions` debug line per session, and one `tool-permissions` error line when the CLI rejects the rule. No new sources.
- Known gaps (`docs/known-gaps.md`):
  - adds and fixes: the built-in GitHub server's read-only tools run without a card (cause: the CLI auto-approves read-only requests of its built-in server in `manual` mode);
  - adds, open: the user's `~/.copilot/settings.json` can widen the GitHub toolsets offered in plugin chat sessions (ADR 0010's user-config behaviour; `mcp:*` lets them through);
  - adds, open: `write_agent` gives an already-approved sub-agent a new task without a card. With this change, that sub-agent's MCP calls do ask (P2).
- Dependencies: none. This is an SDK session option (`policy.managedSettings`, SDK 2.0.4).
- Platforms: no difference. The policy is session config sent over the same JSON-RPC connection (TCP on Windows, stdio on macOS and Linux).
