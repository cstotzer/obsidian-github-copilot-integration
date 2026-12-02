# Proposal

## Why

In chat, the main agent often hands note reading to the CLI's built-in `explore` sub-agent, and that sub-agent then calls no tool at all (`docs/known-gaps.md`, the `explore` row). `explore` has a fixed tool list in the CLI package (`grep`, `glob`, `view`, `bash`, `lsp`, GitHub MCP tools). The chat filter offers none of those tools, and the list names no plugin tools. SDK 2.0.4 lets the host define sub-agents inline (`agents.definitions`) and hide built-in ones (`agents.excludedBuiltinAgents`). The probes for this change (design.md, P1–P3; CLI 1.0.117) show three things: an inline agent is listed, the main agent picks it on its own for a note question, and the session's tool filter also limits the inline agent's tool list.

This change is also the first step towards agents, skills and instructions that the user writes as notes. Those later changes pass their content to the CLI as data from the plugin, through the port and the rule this change sets up. The CLI never gets file access to the vault.

## What Changes

- **Port:** `SessionOptions` gets plugin-defined sub-agents as plain core data (name, display name, description, prompt, tool names) and a list of built-in sub-agents to hide. The SDK adapter maps them to `agents.definitions` (with `infer: true`, no `model`) and `agents.excludedBuiltinAgents`. The type is general, so later changes can pass user agents through the same field.
- **Notes Explorer:** chat sessions with "Vault tools in chat" on get one sub-agent, `notes-explorer` ("Notes Explorer"). Its tools are the read-only vault tools only (`vault_read_note`, `vault_list_folder`, `vault_search_notes`). It has a short prompt (find and read notes, answer with what it found, link notes as wikilinks) and a description that makes the main agent pick it for questions about notes. It inherits the chat's model.
- **`explore` hidden:** every chat session hides the built-in `explore`, with vault tools on or off, because it has no usable tool in chat either way. Action and inline-edit sessions are unchanged: no tools, no sub-agents passed.
- **Rule for later changes (ADR 0024):** agents defined by the plugin or the user reach the CLI as data. An agent's tool list never offers more than the chat filter. The CLI enforces this (P3), and an integration test re-checks it after every CLI update. The CLI gets no vault paths for agents, skills or instructions.
- **Logging:** the `chat-session` debug line "Session created" also names the session's sub-agents and the hidden built-ins (names only, never prompts).
- **Integration tests:** the sub-agent read case no longer forces `agent_type "general-purpose"`. A new case checks that a sub-agent started without a named type reads the note through the vault tools. Another new case checks that an agent's tool list cannot widen the chat filter.

Out of scope:

- Agents, skills or instructions from notes (later changes `vault-instructions-note`, `vault-skills`, `vault-agents`).
- An agent picker, agents as `/` commands, selecting an agent for the main conversation.
- A system-message hint about sub-agents. P2 shows that the main agent picks the Notes Explorer without one.
- Write tools for the Notes Explorer. A sub-agent that should write still works as today (for example `general-purpose`).
- Any `*.directories` setting (skills, agents, instructions) pointing into the vault.
- Changes to the tool filter, the permission policy or the `task` approval card.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: new requirement "Note research in sub-agents uses the vault tools" (the Notes Explorer is offered with vault tools on, not with them off; it cannot write; `explore` is not offered; a sub-agent asked about notes reads them through the vault tools).
- `chat-session`: the requirement "A new chat session's system message is logged by kind, not text" also logs the session's sub-agent names and the hidden built-ins.

`tool-permissions` keeps its requirements unchanged. "Built-in shell and file tools are not offered" already covers the sub-agents a chat session starts, and P3 shows that this holds for plugin-defined agents too. The `task` approval card is unchanged (P2).

## Impact

- Code: `src/core/ports/copilot-runtime.ts` (`AgentDefinition`, `SessionOptions.agents`, `SessionOptions.hiddenBuiltinAgents`), `src/core/vault-tools/` (new `notes-explorer.ts`, `VaultTools.agents()`), `src/core/chat-session/session-manager.ts` (an `agents` option, the built-ins to hide, and the log line), `src/adapters/sdk/copilot-runtime.ts` (`sessionConfig` maps `agents`), `src/chatView.ts` (wiring).
- Tests: `tests/sdk-copilot-runtime.test.cjs`, `tests/chat-session-manager.test.cjs`, `tests/vault-tools-service.test.cjs`, `tests-integration/vault-tools.test.cjs`, `tests-integration/tool-permissions.test.cjs`.
- Docs: new `docs/adr/0024-…`, `docs/architecture.md` (the port's new fields and the sub-agent), `docs/known-gaps.md` (the `explore` row becomes fixed), `AGENTS.md` (the CLI-update pitfall also re-checks agent tool lists).
- Settings (`plugin-settings`): none added or changed. The agent follows "Vault tools in chat".
- Log output (`diagnostics-logging`): the existing `chat-session` debug line gets two fields. No new info, warn or error lines.
- Known gaps: fixes the `explore` row in `docs/known-gaps.md`.
- Dependencies: none. This is an SDK feature (`agents.definitions`, SDK 2.0.4).
