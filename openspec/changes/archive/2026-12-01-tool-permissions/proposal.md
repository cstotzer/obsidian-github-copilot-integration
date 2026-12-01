# Proposal

## Why

Every tool request from a plugin session is denied today (ADR 0009). The agent can't fetch a page, call an MCP server the user set up in the Copilot CLI (ADR 0010), or start a sub-agent the user agreed to. Two built-in tools (`task`, `sql`) also run without any request at all (docs/known-gaps.md). The build order puts `tool-permissions` right after the chat transcript: the first slice of `vault-tools` lets the agent edit notes, and that needs an approval step first (FR-10, FR-11).

The probes of 2026-12-01 against CLI 1.0.117 (design.md, Probe results) show what's needed:

- The SDK can hide built-in tools per session.
- A pre-tool hook can turn the start of a sub-agent into a permission request.
- The CLI sends nothing while a request waits, so the plugin must pause its own inactivity timer.

## Decisions

Christoph, 2026-12-01.

1. **What a chat agent gets.**
   - Plugin tools (`custom:*`).
   - The user's MCP tools, asked per call.
   - `web_fetch`, asked.
   - `sql` and `update_todo`, allowed. `update_todo` doesn't exist on CLI 1.0.117, so it is not in the filter; the hook still allows it should it appear.
   - `task` with `read_agent`, `write_agent` and `list_agents`. Starting a sub-agent asks and offers "Allow for this session".

   Every other built-in is excluded from chat sessions.
2. **Plugin-tool reads inside the scope run without asking.** This applies from `vault-tools` on.
3. **Writes always ask and show a diff, with no session option.** The diff itself comes with the first change that brings writes (Out of scope).
4. **Defaults.**
   - Editor actions and inline edit have no tools.
   - No approval is saved beyond the session.
   - The MCP `readOnly` flag only labels the card.
   - The CLI's permission mode stays `manual`, and `/allow-all` stays unreachable.
5. **Session approvals live only in the plugin.** The plugin remembers them per session, in core, and answers each covered call with "approve once", marked as allowed by a session approval, and shows one line in the chat. Nothing is remembered inside the CLI. Every call is decided in one place and logged.
6. **One MCP tool per session approval.** A whole-server option is a wider grant and can come with `mcp-servers`.

## What Changes

- **A permission policy in core** decides each request: allow, deny, or ask the user. It covers built-in, MCP, URL, hook and plugin tools.
  - Plugin tools register a rule. Read tools are allowed; write tools always ask and never offer a session option. So `vault-tools` only adds registrations.
  - A kind the policy doesn't know is denied and logged.
  - If the policy or the handler throws, the request is denied (fail closed).
- **Session approvals in core.** "Allow for this session" records an approval in the plugin for the current session:
  - a URL domain;
  - one MCP tool of one server;
  - a plugin tool other than a write;
  - sub-agent starts.

  Later covered calls are allowed by it, each logged. The approval ends with the session.
- **Tool filter per session kind.**
  - Chat sessions get an allowlist as in Decision 1.
  - Editor-action and inline-edit sessions get no tools. Their deny-all handler stays as a second layer.
- **Sub-agent start asks.** A pre-tool hook turns each start of a sub-agent into a permission request, and it allows the todo database (`sql`, `update_todo`) without asking.
- **An approval card in the transcript.** It fills the `permission` item reserved by ADR 0019 and sits right below its tool call's block.
  - **What it shows:** the tool's title and name, the MCP server, the server's own read-only label, the arguments (command or main argument first) and the agent's stated reason. Its layout keeps a slot for the diff that writes will bring.
  - **Answers:** Allow once, Allow for this session (only when the policy allows it), and Deny with an optional comment that goes to the agent. Enter allows once and Esc denies.
  - **After the answer:** the card shrinks to one line with the outcome. Saved history keeps only that line.
  - Several cards can be open at once.
- **Turn rules.**
  - The 5-minute inactivity limit pauses while a card waits.
  - Stop or Escape in the chat input denies open cards, then cancels the turn.
  - Closing the chat view or starting another conversation denies open cards.
- **Decision log.** Each decision is logged without arguments, under a new source `tool-permissions`. A warning names how many approvals the standalone CLI saved for the plugin's working directory, if any.
- **ADR 0021** (Proposed) supersedes the deny-by-default part of ADR 0009. ADR 0009's working-directory part stays.
- **Code moves:** the deny-all handler leaves `src/sessionPolicy.ts` for `src/core/permissions/` (docs/architecture.md, Migration).

## Capabilities

### New Capabilities

None. `tool-permissions` exists as a baseline spec; this change replaces its interim requirements.

### Modified Capabilities

- `tool-permissions`:
  - REMOVED:
    - Tool requests are denied while no approval dialog exists
    - The model is told why a tool was denied
  - ADDED:
    - A tool call that needs approval shows an approval card
    - The user allows once, allows for the session, or denies
    - A denial tells the agent why
    - An answered card shrinks to one line
    - Several approval cards can be open at once
    - Session approvals end with the session
    - Writes never get a session option
    - Built-in shell and file tools are not offered
    - Starting a sub-agent asks first
    - MCP tools ask first
    - Requests the plugin does not know are denied
    - Nothing is approved without the user or a rule
    - Permission decisions are logged without arguments
- `chat-session`:
  - MODIFIED:
    - A chat turn ends after 5 minutes without activity (paused while a card waits)
    - Cancel stops the chat turn on the CLI (open cards are denied first)
    - Closing the chat view ends its sessions (open cards are denied)
    - A denied tool call shows as denied, with the reason (the scenario no longer assumes deny-all)
  - ADDED:
    - Starting another conversation denies open approval cards
  - Unchanged on purpose: "Chat sessions are told to suggest content, not change files". No chat tool can change files in this change. `vault-tools` changes this requirement when it adds write tools.
- `editor-actions`:
  - MODIFIED:
    - An action runs in its own session (the session is offered no tools, and any tool request is denied)

## Out of scope

- **The diff on the card**, and its library (`@codemirror/merge`) and `build.js` externals. Built-in write tools are excluded, so nothing in this change produces a diff. They move to the vault write change, which brings the first real writes. The card keeps a slot for it.
- Vault tools, folder scope and undo (`vault-tools`).
- Approvals beyond a session ("always allow"), a settings section for rules, and per-vault policy.
- A whole-server MCP session approval (`mcp-servers`).
- MCP server status UI (`mcp-servers`).
- Question cards (`user_input.requested`).
- An audit view. The log is the audit for now.

## Settings and log output

- **Settings (plugin-settings):** none added or changed.
- **Log output (diagnostics-logging):** a new source `tool-permissions` with info, debug, warn and error log points (design.md, Decision 10). `chat-session` keeps its turn lines; its "denied" count now includes calls the user denied.

## Known gaps

- **Fixes:** the tool-permissions row "`sql` and `task` run without a permission request". P3 holds: the hook asks before `task` and allows `sql` on purpose. Status `in progress (tool-permissions)`, set to fixed when the change is archived.
- **Adds:**
  - no approval beyond the session;
  - no policy settings per vault;
  - no audit view;
  - an MCP session approval covers one tool, not a whole server;
  - no Markdown highlighting in the coming write diff;
  - approvals the user saves in the standalone CLI for the plugin's working directory apply to plugin sessions (P6). The possible fix is a working directory per session.

## Impact

- **Code:**
  - `src/core/permissions/` (new): policy, session approvals, request broker, tool rules;
  - `src/core/turn/` (two turn events, the inactivity pause);
  - `src/core/chat/transcript/` (the `permission` item, reducer, fold, saved form);
  - `src/core/ports/` (`SessionOptions.kind`; `CopilotSession` answers and denies open requests);
  - `src/adapters/sdk/` (request mapping, decisions, filter, hook);
  - `src/adapters/node/` (reads the CLI's saved approvals for the warning);
  - `src/ui/chat/renderers/` (the card);
  - `src/core/chat-session/`;
  - `src/main.ts` (action sessions);
  - `src/sessionPolicy.ts` (shrinks);
  - `styles.css`.
- **Dependencies:** none added.
- **Tests:**
  - unit tests for the policy, the session approvals, the broker, the mapping (from recorded fixtures), the reducer, `runTurn` and the log points;
  - `tests-integration/tool-permissions.test.cjs`, rewritten for the filter and the hook.
- **Docs:** `docs/architecture.md`, `docs/known-gaps.md`, `docs/adr/0021-…`, `docs/product-spec.md` (FR-10 wording; the status line in Build order at archive), `AGENTS.md` (a pitfall: the chat allowlist and the hook are re-checked on every CLI update).
