# Design: rename-kinetic-docs

## Context

Step 3 of the Kinetic 0.x launch (after `rename-kinetic-runtime`, PR #64, and `rename-kinetic-css`, PR #67; before the cut-over to `cstotzer/obsidian-kinetic-plugin`). The code already says Kinetic: `manifest.json` has `id: kinetic`, `name: Kinetic`, `minAppVersion: 1.11.4`; every folder the plugin creates is named from `this.manifest.id` (`src/main.ts:424`, `:808`), so the paths below already use `kinetic` at runtime. What still says *Copilot Agents* is documentation.

Survey at `958463e` (`git grep -n -i -E "copilot agents|copilot-agents|obsidian-github-copilot-integration" -- . ':!openspec/changes/archive'`): **29 lines in 12 files** (the brief counted 24; the difference is how the manifest and package descriptions and the README's badge lines were counted, the files are the same): README 11, ADR 0008 4, ADR 0009 3, `docs/architecture.md` 3 (lines 36, 40, 180), ADR 0025 1 (line 25), ADR 0003 1 (stays), `docs/ui-checks.md` 1 (line 25), AGENTS.md 1 (line 70), `manifest.json` 1, `package.json` 1, `openspec/config.yaml` 1 (line 8, generic, stays; its parenthetical is reworded, Gate P item 5), `openspec/specs/vault-tools/spec.md` 1 (line 5, generic, stays; the rest of the sentence is reworded, Gate P item 4). `demo.gif` is referenced only by README line 12. `package.json` has no `repository`, `bugs` or `homepage` field.

No code under `src/` changes; ADR 0011 placement is not touched.

Gate P (2026-12-07, review of `201cbd7`): Christoph answered "Go UPDATE-1" with picks 1 to 6 as recommended. UPDATE-1 records them below (Q1 to Q3, Decision 6, Gate P) together with the review findings F1 to F3.

## Goals / Non-Goals

**Goals:** the README and the plugin description say Kinetic and describe what the plugin does today; the README carries the disclosures the Obsidian developer policies ask for; the repo docs name the `kinetic` folders and id.

**Non-Goals:** behaviour, spec requirements, the user guide, the cut-over, releases, a new screenshot (proposal.md, Out of scope).

## Decisions

Decisions 1 to 8 are **Accepted (Christoph, docs picks 2026-12-07)**: "OK" to the 8 docs picks, 21:50 UTC.

1. **Kind.** An OpenSpec change with no spec delta; `.openspec.yaml` sets `skip_specs: true`. Full flow with both gates, because the README disclosures are public text Christoph reviews. Branch `docs/rename-kinetic-docs`.
2. **Description.** `manifest.json` and `package.json` `description`: "Run GitHub Copilot agents in your vault: chat with your notes, let agents read and edit them, and review each change they make." 127 characters (Obsidian: at most 250, starts with an action, ends with a period, no emoji). No other manifest field, no version bump.
3. **README rewritten short for 0.x** in the order of the outline below.
4. **`demo.gif` removed**, file and reference. A new screenshot is a known gap for later.
5. **Repo links** point at `cstotzer/obsidian-kinetic-plugin` (dead until the cut-over, accepted); the downloads badge queries `kinetic`. The Go2Engle links and ADR 0003's link to the old fork stay; the History line names the old repo on purpose.
6. **Other docs.** AGENTS.md: Project line names Kinetic (id `kinetic`), reload line `id=kinetic`. `docs/ui-checks.md:25`: `kinetic`. `docs/architecture.md:36` and `:180`: `kinetic` paths; `:40` names the local-storage key `copilot-agents-open-reviews`, which the code already calls `kinetic-open-reviews` (`src/adapters/obsidian/review-count.ts:9`), so it changes too. ADRs 0008 and 0009: one dated note each, "Since the rename to Kinetic (PR #64) the folder is named `kinetic`: …", with the new paths; decision text stays. ADR 0003 stays. **Factual correction at gate P (F3, 2026-12-07):** the docs pick named ADR 0025 too, but ADR 0025 line 25 names `<configDir>/copilot-agents/` only as a rejected alternative; the conversations live in the plugin's own folder. A note saying the folder is now `<configDir>/kinetic/` would state a folder the plugin never uses, so ADR 0025 gets no note. This corrects where the note would point; the pick itself (dated notes, decision text untouched) is unchanged.
7. **User guide.** Nothing in this change.
8. **Checks** in tasks.md group 4 and 5, run in VERIFY.

Also: **no ADR** (no decision spans capabilities or constrains later changes: this is documentation of decisions already taken in ADRs 0008, 0009, 0025, 0037, 0040). **No library.** **No log points** (no code changes). No settings, no migration.

### Q1. README disclosure facts — Accepted by Christoph on 2026-12-07 (gate P)

**Pick:** the README states the facts in the table below. The plugin **reads** `<COPILOT_HOME or ~/.copilot>/permissions-config.json` and **never writes** it; it never sends the CLI an answer that would make the CLI save an approval for the plugin's folder (every allow is `approve-once`). The CLI's own folder (`~/.copilot`) is described as the CLI's, not the plugin's: the plugin does not write there, but the CLI keeps its sessions there and the plugin asks the CLI to delete a conversation's sessions when the conversation is deleted.

**Reasons:** each fact is read from the code (file and line below), so the README says only what the code does. Describing `~/.copilot` as the CLI's folder is accurate and avoids claiming the plugin owns files it does not write.

**Facts that the code alone cannot settle, and the VERIFY check for each:**
- *That the CLI writes no approval for the plugin's folder during plugin sessions.* The code never sends `approve-for-location` or `approve-permanently` (`src/adapters/sdk/permissions.ts:164-170`), so the CLI has no reason to write one. VERIFY: after one approved MCP call in the dev Obsidian, `permissions-config.json` has no entry for the plugin's working directory (read the file; do not edit it).
- *Where in `~/.copilot` the CLI keeps sessions.* The README names only the folder, not its layout (the layout is the CLI's and may change). VERIFY: list `~/.copilot` read-only and confirm the folder exists after a chat turn.

| Fact for the README | macOS | Windows | Linux | Evidence |
| --- | --- | --- | --- | --- |
| Working folder of the CLI, empty, created before the CLI starts | `~/Library/Application Support/kinetic/workspace` | `%LOCALAPPDATA%\kinetic\workspace` | `$XDG_STATE_HOME/kinetic/workspace` (default `~/.local/state/kinetic/workspace`) | `src/adapters/node/workspace-directory.ts:15-29`; created at `src/adapters/node/cli-launch.ts:236-238`; ADR 0009 |
| Log folder, one file `<vault>-<id>.log` per vault, rotated at 5 MB with 3 old files; the path can be changed in Settings → Diagnostics; holds no message text, note content or tokens | `~/Library/Logs/kinetic/` | `%LOCALAPPDATA%\kinetic\logs\` | `$XDG_STATE_HOME/kinetic/logs/` (default `~/.local/state/kinetic/logs/`) | `src/adapters/node/log-paths.ts:52-70`; `src/adapters/node/file-log-sink.ts:2-5`; ADRs 0008, 0016; diagnostics-logging "Tokens and credentials never reach the log", chat-session "Chat turns are logged without their content" |
| PID file of the CLIs the plugin started, next to the default log file | `<log folder>/<vault>-<id>.cli-pids.json` | same | same | `src/adapters/node/pid-file.ts:11-14`; `src/main.ts:458` |
| The CLI's permissions file: read at each CLI start to warn about approvals saved for the plugin's folder; never written | `~/.copilot/permissions-config.json` (or `$COPILOT_HOME/…`) | `%USERPROFILE%\.copilot\permissions-config.json` (or `%COPILOT_HOME%\…`) | `~/.copilot/permissions-config.json` (or `$COPILOT_HOME/…`) | `src/adapters/node/cli-approvals.ts:1-6` (comment: "never edits the file"), `:28-32` (path), `:44` (the only file access, a read) |
| The CLI's own folder (sessions, its config such as MCP servers): the CLI's, not written by the plugin; a deleted conversation's CLI sessions are deleted | `~/.copilot` | `%USERPROFILE%\.copilot` | `~/.copilot` | conversation-history "A deleted conversation's Copilot sessions are deleted"; `src/adapters/sdk/copilot-runtime.ts:342`; runtime-connection "The plugin uses the Copilot CLI's own login and configuration" |
| Conversations: in the vault's plugin folder, `<vault>/.obsidian/plugins/kinetic/conversations/`; Obsidian Sync does not copy them | same on all | | | `src/adapters/obsidian/conversation-storage.ts:1-3`, `:36`; ADR 0025; conversation-history "Conversations stay on this device" |
| CLI environment variables (Settings → Copilot CLI) are kept in Obsidian's secret storage, not in `data.json`, and never logged | same on all | | | `src/core/runtime/settings.ts:20-21` (`kinetic-cli-environment`); `src/adapters/obsidian/secret-store.ts:24-29`; runtime-connection "Environment values never reach the log or the plugin data" |
| Processes: the plugin starts the Copilot CLI as a separate process (one per vault) and stops it on unload; runs `copilot --version` after each start; on macOS and Linux runs the user's login shell once per CLI start to read the environment (ended after 10 s); on Windows reads `PATH` with `reg query`; looks up and may end a CLI an earlier Obsidian left behind (`ps`; `tasklist`, `taskkill`) | | | | runtime-connection "The CLI runs as a separate process…", "The CLI is stopped when the plugin unloads"; `src/adapters/node/cli-version.ts:48-50`; `src/adapters/node/login-shell-env.ts:1-4`, `:95`; `src/adapters/node/windows-registry-path.ts:51`; `src/adapters/node/process-table.ts:62`, `:97`, `:114`; ADR 0018 |
| Network: the plugin itself makes no network request and sends no telemetry; the Copilot CLI sends to GitHub Copilot the messages, the note or selection the chat sends as context, note text the agent reads through the vault tools, and tool results; it also loads the model list and checks the sign-in. MCP servers configured in the CLI (and the CLI's built-in GitHub server) may contact other services; every MCP tool asks first, unless you allowed it for this session (gate P, F2). The agent can also fetch web pages with the CLI's `web_fetch`; each fetch asks first, unless you allowed that site for this session (added after APPLY-1) | | | | `src/adapters/sdk/permissions.ts` (`builtin:web_fetch`); tool-permissions scenarios "A web fetch", "A later fetch from an approved site"; `git grep -n -E "fetch\(\|requestUrl\|XMLHttpRequest\|WebSocket\|sendBeacon" -- src` finds nothing (2026-12-07); runtime-connection "The connection loads a model catalog", "…signed-in user…"; vault-context requirements; tool-permissions "MCP tools ask first" |
| Account: a GitHub Copilot subscription and `copilot login`; the plugin stores no GitHub credentials | | | | runtime-connection "The plugin uses the Copilot CLI's own login and configuration" |
| Floors: Obsidian desktop 1.11.4; Copilot CLI 1.0.117 | | | | `manifest.json` `minAppVersion`; `build.js:134` reads `COPILOT_CLI_VERSION` from `node_modules/@microsoft/copilot-sdk/dist/cliVersion.js` (1.0.117) into `__COPILOT_SDK_CLI_VERSION__` |

The CLI floor goes into the README as a number. Where it comes from goes into an HTML comment next to it (`<!-- the SDK's COPILOT_CLI_VERSION, build.js -->`), not into user text.

### Q2. Feature list wording — Accepted by Christoph on 2026-12-07 (gate P)

**Pick:** seven short bullets, one line each, at the level of "what you can do", no settings names beyond the one the disclosures need, no how-to steps (those belong in the user guide):

1. **Chat with your vault.** The agent reads, lists and searches notes in the folders you allow, and links the notes it names. The active note or a selection goes with your message; type `[[` to link a note.
2. **Approval cards.** Starting a sub-agent and every MCP tool call ask first: allow once, allow for the session, or deny. The CLI's built-in shell and file tools are not offered.
3. **Review agent changes.** With "Agents can change notes" on, the agent creates and edits notes; the changes apply at once and are listed per note in Changed notes, where you accept or decline them. The editor highlights the changed lines.
4. **Edit and regenerate.** Edit an earlier message or regenerate the last reply; type while a reply runs to queue messages; stop a reply; type `/` for commands such as New, History and Rename.
5. **Conversation history.** Conversations are saved on this device; find, rename and delete them, with an optional retention limit.
6. **Editor actions.** An action palette, inline edit at the selection, built-in actions and your own, each also a command; append below the selection or replace it.
7. **MCP servers.** Servers you add to the Copilot CLI (`copilot mcp add`) are available in chat.

**Reasons:** each bullet maps to requirements in `openspec/specs/` (chat-session, vault-tools, vault-context, tool-permissions, chat-controls, chat-commands, conversation-history, editor-actions, runtime-connection). Bullet 4's commands come from chat-commands "The plugin offers New, Help, History and Rename as commands" and "Typing / at the start of the chat input offers commands" (gate P, F1); skills and CLI commands are not named as a menu source (not built). Bullet 2's "every MCP tool call ask first" keeps the session allow, as in tool-permissions "MCP tools ask first". **The brief's list named "custom agents, skills" — left out**: no spec has them, and the code has only empty command-source slots for skills (`src/core/commands/registry.ts:8`) and no user-defined agents (ADR 0024 names them as later changes). The README would otherwise promise what the code does not do. The plugin's own Notes Explorer sub-agent is an internal helper, not listed.

### Q3. Test for the description — Accepted by Christoph on 2026-12-07 (gate P)

**Pick:** a small new test file `tests/manifest.test.cjs` (no existing test reads `manifest.json`'s description; `tests/versions.test.cjs` is about the CLI version policy and is the wrong home). Cases: `manifest.json` `description` is at most 250 characters, ends with a period, contains no emoji (`\p{Extended_Pictographic}`), does not start with "This plugin" or "A plugin", and does not contain "approval for every step"; `package.json` `description` equals it.

**Reasons:** one cheap test keeps the only user-visible text in this change within Obsidian's directory rules after later edits, and catches the two descriptions drifting apart. The manual check (Decision 8) still confirms Obsidian shows it.

## Gate P (accepted by Christoph on 2026-12-07)

Gaps the proposal found, decided at gate P (no-new-gaps rule: fix in the change where small):

- **vault-tools spec Purpose** (`openspec/specs/vault-tools/spec.md:5`): fixed here. One sentence of the Purpose only, no requirement touched: "…stays inside the folders the user allows, and every change is either approved before it runs or listed for review after it is written (ADR 0037)." OpenSpec deltas do not carry the Purpose, so it is a direct edit (task 3.4); `skip_specs: true` stays. "Copilot agents" stays in the sentence, so the line stays on task 4.1's allowed list.
- **`openspec/config.yaml` context** (lines 8 to 9): fixed here. The parenthetical becomes "(chat with vault tools, approval cards, MCP servers, editor actions; custom agents and semantic context from the sister plugin Latent are planned)". The capability name list stays as is: it is the planning list (task 3.4).
- **No README screenshot:** stays a known gap. A public screenshot needs a neutral demo vault and a real Copilot turn, and its look is Christoph's taste; not small enough for this change. WRAP-UP adds the row.

## README outline (APPLY writes the README from this)

Plain, short sentences; no em-dashes, no marketing words, no emoji.

1. `# Kinetic`, then badges: Build (`cstotzer/obsidian-kinetic-plugin` CI), Latest Release, Obsidian Downloads (query `kinetic`), License.
2. Tagline, one line: Kinetic runs GitHub Copilot agents in your Obsidian vault; its sister plugin **Latent** builds the semantic index (Latent is the index, Kinetic the agent).
3. "Kinetic is an independent project, not affiliated with GitHub or Microsoft."
4. `## What it does`: the seven bullets of Q2.
5. `## Requirements`: Obsidian desktop 1.11.4 or newer (Windows, macOS, Linux); GitHub Copilot CLI 1.0.117 or newer (comment: source of the number); an active GitHub Copilot subscription; signed in with `copilot login`. Install and update commands for the CLI: link GitHub's install docs (`INSTALL_DOCS_URL`, `src/core/runtime/versions.ts:60`) rather than copy them.
6. `## Install`: through BRAT, add `cstotzer/obsidian-kinetic-plugin` with pre-releases on (the first release is `0.1.0-beta.1`); enable Kinetic in Settings → Community plugins. The community directory comes later.
7. `## Privacy and data` (the disclosures, from the Q1 table, in short sentences):
   - *Network:* what the CLI sends to GitHub Copilot; MCP servers may contact other services, and every MCP tool asks first, unless you allowed it for this session (gate P, F2); "The agent can also fetch web pages. Each fetch asks first, unless you allowed that site for this session." (Christoph, 2026-12-07 after APPLY-1: "add it", as an exception to a separate UPDATE round); the plugin sends no telemetry and makes no network request itself.
   - *Account:* a GitHub Copilot subscription is required; the plugin stores no GitHub credentials.
   - *Processes:* the Copilot CLI it starts; the version check, the login shell (macOS, Linux), `reg query` (Windows), ending a left-behind CLI.
   - *Files outside the vault:* a small table with the working folder, the log folder and the PID file per OS; the CLI's `permissions-config.json` (read, never written); the CLI's own `~/.copilot` folder.
   - *In the vault's config folder:* conversations under `.obsidian/plugins/kinetic/conversations/`, not synced by Obsidian Sync; CLI environment variables in Obsidian's secret storage.
8. `## CSS snippets`: the plugin's class names start with `kinetic-` (renamed from `copilot-` in PR #67, ADR 0040); snippets that target `copilot-*` need updating.
9. `## History`: "Kinetic 0.1.0 continues Copilot Agents 1.5.0-dev.9, developed in [cstotzer/obsidian-github-copilot-integration](https://github.com/cstotzer/obsidian-github-copilot-integration) (archived; earlier PRs and releases are there)."
10. `## Development`: clone; copy `copy-to-obsidian.sh.sample` to `copy-to-obsidian.sh` and point it at `<vault>/.obsidian/plugins/kinetic`; `npm install`; `npm run build`; `npm run dev`. Then links to [AGENTS.md](AGENTS.md) and [docs/ui-checks.md](docs/ui-checks.md). One line: "How the code is built: [docs/architecture.md](docs/architecture.md)." (replaces "Technical Details").
11. `## Credits`: Chris Engle's plugin and what it contributed (the Copilot SDK integration, the streaming chat sidebar with saved conversations, inline edit, send to chat, the action palette with its built-in actions), the thanks, and one sentence that the original plugin was, in its author's words, vibe coded using GitHub Copilot. Issues go to this repo, not the original.
12. `## License`: MIT, both copyright lines as today (`LICENSE`: go2engle 2026, Christoph Stotzer 2026).

## Evidence

| Claim | Evidence |
| --- | --- |
| Folder names come from the manifest id | `src/main.ts:424`, `:808` (`pluginId: this.manifest.id`) |
| Local-storage key is already `kinetic-open-reviews` | `src/adapters/obsidian/review-count.ts:9` |
| `copy-to-obsidian.sh.sample` already targets `plugins/kinetic` | `copy-to-obsidian.sh.sample:7` |
| No test asserts the old description | `git grep -n "approval for every step" -- tests src` is empty |
| No spec requirement covers README or description | `git grep -n -i -E "readme\|manifest" -- openspec/specs` is empty |
| Skills and user agents are not built | `src/core/commands/registry.ts:8` (empty source slot only); ADR 0024 Consequences |
| Description is 127 characters | `node -e` length check, 2026-12-07 |
| ADR 0025 names `<configDir>/copilot-agents/` only as a rejected alternative | `docs/adr/0025-…` line 25 (gate P, F3) |
| MCP session allows run without a card | tool-permissions "MCP tools ask first", scenario "Allowed for the session" |
| The plugin offers New, Help, History and Rename on `/` | chat-commands "The plugin offers New, Help, History and Rename as commands", "Typing / at the start of the chat input offers commands" |
| The rest | Q1 table |

## Risks / Trade-offs

- **Dead links until the cut-over** (badges, BRAT repo): accepted (Decision 5). The cut-over makes them live; nothing is released from this repo meanwhile.
- **Disclosures drift as the code changes** (a new folder, a network call): the README cites no line numbers, so a drift is not caught by a test. Mitigation: the WRAP-UP after each merge already re-reads the user-facing docs; a later change that adds a file or network access names the README in its tasks.
- **CLI behaviour stated in the README** (what it sends, its `~/.copilot` folder) is the CLI's, not the plugin's: worded as "the Copilot CLI …", and limited to what the specs already rely on.
