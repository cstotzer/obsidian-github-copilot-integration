# 0039. The plugin owns the `/` menu; sources register commands

- Status: Accepted (Christoph, 2026-12-06, gate P of slash-menu)
- Date: 2026-12-07
- Capabilities: chat-commands, chat-session; constrains `slash-cli-commands`, `vault-skills` and every later source of `/` commands (editor actions, agents, MCP prompts)

## Context

FR-16 asks for a `/` menu in the chat. The Copilot CLI has its own slash commands, but the SDK path does not parse them: `session.send({ prompt: '/rename x' })` is an ordinary prompt (research 2026-11-29, finding 1). The CLI's commands are reachable only through explicit, experimental RPCs (`session.rpc.commands.list` and `invoke`, finding 2), and some of them undo the plugin's safety: invoking `/allow-all` switched a deny-all session to allow-all (finding 4, ADR 0009). The CLI lists 35 built-ins today and adds more with each release. The maintainer chose option B on 2026-11-29: the plugin owns `/`, and a curated allowlist of CLI commands comes later. Skills from notes (`vault-skills`) and, in M2, agents and MCP prompts want to appear in the same menu.

## Decision

1. **The plugin interprets every `/`.** Text whose first line starts with `/` and a command name is a command of the plugin's registry, run by the plugin; an unknown name is not sent. Nothing typed reaches the CLI as a command, and the plugin never passes a `/` through to the CLI by default.
2. **A CLI command is reachable only through an allowlisted source.** The CLI source offers only commands on the plugin's own allowlist, and only when the running CLI lists them. A command not on the list never appears, whatever the CLI adds.
3. **Sources register into one registry in core** (`src/core/commands/`), in a fixed order: the plugin's own commands, skills, Copilot CLI (later sources take later places). Each command declares its name, aliases, description, input hint, whether it takes input, whether it can run now and why not, what it does while a reply runs, and how it runs; a run returns a result kind (nothing, a block in the conversation, or a turn). On a name clash the earlier source wins.
4. **The plugin's own commands run in the plugin.** They are not registered with the CLI (no SDK `interaction.commands`).
5. **A command's shown result is a block of the conversation that is never sent to the model**; a result that becomes a turn goes through the normal send path, with tool approval and review as for any message.

## Alternatives considered

- **Plugin only, no CLI commands ever (option A).** Simplest and no experimental API, but loses `/compact`, `/context`, `/usage` and `/env`, which the plugin cannot rebuild well.
- **Pass CLI commands through with a blocklist (option C).** Parity with the terminal, but a new CLI command is exposed before anyone reviews it, and finding 4 shows what one gap costs.
- **Register the plugin's commands with the CLI (`interaction.commands`).** One list in the CLI, but the plugin's own actions would depend on an experimental RPC and a running CLI, and the CLI would route them.

## Consequences

- `slash-cli-commands` adds a source and an allowlist constant (beside `CHAT_AVAILABLE_TOOLS`) and re-checks it after every CLI update; `vault-skills` adds a source. Neither changes the registry's shape.
- A `/` at the start of a message meant as text needs a leading space; a first word that cannot be a command name (a path) is sent as text.
- The menu works without the CLI: only the CLI source depends on it, and it must fail soft.
- Every source's runs are logged under `chat-commands` with the source as a detail (ADR 0015 unchanged).
