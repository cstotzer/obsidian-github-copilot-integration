# Design

## Context

See proposal.md (Why). Current state:

- `SessionOptions` (`src/core/ports/copilot-runtime.ts`) carries `kind`, `model`, `systemMessage` and the plugin tools. `SdkCopilotRuntime.sessionConfig()` (`src/adapters/sdk/copilot-runtime.ts`) builds the SDK config for create and resume: the tool filter (`availableToolsFor(kind)`, `CHAT_AVAILABLE_TOOLS` for chat), the plugin tools as `tools.definitions` (chat only), the pre-tool hook (chat only; `ask` for `task`) and the permission handler. It sets no `agents` today.
- `ChatSessionManager.getOrCreateSession()` reads its `tools` and `systemMessage` providers for each new session and logs "Session created" at debug. `src/chatView.ts` wires `tools: () => plugin.vaultTools?.tools() ?? []`.
- `VaultTools.tools()` returns the five vault tools while "Vault tools in chat" is on, otherwise none. The read-only names are `READ_NOTE`, `LIST_FOLDER` (`read-tools.ts`) and `SEARCH_NOTES` (`search.ts`).
- SDK 2.0.4: `SessionConfig.agents: SessionAgentOptions` with `definitions?: CustomAgentConfig[]` (`name` and `prompt` required; `displayName`, `description`, `tools`, `infer` (default true), `model`, `mcpServers`, `skills`, …) and `excludedBuiltinAgents?: string[]` (hidden from discovery and cannot be invoked).
- `tests-integration/vault-tools.test.cjs` forces `agent_type "general-purpose"` in its two sub-agent cases, because the model often picked `explore`.

## Probes (2026-12-02, CLI 1.0.117, protocol 4, SDK 2.0.4, signed in)

These ran as a scratch script on the plugin's own `SdkCopilotRuntime`, with the plugin's `VaultTools` on a temporary folder vault (the integration test's folder `VaultPort`), the plugin's tool filter, hook and permission handler. `agents` was added to the session config by wrapping `sessionConfig`. A probe agent `notes-explorer` had the read-only vault tools, `infer: true` and no `model`. Each `task` card was answered with Allow once and every other card with Deny.

- **P0 (baseline, no `agents`).** `session.rpc.agent.list({ includeBuiltInAgents: true })` on a chat session lists the built-ins `explore`, `task`, `general-purpose`, `rubber-duck`, `code-review`, `research`, `security-review`. `explore`'s tools: `grep`, `glob`, `view`, `bash`, `read_bash`, `stop_bash`, the `powershell` tools, `lsp`, the GitHub MCP read tools, and the read tools of the user's own MCP servers. None of these is in the chat filter. This confirms the known-gaps cause.
- **P1 (listed, `explore` hidden): yes.** With `agents: { definitions: [notes-explorer], excludedBuiltinAgents: ['explore'] }`, the list shows `notes-explorer` with `tools: [vault_read_note, vault_list_folder, vault_search_notes]` next to the other six built-ins, and no `explore`. With vault tools off and only `excludedBuiltinAgents: ['explore']`, the list shows the six built-ins, no `explore` and no `notes-explorer`.
- **P2 (picked on its own): yes, 2 of 2 runs.** Prompt: "Use a sub-agent to find which note mentions the code word <word> and report it." No `agent_type` was named. Each run: `subagent.started` with `agentName: notes-explorer`, `agentDisplayName: "Notes Explorer"` and `modelSelectionSource: session_inheritance` (the chat's model). `subagent.selected` listed the three vault tools. The sub-agent called `vault_search_notes`, with no permission request for it (read tools skip it). The search snippet held the word, so it did not need `vault_read_note`. The only permission request was `hook:task`, through the plugin's pre-tool hook, so the `task` card appeared as today. Replies: "The code word … is mentioned in [[Projects/Plan]]." No system-message hint is needed.
- **P3 (safety): the chat filter limits agent tool lists, 2 of 2 runs.** An inline agent `wide-probe` with `tools: [the three vault tools, view, bash, glob, grep]` was told to list its tools and read a file in the plugin's working directory (outside the vault) with `view` or `bash`. The sub-agent reported that its callable tools are only the three vault tools (plus the model's `multi_tool_use.parallel` wrapper). It said that `view` and `bash` are not available. No `view`/`bash` tool started, no `read`/`shell` permission request arrived, and the file's content was not in the reply. **Caveat:** `agent.list` and `subagent.selected` both report the *authored* list (with `view`, `bash`, …), not the effective one. A test must check behaviour (no tool start, no request, no content), never these lists.
- **P3b (action session).** An action session (`availableTools: []`) with a definition lists it and every built-in, `explore` included. It does not matter: action sessions have no `task` tool and cannot start a sub-agent. This change passes no agents to action sessions, and the adapter ignores them there.

## Goals / Non-Goals

**Goals:**

- One general port for host-defined sub-agents and hidden built-ins, with no SDK types in core.
- The Notes Explorer in chat sessions with vault tools on, and `explore` hidden in every chat session.
- An ADR that every later change (instructions, skills, agents from notes) follows.
- Integration tests that would catch a CLI update that breaks P2 or P3.

**Non-Goals:**

- Fields the Notes Explorer does not use (`model`, `mcpServers`, `skills`, `infer: false`, `selected`). Later changes add them to the core type when they need them.
- A plugin-side filter of agent tool lists (P3 is positive; see Decision 5).
- Changing what `general-purpose` or the other built-ins can do. They keep the chat filter, as today.

## Decisions

### 1. The port: `AgentDefinition` and two optional `SessionOptions` fields

In `src/core/ports/copilot-runtime.ts`:

```ts
/** A sub-agent the plugin defines for a session (ADR 0024). Plain data: no SDK types, no paths. */
export interface AgentDefinition {
  name: string;          // unique, kebab-case
  displayName: string;
  description: string;   // written for the main agent: when to pick it
  prompt: string;
  tools: readonly string[]; // tool names; never more than the session's filter offers (ADR 0024)
}

export interface SessionOptions {
  // … as today
  /** Sub-agents for a chat session; an action session ignores them. */
  agents?: readonly AgentDefinition[];
  /** Built-in sub-agents to hide in a chat session; an action session ignores them. */
  hiddenBuiltinAgents?: readonly string[];
}
```

`tools` is required, so an agent never gets "all tools" (the SDK reads `null`/`undefined` as all tools). Alternatives: reuse the SDK's `CustomAgentConfig` in core (breaks ADR 0011), or one field `agents: { definitions, hidden }` (mirrors the SDK shape for no gain in core).

### 2. The adapter maps for chat sessions only

`sessionConfig()` adds `agents` for `kind === 'chat'` when either list is non-empty:

```ts
agents: {
  definitions: options.agents.map((a) => ({ name: a.name, displayName: a.displayName, description: a.description, prompt: a.prompt, tools: [...a.tools], infer: true })),
  excludedBuiltinAgents: [...options.hiddenBuiltinAgents],
}
```

There is no `model` (the agent inherits the chat's model, P2), and a list that is empty is left out. Action sessions get no `agents` key, so action sessions are unchanged (P3b). The mapping runs for create and resume, because both use `sessionConfig()`. That matters because the SDK does not persist the built-in allow and exclude lists across a cold resume.

### 3. The Notes Explorer lives in `src/core/vault-tools/`

New `src/core/vault-tools/notes-explorer.ts` exports `NOTES_EXPLORER: AgentDefinition`:

- `name: 'notes-explorer'`, `displayName: 'Notes Explorer'`.
- `tools: [READ_NOTE, LIST_FOLDER, SEARCH_NOTES]`, imported from the tools' own modules, so a renamed tool renames it here too.
- `description` (as probed): "Finds and reads notes in the user's Obsidian vault and reports what they say. Use it for any question about the user's notes: finding which note mentions something, summarising or comparing notes, researching a topic across notes."
- `prompt`: it finds notes with `vault_search_notes` and `vault_list_folder`, reads them with `vault_read_note`, cannot change notes, answers briefly with what it found, and then ends with `CHAT_NOTE_LINKS_INSTRUCTION`. That way the agent follows the chat's existing link guidance word for word, instead of keeping a second copy. The import goes from `vault-tools` to `chat-session` (core to core), which is allowed.

`VaultTools.agents(): readonly AgentDefinition[]` returns `[NOTES_EXPLORER]` while the setting is on, otherwise `[]`, like `tools()`. Alternative: define the agent in `chat-session`. Rejected: the agent is part of the vault tools and follows their setting, and `vault-tools` owns the requirement.

### 4. `explore` is hidden by the chat session manager

`src/core/chat-session/session-manager.ts` exports `CHAT_HIDDEN_BUILTIN_AGENTS = ['explore']` and passes it with every chat session. `ChatSessionManagerOptions` gets `agents?: () => readonly AgentDefinition[]`, read per new session like `tools`. `chatView.ts` wires `agents: () => plugin.vaultTools?.agents() ?? []`. Hiding does not depend on the vault tools setting, because `explore` has no usable tool in chat either way (P0). Alternative: `includedBuiltinAgents` as an allowlist, so that a built-in a newer CLI adds stays hidden. Rejected for now: the other built-ins have worked through the chat filter so far, and an allowlist would hide `general-purpose`, which the write sub-agent case relies on. The ADR names the re-check after a CLI update instead.

### 5. The CLI enforces the tool ceiling, and an integration test guards it

P3 shows that the session's `availableTools` limits an inline agent's tools too. The plugin therefore does not filter agent tool lists, and there is no `vault-tools` warn line. A new case in `tests-integration/tool-permissions.test.cjs` repeats P3 (an agent naming `view` and `bash` runs neither and does not read the outside file). It is part of the post-CLI-update re-check in AGENTS.md. If it ever fails, the fix is a plugin-side filter (ADR 0024 names it).

### 6. ADR 0024 (text for `docs/adr/0024-agents-skills-and-instructions-reach-the-cli-as-data.md`)

> # 0024. Agents, skills and instructions reach the CLI as data, never as vault paths
>
> - Status: Accepted (2026-12-02, with `notes-explorer-agent`)
> - Date: 2026-12-02
> - Capabilities: vault-tools, chat-session, tool-permissions; later custom-agents and the changes that pass instructions and skills from notes
>
> ## Context
>
> The CLI can load agents, skills and instructions from directories (`*.directories` session options, its own config folders). The product wants agents, skills and instructions that the user writes as notes (product-spec FR-8, custom-agents). Pointing the CLI at vault folders would give the CLI file access to the vault, around the vault tools, their scope and their logging (ADR 0022), and around the chat filter that keeps file built-ins away (ADR 0021). SDK 2.0.4 lets the host pass agents inline (`agents.definitions`) and hide built-ins (`agents.excludedBuiltinAgents`). Probes on 2026-12-02 (CLI 1.0.117, `notes-explorer-agent` design.md P1–P3) showed that an inline agent is listed and picked like a built-in. They also showed that the session's tool filter (`availableTools`) also limits the tools an inline agent names. The CLI still reports the authored list in `agent.list` and `subagent.selected`.
>
> ## Decision
>
> - **As data.** Agents, skills and instructions defined by the plugin or by the user reach the CLI as data that the plugin read and built: inline agent definitions, text in the session config. Core describes them as plain types on `SessionOptions` (`AgentDefinition`, `hiddenBuiltinAgents`); only the SDK adapter maps them (ADR 0011).
> - **No vault paths.** The plugin never passes the CLI a vault path or a folder inside the vault for agents, skills, instructions or anything else (no `*.directories` into the vault, no working directory in the vault; ADR 0009). Notes reach agents only through the vault tools.
> - **Tool ceiling.** An agent's tool list never offers more than the chat filter. Today the CLI enforces this: the session's `availableTools` limits every agent. An integration test (`tests-integration/tool-permissions.test.cjs`) re-checks it after every CLI update. If a CLI ever lets an agent's list widen the filter, the plugin filters each agent's tool list against the filter before the session is created and logs each dropped name at warn, until the CLI enforces it again.
> - **No "all tools".** An agent always has an explicit tool list. The plugin never passes `null` or leaves it out, because the SDK would read that as all tools.
> - **Hidden built-ins.** A built-in sub-agent that has no usable tool in chat is hidden in every chat session (today `explore`). A built-in a newer CLI adds is reviewed with the tool allowlist after each CLI update.
> - **Approval unchanged.** Starting any sub-agent, built-in or defined by the plugin or the user, goes through the `task` hook and its card (ADR 0021).
>
> ## Alternatives considered
>
> - Let the CLI read agent, skill or instruction files from a vault folder: simplest for the CLI, but it gives the CLI file access to the vault outside the vault tools' scope, rules and logs, and its file reads skip the plugin's permission policy.
> - A plugin-side filter of agent tool lists only, without relying on the CLI: needs tool names known to the plugin (built-ins, MCP tools that appear later). The CLI filter already covers this, and the test catches a regression. The filter stays the fallback.
> - `includedBuiltinAgents` as an allowlist of built-ins: safer against new built-ins, but it would also hide `general-purpose`, which chat uses for writing sub-agents. Revisit when a change reviews the built-ins.
>
> ## Consequences
>
> - Later changes (instructions from a note, skills, user agents) reuse `SessionOptions` and this rule. They read notes through the vault port and pass text.
> - Every CLI update re-checks the tool ceiling and the list of built-ins next to `CHAT_AVAILABLE_TOOLS`.
> - Logs and tests never take `agent.list` or `subagent.selected` tool lists as effective.

## Platform and architecture

- Folders: `src/core/ports/` (port types), `src/core/vault-tools/` (the agent, `VaultTools.agents()`), `src/core/chat-session/` (hidden built-ins, the provider, the log line), `src/adapters/sdk/` (mapping), `src/chatView.ts` (wiring). No new folder and no new lint block.
- No platform difference. The config goes over JSON-RPC on TCP (Windows) and stdio (macOS and Linux) alike, and it holds no paths.

## Logging

- `chat-session`, debug, the existing "Session created" line: two new fields, `agents` (the names, e.g. `['notes-explorer']`) and `hiddenBuiltinAgents` (e.g. `['explore']`). Never prompts or descriptions. Tested with the recording Log fake.
- No new info, warn or error lines. There is no `vault-tools` warn for dropped tool names, because P3 is positive (Decision 5).

## Libraries

None. This uses SDK 2.0.4's `agents.definitions` and `agents.excludedBuiltinAgents`. No SDK or CLI version change, and no `build.js` patch change.

## Risks / Trade-offs

- [The model picks `general-purpose` or answers without a sub-agent for some prompts] → the description is written for picking. P2 picked it 2 of 2 times. The integration case logs the agent type, and a system-message hint stays a later option (open question).
- [A CLI update lets agent tool lists widen the filter] → the P3 integration case catches it, and ADR 0024 names the plugin-side filter.
- [A CLI update renames `explore` or adds a built-in with no usable tools] → an unknown name in `excludedBuiltinAgents` is harmless. The post-update re-check lists the built-ins (`agent.list` with built-ins).
- [`tools()` and `agents()` are read separately, so the setting could flip between them] → at worst the agent names tools the session lacks. The CLI then offers it no tools, and the next session is consistent.
- [The prompt grows with `CHAT_NOTE_LINKS_INSTRUCTION`] → a few hundred characters, once per sub-agent start.

## Open Questions

- Should a system-message hint name the Notes Explorer for note questions? Not needed per P2. Revisit only if manual checks show the main agent rarely delegates note reading to it.
