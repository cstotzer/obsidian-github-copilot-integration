# Copilot Agents — Product Spec

Last updated 2026-12-01 · Christoph Stotzer

This file is the source of truth for the product's goals, capabilities and build order. Related documents:

| Document | Answers |
| --- | --- |
| `docs/architecture.md` | How the code is built today, and the target architecture |
| `docs/adr/` | Why: decisions that span capabilities |
| `docs/reviews/2026-11-28-codebase-review.md` | State of the inherited code before the baseline |
| `docs/known-gaps.md` | Known gaps: current behaviour that is wrong or missing, and which change fixes it |
| `openspec/specs/` | What the plugin does, one spec per capability |

## Overview

An Obsidian desktop plugin that runs GitHub Copilot agents inside the vault: custom agents, MCP servers and a full set of chat controls, built only on the official GitHub Copilot SDK.

- **Starting point:** a fork of [go2engle's GitHub Copilot Integration](https://github.com/go2engle/obsidian-github-copilot-integration) (ADR 0003). It already uses `@microsoft/copilot-sdk` for streaming chat, saved history, inline edit and an action palette.
- **What this project adds:** custom agents, MCP servers, chat controls (run, cancel, edit, regenerate), approval of tool calls, slash commands in the chat, semantic context from the Smart Connections plugin, and safe writes into the vault.
- **Runtime model:** the SDK is a JSON-RPC client for the Copilot CLI, and the CLI runs the agent loop, the MCP servers and the sub-agents (ADR 0002). The plugin is the UI and configuration layer on top.
- **How to use this doc:** each capability in the breakdown below is one OpenSpec spec (`openspec/specs/<capability>/`) and is built through one or more changes.

## Goals and non-goals

The plugin succeeds when you can work with your own Copilot agents and MCP tools on vault notes as easily as in VS Code Chat.

**Goals**

1. **Copilot-native.** Talk to Copilot only through the official SDK and CLI, using the user's existing Copilot subscription. No undocumented endpoints.
2. **Custom agents.** Agents are defined as files in the vault, selected per chat, and delegated to as sub-agents.
3. **MCP.** Local (stdio) and remote (HTTP/SSE) MCP servers are configured per vault and optionally per agent.
4. **Full chat controls.** Run, cancel, edit and resend, regenerate, copy and insert. Conversations persist and can be switched. Slash commands bring prompts, actions, MCP prompts and agents to the chat input.
5. **Safe by default.** The user approves tool calls, sees a diff before vault writes, and can undo agent edits.
6. **Reuse the foundation.** Keep go2engle's working chat, inline edit and actions, and spend the new work on the capabilities above.
7. **Semantic context.** Agents and prompts use the Smart Connections index in-process, so related notes reach the model without a second embedding model or an extra process.

**Non-goals (for now)**

- Obsidian mobile. The CLI runtime needs a desktop OS.
- Other model providers or bring-your-own-key.
- Inline autocomplete while typing (Pierrad's plugin already covers this).
- A built-in embeddings or RAG index. Retrieval reuses Smart Connections' index, or comes in through MCP servers.
- Multi-user or shared sessions.

## High-level requirements

These are product-level statements. Each one is detailed as requirements and scenarios in the capability spec it points to.

| ID | Requirement | Capability |
| --- | --- | --- |
| FR-1 | The plugin starts, monitors and stops the Copilot CLI runtime and reports when it is missing, outdated or signed out. | runtime-connection |
| FR-2 | The user can send a prompt, see the reply stream in, and cancel a running turn at any time. | chat-session |
| FR-3 | The user can pick the model per conversation. | chat-session |
| FR-4 | The chat shows tool calls, MCP calls and sub-agent activity while they run. | chat-session |
| FR-5 | The user can edit an earlier prompt and resend it, regenerate a reply, and copy a reply or insert it into a note. | chat-controls |
| FR-6 | Conversations persist across restarts and can be listed, renamed, switched and deleted. | conversation-history |
| FR-7 | The user can add the active note, the selection or any note (`@note`) to a prompt as context. | vault-context |
| FR-8 | Custom agents are loaded from a vault folder, selectable per conversation, and available for delegation. | custom-agents |
| FR-9 | MCP servers (stdio and HTTP/SSE) are configured per vault, can be enabled or disabled, and show their status. Servers from the user's own Copilot CLI configuration are used too (ADR 0010); when any server fails to start, times out or crashes, the plugin shows which one and why, and the chat turn continues without it. | mcp-servers |
| FR-10 | Every tool call that is not allowed by policy asks the user first (allow once, allow for this session, deny). | tool-permissions |
| FR-11 | The agent can read, search and write vault notes through scoped tools. Writes show a diff and can be undone. | vault-tools |
| FR-12 | Inline edit and the action palette keep working, with built-in and custom actions. | editor-actions |
| FR-13 | When Smart Connections is installed, agents get semantic search and related-note tools backed by its index, and prompts can carry related notes as removable context chips. Without it, the plugin works and says why the tools are missing. The integration is configured in the plugin settings (see the settings table below). | semantic-context |
| FR-14 | The plugin writes diagnostic logs to a file. The settings tab offers two options: the log-file path and the log level (error, warn, info, debug). The default level is info, and changes apply without restarting Obsidian. Logs never contain tokens or credentials. | diagnostics-logging |
| FR-15 | Settings persist across restarts, start from defaults, are validated, and carry over when a new version renames or removes an option. A changed setting takes effect without a restart. The settings tab has one section per capability and hides sections that don't apply. | plugin-settings |
| FR-16 | Typing `/` in the chat input opens a filterable menu of commands: built-in commands (for example new conversation, change model, help), prompt files from a vault folder, editor actions, and from M2 MCP prompts and agents. A command that triggers tools still goes through tool approval. | chat-commands |

**Planned plugin settings**

New settings planned so far. Settings that exist today are specified in the capability specs. Defaults marked "proposed" still need a decision.

| Setting | Values | Default | Capability |
| --- | --- | --- | --- |
| Log-file path | file path | OS log folder outside the vault, one file per vault: `<vault>-<id>.log` (ADRs 0008, 0016) | diagnostics-logging |
| Log level | error, warn, info, debug | info | diagnostics-logging |
| Smart Connections integration | on, off | on when Smart Connections is installed (proposed) | semantic-context |
| Semantic tools for agents | on, off | on (proposed) | semantic-context |
| Auto-attach related notes to prompts | on, off | off (proposed) | semantic-context |
| Related notes per prompt | 1 to 20 | 5 (proposed) | semantic-context |
| Minimum similarity | 0 to 1 | 0.5 (proposed) | semantic-context |
| Match level | notes, blocks, both | blocks (proposed) | semantic-context |
| Excluded folders | list of vault folders | none | semantic-context |
| Max size of attached related context | characters | 8,000 (proposed) | semantic-context |

**Non-functional**

- **Platforms:** Obsidian desktop on macOS, Windows and Linux.
- **Versions:** the SDK and CLI versions are pinned and checked at startup. The SDK is in public preview, so upgrades are deliberate changes.
- **Responsiveness:** starting the runtime never blocks Obsidian's startup. The chat view shows the runtime state instead.
- **Secrets:** tokens and MCP credentials are not stored in plain text in plugin data where the OS keychain is available.
- **Testability:** domain logic sits in `src/core` behind ports and runs in unit tests without Obsidian or the CLI (ADR 0011).
- **Licensing:** the fork respects the upstream MIT licence and keeps attribution.

## Capability breakdown

The project splits into 14 capabilities. Each is one OpenSpec spec folder, named as in the first column. Six exist in go2engle's code, fully or partly, and have baseline specs; `chat-controls` has a baseline for its existing Copy and Insert buttons; the rest are new.

| Capability (spec) | Owns | Leaves to others | Depends on | Origin |
| --- | --- | --- | --- | --- |
| `plugin-settings` | Settings storage and defaults, migration when options are renamed or removed, a validation framework with fallback for broken data, change events so settings apply live, the settings tab structure (one section per capability, hidden when not applicable) | The individual options, their meaning and defaults (each capability owns its own section) | none | Inherited (partial), extend |
| `diagnostics-logging` | One logger used by every capability, log levels (error, warn, info, debug, default info), file sink at the configured path, the two logging settings applied live, redaction of tokens and credentials, a clear error when the path is not writable | What each capability logs and when (each owns its own log points) | plugin-settings | New |
| `runtime-connection` | Finding the user-installed CLI (well-known locations, `PATH`, path override; ADR 0006), the CLI's environment (login shell or registry `Path`, denylist, user additions; ADR 0017), `CopilotClient` lifecycle, version check, sign-in status, restart after a crash, the model catalog of the connection | Anything about sessions; choosing a model for a conversation | diagnostics-logging | Inherited, extend |
| `chat-session` | Creating and resuming a session per conversation, send and stream, cancel (`abort()`), choosing the conversation's model from the catalog, showing tool, MCP and sub-agent events | Message-level actions, persistence | runtime-connection | Inherited, extend |
| `chat-controls` | Edit and resend, regenerate, copy, insert into note, delete a message, the rule for what happens to the turns after an edited prompt | Session mechanics | chat-session, conversation-history | Copy and Insert inherited; the rest new |
| `conversation-history` | Saving conversations, listing, switching, renaming, deleting, resuming after a restart, session retention | Rendering | chat-session | Inherited, extend |
| `vault-context` | Active note and selection as context, `@note` mentions, context chips, attachments, size limits | Tools the agent calls itself | chat-session | Inherited (partial), extend |
| `custom-agents` | Agent definition format and folder, validation, agent picker, preselected agent, per-agent tool and MCP scoping, delegation | Running MCP servers | chat-session, mcp-servers | New |
| `mcp-servers` | MCP config file and format, stdio and HTTP/SSE servers, enable and disable, status display, env vars and credentials, failure detection for every server including those from the user's CLI configuration (start error, timeout, crash), surfacing failures without stalling the turn | Approving individual calls | runtime-connection | New |
| `tool-permissions` | Permission hook handling, approval dialog, allow once or for the session, deny, default policy per tool kind, audit of decisions | What the tools do | chat-session | Built in `tool-permissions` (ADR 0021): approval card in the transcript, policy per tool kind, session approvals, decisions logged (`tool-permissions` log; no audit view). The diff for writes moved to the vault write change (`vault-tools`). Persistent approvals and policy settings come later |
| `semantic-context` | One adapter to Smart Connections' Smart Environment (detection, readiness, version check), read-only SDK tools (`semantic_search`, `related_notes`, block retrieval), related notes added to prompts as context chips, dragging notes from the Connections view into chat, fallback when the plugin is absent, the integration settings | Building or updating embeddings (Smart Connections owns the index), writing links | vault-context, tool-permissions | New |
| `vault-tools` | Custom SDK tools to read, search and write notes, folder scoping, diff preview before writes, undo journal | Approval UI | tool-permissions | First slice built (ADRs 0022, 0023): read, list and search (`vault-read-tools`); create and edit with a diff on the approval card (`vault-write-tools`); undo for the current Obsidian run (`vault-undo`); a read-only Notes Explorer sub-agent for note research in chat, with the built-in `explore` hidden (`notes-explorer-agent`, ADR 0024); reads always on; a toggle turns note changes on and off (`vault-write-toggle`). FR-11 met for the first slice. Left for M3: delete, rename, move, frontmatter, attachments, and undo that survives a restart |
| `editor-actions` | Inline edit (append or replace), action palette, built-in and custom actions, separate short-lived sessions for actions, the `actions` and `defaultModel` settings, registering actions as slash commands | Chat UI | runtime-connection, chat-session | Inherited, keep |
| `chat-commands` | The `/` menu in the chat input (autocomplete, filtering, arguments), a command registry in core that other capabilities register into, the built-in commands, loading prompt files from a vault folder, help for commands | What registered commands do (each source owns its commands: `editor-actions` its actions, `mcp-servers` MCP prompts, `custom-agents` agents); tool approval (`tool-permissions`) | chat-session | New |

Settings are split in two: `plugin-settings` owns the shared machinery, and each capability owns its own options and its section of the settings tab. Plugin scaffolding (build, lint, CI, release) is not a capability; it lives in `openspec/config.yaml` context and the repo.

How this is applied in OpenSpec: the inherited behaviour was recorded in two baseline changes; each capability is then built through one or more changes. A change that refactors code covered by baseline requirements first adds tests for the requirements it touches. Large capabilities such as `chat-session` and `custom-agents` will likely take two or three changes.

## Build order

Build in four milestones, with settings and logging first so every later capability can use them. Each ends at a gate you can demo, and M2 is the milestone that delivers the product's purpose.

On 2026-12-01 editing moved forward: chat without editing is too limiting. Right after the chat transcript changes of M1, `tool-permissions` (from M2) and a first slice of `vault-tools` (from M3) come next, so the agent can edit notes with approval early. The milestone names stay to show where each capability belongs; the rest of M1 follows the pulled-forward step.

```mermaid
flowchart LR
  subgraph M0["M0 Baseline — spec what exists"]
    direction TB
    ps[plugin-settings] --- dl[diagnostics-logging] --- rc[runtime-connection] --- cs[chat-session] --- ch[conversation-history] --- ea[editor-actions]
  end
  subgraph M1a["M1 start — chat transcript"]
    direction TB
    ct[chat-session: transcript and layout]
  end
  subgraph E["Edit early — pulled forward from M2 and M3"]
    direction TB
    tp[tool-permissions] --- vt1[vault-tools, first slice]
  end
  subgraph M1["M1 Chat controls — make chat complete"]
    direction TB
    cq[chat-session: queue] --- ch2[conversation-history] --- cc[chat-controls] --- vc[vault-context] --- cm[chat-commands]
  end
  subgraph M2["M2 Agents and MCP — the core new value"]
    direction TB
    ms[mcp-servers] --- ca[custom-agents] --- sc[semantic-context]
  end
  subgraph M3["M3 Vault writes — safe agent edits"]
    direction TB
    vt[vault-tools, the rest]
  end
  M0 -->|"Gate: baseline specs archived, tests green"| M1a
  M1a -->|"Gate: the reply shows tool calls as a timeline"| E
  E -->|"Gate: agent edits a note after approval, with diff and undo"| M1
  M1 -->|"Gate: chat usable for daily notes work"| M2
  M2 -->|"Gate: agent calls an MCP tool after approval"| M3
  M3 -->|"Gate: every agent write to the vault is approved, diffed and undoable"| Done((Done))
```

M1 started with `chat-transcript` and `chat-transcript-layout` (chat-session, ADRs 0019 and 0020). Then the edit-early step:

- **`tool-permissions`** replaces the deny-all policy of ADR 0009 with an approval card in the transcript: allow once, allow for this session, deny. The diff for writes moved to the first slice of `vault-tools`, the change that brings the first write tool. It also unlocks the MCP tools already configured in the user's Copilot CLI (ADR 0010), which is why it comes before any change that lets an agent run tools.
- **`vault-tools`, first slice:** the agent reads, searches and edits notes through plugin tools. Scope is the whole vault except the config folder and `.trash`, with an optional list of allowed folders. Reads run without asking; every write asks with a diff on the approval card; undo lasts for the current Obsidian run. The edit-early gate (agent edits a note after approval, with diff and undo) is met once this slice merges.

The rest of M1 follows: `chat-queue` (chat-session, with prompt recall), then `conversation-history`, `chat-controls`, `vault-context` and `chat-commands`. `chat-commands` builds the registry, built-in commands, prompt files and editor actions; `mcp-servers` and `custom-agents` register MCP prompts and agents as commands in M2. Because `tool-permissions` already exists by then, no agent runs MCP tools without approval. `semantic-context` sits in M2: its tools are read-only, so the permission policy can allow them without asking. M3 completes `vault-tools` with the write tools the first slice leaves out, on the same approval card and undo journal.

## Getting started

Steps 1 to 6 are done, which closes M0 (`runtime-connection` 4b ended with `runtime-crash-recovery`). M1 started with `chat-transcript` (chat-session, FR-4: the reply as a timeline of tool calls, sub-agents, reasoning and notes; ADR 0019) and `chat-transcript-layout` (one column on a line of markers, Copy and Insert as icon buttons; ADR 0020), both merged. The edit-early step (see Build order) started with `tool-permissions` (ADR 0021), merged as PR #11: approval cards replace the deny-all policy of ADR 0009, and MCP tools are usable. The first slice of `vault-tools` (`vault-read-tools`, `vault-write-tools`, `vault-undo`; ADRs 0022, 0023) is built on `feat/vault-tools`, with `tool-block-outcomes` and `note-links`. `chat-queue` and `prompt-recall` (chat-session: messages queued during a turn, Up and Down recall earlier prompts) are done; `conversation-history` is next.

- [x] **1. Run the fork as it is.** Dev vault only, build and copy, chat works with the `copilot` CLI, own plugin `id` (`copilot-agents`) and `name` in `manifest.json`, `docs/product-spec.md` committed, `AGENTS.md` and `CLAUDE.md` reviewed.
- [x] **2. Set up OpenSpec.** `openspec init` for GitHub Copilot and Claude Code, a custom profile with the verify workflow, and `openspec/config.yaml` with project context, artifact rules and archive guidance (verify before archiving; only the human accepts warnings).
- [x] **3. Settle the M0 questions.** Decided in ADRs 0006 to 0008: use the user-installed CLI with a path override and a startup version check; sign in through `copilot login`; log outside the vault in the OS log folder, one file per vault, rotated at 5 MB with 3 old files kept, and the CLI's log level follows the plugin's.
- [x] **4. Baseline change.** Done in two changes, both archived: `baseline-settings-runtime-chat` and `baseline-history-context-actions`. Before them, a code review (`docs/reviews/2026-11-28-codebase-review.md`) and three fixes (`restrict-agent-tools`, `fix-turn-timeout-and-cancel`, `fix-settings-overwrite`). Known gaps are listed in each baseline proposal.
- [x] **5. Test harness.** Shared test helpers in `tests/helpers/`, opt-in integration tests against the real CLI (`npm run test:integration`), and manual checks run by agents through the Obsidian CLI. End-to-end tests with wdio-obsidian-service come later (around M1).
- [x] **5b. Enforce the architecture.** Tooling change: ESLint with import rules per folder (ADR 0011), plus a CI workflow running lint, type check, tests and the release build on every push and pull request (review F24).
- [x] **6. First features, smallest first.** `plugin-settings`, then `diagnostics-logging`, then `runtime-connection` (4a: extract the runtime manager; 4b: version, sign-in, crash). This closes M0.

  `plugin-settings` done in two changes: `plugin-settings-store` (one store in core, versions, change events; ADRs 0012, 0013) and `plugin-settings-tab` (one section per capability, both default models, restore and confirmations; ADR 0014). Known gaps are tracked in `docs/known-gaps.md`.

  `runtime-connection` 4a done in two changes: `runtime-manager` (the runtime manager in core with a serialized lifecycle, background start, status and Reconnect, CLI settings that apply without Reconnect) and `cli-environment-and-discovery` (the CLI environment of ADR 0017, discovery per OS with the native binary first, `.cmd` shims with their own quoting). 4b in two changes: `runtime-health-checks` done (protocol and version check after each start with the update command per install kind, sign-in status with "signed out" and "Check again", a lost sign-in detected, a 30 s bound on the start, the override path checked, the WinGet package folder as a known location); `runtime-crash-recovery` done (crash detection with "Stopped unexpectedly", running replies and actions ended at once, up to 3 restarts within 10 minutes, CLI stderr in the log, CLIs left behind by an earlier instance ended only on two proofs; ADR 0018).

  `diagnostics-logging` done in one change: one logger with named sources and redaction, a rotating log file on `rotating-file-stream` outside the vault, the Diagnostics settings section, and the CLI log level at each start (ADRs 0015, 0016).

## Open questions and risks

The answers change the scope of several specs, so settle them before writing the specs they affect.

**Open questions**

- [ ] Edit and resend: start a new session and replay the history up to the edited prompt, or fork a saved transcript? First check what the current SDK supports. Affects `chat-controls`.
- [ ] Agent and prompt file formats: reuse Copilot's `.agent.md` and `.prompt.md` (frontmatter plus prompt) so the same agents and prompts work in VS Code? Decide both together. Affects `custom-agents` and `chat-commands`.
- [ ] MCP config: its own JSON file in the vault, or the VS Code `mcp.json` format so servers can be shared? Affects `mcp-servers`.
- [ ] Which parts of the user's Copilot CLI configuration besides MCP servers (agents, instructions, skills) reach plugin sessions (ADR 0010)? Affects `custom-agents`.
- [ ] Slash commands, plugin or CLI: the plugin interprets every `/` itself (recommended), or passes some commands on to the Copilot CLI's own slash commands? First check what the SDK exposes. Affects `chat-commands`.
- [ ] `/` versus `@`: `/` for doing (commands) and `@` for referring (notes, possibly agents)? Decide before `vault-context` builds `@note` mentions. Affects `chat-commands`, `vault-context`, `custom-agents`.
- [ ] MCP prompts: does the SDK pass a server's prompts (`prompts/list`) through to the plugin? Check before the `mcp-servers` change; without it, MCP prompts are not slash commands. Affects `mcp-servers`, `chat-commands`.
- [ ] Session retention: resume saved conversations' sessions, or delete them (review F18)? Affects `conversation-history`.
- [ ] Personal use only, or publish to the Obsidian community plugin list? Publishing adds review rules and support work.
- [ ] Which Smart Connections and Smart Environment versions to support first, and how the plugin reaches the Smart Environment instance (it has no documented public API). Affects `semantic-context`.

**Decided**

- Ship the CLI or use the user's: use the user-installed CLI (ADR 0006).
- Sign-in: rely on `copilot login` (ADR 0007).
- Fork or start fresh: fork go2engle's MIT-licensed plugin (ADR 0003).
- Logging details: OS log folder outside the vault, 5 MB × 3 rotation, CLI level follows the plugin (ADR 0008).
- Tools before the approval dialog: deny all, sessions run in a plugin-owned directory (ADR 0009).
- Isolation from the user's CLI configuration: none (ADR 0010).
- Architecture: hexagonal-light with `core`, `adapters`, `ui` (ADR 0011).
- Settings: data sections and change events per capability (ADR 0012), settings versions and newer data opened read-only (ADR 0013), settings tab sections and button styles (ADR 0014).

**Risks**

| Risk | Mitigation |
| --- | --- |
| The SDK is in public preview, so its API and events may change | Pin versions, wrap the SDK in one adapter (ADR 0011), keep upgrades as explicit changes |
| Upstream code is vibe coded and may not be structured for extension | Baseline specs first, tests for the touched requirements before each refactor |
| Agents with write tools can damage notes | Deny all tools until approval exists (ADR 0009), then approval by default, scoped folders, diff preview and an undo journal (`tool-permissions`, `vault-tools`) |
| Obsidian's Electron cannot run as Node, so the CLI must be a separate binary | Handled in `runtime-connection`, with clear errors per OS |
| User-configured MCP servers fail in the plugin's restricted environment (ADR 0010, review F10) | Environment policy in `runtime-connection` (ADR 0017, built in `cli-environment-and-discovery`); failure detection in `mcp-servers` |
