# 0024. Agents, skills and instructions reach the CLI as data, never as vault paths

- Status: Accepted
- Date: 2026-12-02
- Capabilities: vault-tools, chat-session, tool-permissions; later custom-agents and the changes that pass instructions and skills from notes

## Context

The CLI can load agents, skills and instructions from directories (`*.directories` session options, its own config folders). The product wants agents, skills and instructions that the user writes as notes (product-spec FR-8, custom-agents). Pointing the CLI at vault folders would give the CLI file access to the vault, around the vault tools, their scope and their logging (ADR 0022), and around the chat filter that keeps file built-ins away (ADR 0021). SDK 2.0.4 lets the host pass agents inline (`agents.definitions`) and hide built-ins (`agents.excludedBuiltinAgents`). Probes on 2026-12-02 (CLI 1.0.117, the `notes-explorer-agent` change's design.md, P1–P3) showed that an inline agent is listed and picked like a built-in. They also showed that the session's tool filter (`availableTools`) also limits the tools an inline agent names. The CLI still reports the authored list in `agent.list` and `subagent.selected`.

## Decision

- **As data.** Agents, skills and instructions defined by the plugin or by the user reach the CLI as data that the plugin read and built: inline agent definitions, text in the session config. Core describes them as plain types on `SessionOptions` (`AgentDefinition`, `hiddenBuiltinAgents`); only the SDK adapter maps them (ADR 0011).
- **No vault paths.** The plugin never passes the CLI a vault path or a folder inside the vault for agents, skills, instructions or anything else (no `*.directories` into the vault, no working directory in the vault; ADR 0009). Notes reach agents only through the vault tools.
- **Tool ceiling.** An agent's tool list never offers more than the chat filter. Today the CLI enforces this: the session's `availableTools` limits every agent. An integration test (`tests-integration/tool-permissions.test.cjs`) re-checks it after every CLI update. If a CLI ever lets an agent's list widen the filter, the plugin filters each agent's tool list against the filter before the session is created and logs each dropped name at warn, until the CLI enforces it again.
- **No "all tools".** An agent always has an explicit tool list. The plugin never passes `null` or leaves it out, because the SDK would read that as all tools.
- **Hidden built-ins.** A built-in sub-agent that has no usable tool in chat is hidden in every chat session (today `explore`). A built-in a newer CLI adds is reviewed with the tool allowlist after each CLI update.
- **Approval unchanged.** Starting any sub-agent, built-in or defined by the plugin or the user, goes through the `task` hook and its card (ADR 0021).

## Alternatives considered

- Let the CLI read agent, skill or instruction files from a vault folder: simplest for the CLI, but it gives the CLI file access to the vault outside the vault tools' scope, rules and logs, and its file reads skip the plugin's permission policy.
- A plugin-side filter of agent tool lists only, without relying on the CLI: needs tool names known to the plugin (built-ins, MCP tools that appear later). The CLI filter already covers this, and the test catches a regression. The filter stays the fallback.
- `includedBuiltinAgents` as an allowlist of built-ins: safer against new built-ins, but it would also hide `general-purpose`, which chat uses for writing sub-agents. Revisit when a change reviews the built-ins.

## Consequences

- Later changes (instructions from a note, skills, user agents) reuse `SessionOptions` and this rule. They read notes through the vault port and pass text.
- Every CLI update re-checks the tool ceiling and the list of built-ins next to `CHAT_AVAILABLE_TOOLS`.
- Logs and tests never take `agent.list` or `subagent.selected` tool lists as effective.
