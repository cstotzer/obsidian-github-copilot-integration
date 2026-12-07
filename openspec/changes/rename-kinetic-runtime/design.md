# Design: rename-kinetic-runtime

## Context

See proposal.md for why. Today the plugin id `copilot-agents` is written out in several places that do not read it from the manifest:

- the CLI working folder: `PLUGIN_ID` in `src/adapters/node/workspace-directory.ts:7`, used by `getWorkspaceDirectory` (`:16`), called only from `NodeCliLauncher.prepare` (`src/adapters/node/cli-launch.ts:234`);
- the secret key `CLI_ENVIRONMENT_SECRET_ID` (`src/core/runtime/settings.ts:21`) and the local-storage key `REVIEW_COUNT_KEY` (`src/adapters/obsidian/review-count.ts:9`);
- the view type `VIEW_TYPE_COPILOT_CHAT = 'copilot-chat'` (`src/ui/chat/chat-view.ts:32`) and the command ids in `src/main.ts:302–374` and `actionCommandId` (`src/core/actions/run.ts:75`);
- texts (section "Texts").

The log folder already follows the manifest: `defaultLogFilePath` takes `pluginId` (`src/adapters/node/log-paths.ts:15`), and `startDiagnostics` passes `this.manifest.id` (`src/main.ts:794`). ADR 0008 already names the log folder "after the plugin `id` in `manifest.json`"; ADR 0009 lists the working folder's paths literally (its note is updated in `rename-kinetic-docs`).

Obsidian prefixes every command id with the plugin id (`copilot-agents:open-copilot-chat` today, `kinetic:open-chat` after), and `addCommand` with an id the plugin already registered replaces the earlier command without an error.

## Goals / Non-Goals

**Goals:**
- Everything the user or the model sees, and every id and key the plugin uses at runtime, says Kinetic or `kinetic`.
- The id is written once, in `manifest.json`, for everything that is derived from it (folders outside the vault). The keys stay constants (Decision 5).
- Tests pin the new values without hard-coding `kinetic` in pure functions.

**Non-Goals:**
- Moving data from the old id (no migration code, Decision 4).
- Renaming CSS classes, docs, internal Copilot-runtime names (proposal.md, Out of scope).

## Decisions

Decisions 1 to 11 are **accepted**: Christoph, rename picks 2026-12-07 ("All ok" to the 13 runtime picks; launch-plan picks 2 and 5 earlier the same day). Q1 to Q5 are **accepted by Christoph on 2026-12-07 (gate P)** ("go UPDATE-1, accept all").

### Decision 1: Manifest (accepted)

`id` `kinetic`, `name` `Kinetic`, `description` "Run GitHub Copilot agents in your vault: chat with your notes and let agents read and edit them, with your approval for every step." (131 characters; starts with an action, ends with a period, no emoji), `minAppVersion` `1.11.4`, `versions.json` `{"0.0.0": "1.11.4"}`. `version` stays `0.0.0`; `isDesktopOnly`, `author`, `authorUrl` unchanged. `.github/scripts/check-versions.mjs` (`checkRepo`, lines 46–80) requires `versions.json` to map the manifest's `version` to its `minAppVersion`, so both files change together; its tests (`.github/scripts/check-versions.test.mjs`) use their own fixtures and need no change.

**The `minAppVersion` check.** Every declaration in the installed `obsidian.d.ts` (package `obsidian` 1.14.4) whose `@since` is newer than 1.11.4 was listed and searched for in `src/`:

| API newer than 1.11.4 | `@since` | Used in `src/` | Feature-checked |
| --- | --- | --- | --- |
| `ButtonComponent.setDestructive` | 1.13.0 | `src/ui/settings/button-styles.ts:10–11`, `src/ui/chat/chat-view.ts:408` | yes, both (`typeof … === 'function'`, else `setWarning` / `mod-warning`) |
| `removeDestructive`, `ConfirmationModal`, `ConfirmationButton`, `DisplayValueComponent`, `addDisplayValue`, the declarative settings (`SettingDefinition*`, `SettingPage`, `getControlValue`, …), `setErrorMessage`, `setDisplayFormat` | 1.13.0–1.13.2 | no | — |
| `registerCliHandler`, `CliData`, `CliFlag` | 1.12.2 | no | — |
| `Vault.appendBinary`, `DataAdapter.appendBinary` | 1.12.3 | no | — |
| `TExternalFile`, `getRealPath`, `groupOrder` | 1.14.3–1.14.4 | no | — |

The newest API used without a feature check is `app.secretStorage` / `SecretStorage` (`@since 1.11.4`, `src/adapters/obsidian/secret-store.ts:15`; the adapter also tolerates its absence). `SecretComponent` is 1.11.1. Nothing needs more than 1.11.4, so the pick holds. Declarations without an `@since` tag are taken to be older than 1.11.4 (the tags start well before it). This fixes the known gap about `minAppVersion` 0.16.3 (the gap measured a floor of at least 1.5.7).

### Decision 2: package.json (accepted)

`name` `kinetic-plugin` (matches `latent-plugin`), `description` "Kinetic: GitHub Copilot agents for Obsidian". `package-lock.json` follows with `npm install --package-lock-only` (only its two `name` fields change; no dependency change).

### Decision 3: Folders outside the vault follow `manifest.id` (accepted)

The CLI working folder (ADR 0009) and the log folder and file (ADR 0008, 0016) use the plugin id from the manifest. `PLUGIN_ID` goes; neither node adapter hard-codes the id. New paths: `~/Library/Application Support/kinetic/workspace`, `%LOCALAPPDATA%\kinetic\workspace`, `$XDG_STATE_HOME/kinetic/workspace` (default `~/.local/state/kinetic/workspace`); logs `~/Library/Logs/kinetic/`, `%LOCALAPPDATA%\kinetic\logs\`, `~/.local/state/kinetic/logs/`. The CLI's leftover-process file (`<log>.cli-pids.json`, `pidFilePath`) sits beside the default log file, so it moves with it. The old folders are left alone. How the id reaches the working folder: Q1.

### Decision 4: No migration code (accepted)

The plugin does not look for `.obsidian/plugins/copilot-agents/`, the old folders or the old keys. The two installs move by hand with the checklist "Moving the two installs" in the maintainer's planning folder (`drafts/rename-to-kinetic.md`): quit Obsidian, rename the plugin folder to `kinetic` (keeps `data.json` and `conversations/`), enable Kinetic, enter the CLI environment again, bind hotkeys again, optionally delete the old folders. **ADR 0013:** no stored setting is renamed, moved or removed (the data file moves with the plugin folder, keys inside it are unchanged), so `SETTINGS_VERSION` and `src/core/settings/migrations.ts` stay as they are. **ADR 0025:** conversations stay in `<plugin folder>/conversations/`; the folder name comes from Obsidian. **ADR 0026:** the CLI's sessions live in `~/.copilot`; a conversation whose session does not resume from the new working folder continues through the "earlier turns" fallback. VERIFY checks that conversations still open.

### Decision 5: Keys (accepted)

`CLI_ENVIRONMENT_SECRET_ID` = `kinetic-cli-environment` (the stored CLI environment must be entered again once); `REVIEW_COUNT_KEY` = `kinetic-open-reviews` (the open-review count resets once, so a kept-reviews notice from before the switch is not shown). Both stay constants in their modules (the secret id is a core constant, ADR 0011 allows it; deriving keys from the manifest would add wiring for two strings that never change again).

### Decision 6: View type and its labels (accepted)

`VIEW_TYPE_COPILOT_CHAT` keeps its name and gets the value `kinetic-chat` (renaming the constant is optional; this change keeps the name, pick 9). `registerHoverLinkSource` display "Kinetic chat"; ribbon tooltip "Open Kinetic chat". An open chat tab from before the switch does not come back once (Obsidian finds no view of the old type).

### Decision 7: Command ids (accepted)

| Command (name unchanged) | Old id | New id |
| --- | --- | --- |
| Open chat | `open-copilot-chat` | `open-chat` |
| Toggle chat | `toggle-copilot-chat` | `toggle-chat` |
| Action palette | `copilot-action-palette` | `action-palette` |
| Inline edit | `copilot-inline-edit` | `inline-edit` |
| Decline agent changes in this note | `undo-last-agent-edit` | `decline-agent-changes` |
| each user action | `copilot-<name>` | `action-<name>` (`actionCommandId`) |
| Toggle verbose transcript, Open conversation history, Rename current conversation, Delete current conversation | unchanged | unchanged |

The comment in `src/main.ts:370` that keeps `undo-last-agent-edit` for old hotkeys goes: hotkeys are bound again anyway. `actionCommandId` keeps its slug rule (lower case, runs of other characters as one hyphen) with the prefix `action-`.

### Decision 8: Texts (accepted)

Every text that names the plugin says Kinetic; "Copilot", "Copilot CLI" and "GitHub Copilot" stay where they mean GitHub's product (including the "Copilot CLI" settings section and "Copilot isn't running"). The full list is in section "Texts". The settings tab's heading comes from the manifest's `name`.

### Decision 9: Internal names stay (accepted)

`CopilotChatView`, `VIEW_TYPE_COPILOT_CHAT`, `CopilotAction`, `CopilotSession`, `src/adapters/sdk/copilot-*` name GitHub's Copilot runtime or are internal; they stay. CSS classes `copilot-*` are `rename-kinetic-css`.

### Decision 10: Dev and test tooling (accepted)

`scripts/dev-obsidian.mjs` looks up `app.plugins.plugins['kinetic']` and logs "kinetic loaded"; `copy-to-obsidian.sh.sample` copies to `…/plugins/kinetic`. Integration tests use the temp prefixes `kinetic-it-…` and the MCP test server name `kinetic-test-server`. `tests/fixtures/conversation-retention/README.md` names `.obsidian/plugins/kinetic/conversations/`. The developer's own `copy-to-obsidian.sh` (untracked) is pointed at the new folder by hand (VERIFY).

### Decision 11: Libraries (accepted)

None. String and constant changes; no codemod tool (a handful of files per kind, each reviewed by hand).

### Q1: How the id reaches the working folder (accepted by Christoph on 2026-12-07 (gate P))

**Decision:** as `log-paths.ts` does. `WorkspaceDirectoryInput` gets a required `pluginId: string`; `getWorkspaceDirectory` joins it instead of `PLUGIN_ID`. `NodeCliLauncherOptions` gets a required `pluginId: string` (the plugin id from manifest.json, which names the working folder), passed to `getWorkspaceDirectory` in `prepare` (`cli-launch.ts:234`). `main.ts` passes `this.manifest.id` where it builds the launcher (`src/main.ts:410`), next to the other wiring.

Callers that change: `src/adapters/node/cli-launch.ts:234`; `src/main.ts:410`; tests that build a `NodeCliLauncher` (`tests/cli-launch.test.cjs` ×2, `tests/cli-discovery.test.cjs`, `tests/helpers/fake-launcher.cjs`) and the integration tests that do (`tests-integration/cli-environment`, `runtime-crash`, `runtime-health`, `runtime-lifecycle`). Pure tests (`tests/workspace-directory.test.cjs`, `tests/log-paths.test.cjs`) pass an arbitrary id (`my-plugin`), never `kinetic`. `tests/plugin-load.test.cjs` loads the real `manifest.json` as `plugin.manifest` and checks that the launcher's working folder and the default log folder end in `<manifest.id>/workspace` and `<manifest.id>/logs` (or `Logs/<manifest.id>` on macOS), and that `manifest.id` is `kinetic`; the same test file pins the view type and command ids.

**Alternatives:** an optional `pluginId` defaulting to `kinetic` (rejected: a second place that knows the id, and a forgotten wiring would pass silently); reading `manifest.json` inside the adapter (rejected: an adapter would read a plugin file the plugin already has; `log-paths.ts` set the pattern).

### Q2: Command-id clashes (accepted by Christoph on 2026-12-07 (gate P))

User actions get `action-<slug>`, and the palette is `action-palette`, so an action named "Palette" (or "palette!", "PALETTE") gets the palette's id; Obsidian's `addCommand` would replace the palette command with the action. The same happens today with an action named "Action palette" (`copilot-action-palette`), and two actions with the same name get one command between them (known gap F17).

**Decision:** a guard that numbers a clashing id. A pure core function in `src/core/actions/run.ts`, `actionCommandIds(actions, taken)`, returns each action's id in list order: `actionCommandId(action)`, or, when that id is in `taken` or was given to an earlier action, the same id with `-2`, `-3`, … (the first free one). `taken` is the set of the plugin's built-in command ids, which `main.ts` collects as it registers them, before it registers the actions. Each numbered id is logged as a warning (Log points). Both commands then exist and run what they name; the built-in command never moves.

**Alternatives:**
- A prefix no built-in id uses, e.g. `user-action-<name>` (rejected: changes the accepted `action-<name>` and does not help two actions with the same name).
- Rename the palette to `open-action-palette` (rejected: changes the accepted `action-palette`, and still leaves same-name actions).
- Skip a clashing action with a log line (rejected: the action silently has no command, which breaks "Each action is also a command").

**Trade-off:** a numbered id depends on the order of actions; renaming or reordering actions can move a `-2` to another action, and a hotkey bound to it follows the id. Rare (only clashing names) and visible in the log. This also partly fixes F17 (same-name actions). The editor-actions delta adds the behaviour to "Each action is also a command".

### Q3: The declined-notes header is the only model-facing text that names the plugin (accepted by Christoph on 2026-12-07 (gate P))

`git grep -n -E "Copilot Agents|copilot-agents"` over `src/` finds one model-facing text: `HEAD` in `src/core/vault-tools/declined-notes.ts:11`. The system prompt and link reminder (`src/core/chat-session/session-manager.ts`), the vault tools' descriptions and results (`src/core/vault-tools/`, `src/adapters/sdk/`) do not name the plugin. Nothing reads the header back: it is only produced (`declined-notes.ts`) and matched by tests. The block reaches the model as the turn's additional context (ADR 0036) and its tail `[End of plugin note]` stays, so changing the head to "[Kinetic plugin note, not written by the user]" needs no other change than the tests: `tests/declined-notes.test.cjs:22`, `tests/chat-session-manager.test.cjs:617`, `tests/chat-turns.test.cjs:2272` and the block `tests-integration/note-links.test.cjs:285` builds itself (it must match what the plugin sends, so the integration test checks the same wording).

### Q4: Spec deltas (accepted by Christoph on 2026-12-07 (gate P))

MODIFIED, each copied whole with every main-spec scenario:
- chat-session "Sessions run in a plugin-owned working directory": the three scenarios name the `kinetic` paths; the requirement text names no plugin.
- diagnostics-logging "The log file is outside the vault by default, one per vault": the three path scenarios name `kinetic`; the other four scenarios unchanged.
- runtime-connection "Sandboxed Obsidian is named when no CLI is found" (requirement text and its scenario name Kinetic) and "The update-needed message says what to update" (requirement text and the last scenario).
- vault-context "Selected text can be sent to the chat" and "The selection chip goes with the next message": the menu item "Send to Kinetic chat" (Q5).
- editor-actions "Each action is also a command": one sentence and two scenarios for clashes (Q2).

All requirement texts stay under 500 characters. No new requirement "The plugin's id is kinetic": the paths in the scenarios already state it; command ids appear in no spec (they are recorded in Decision 7), and the view type is not user-visible.

### Q5: "Copilot Chat" as the chat's name (accepted by Christoph on 2026-12-07 (gate P))

The brief's grep finds two more user-visible names of the plugin's chat that Decision 6 does not list: the chat tab's title (`getDisplayText`, `src/ui/chat/chat-view.ts:298`, "Copilot Chat") and the editor menu item "Send to Copilot Chat" (`src/ui/chat/send-selection.ts:36`, specified in vault-context). "Copilot Chat" is also the name of GitHub's own chat product, so it reads as theirs. **Decision:** "Kinetic chat" for the tab title and "Send to Kinetic chat" for the menu item, matching the ribbon and hover label Christoph picked. Comments that quote the old menu text (`src/core/vault-context/items.ts:16,34`, `src/ui/chat/chat-context.ts`, `context-chips.ts`, `chat-views.ts:42`, `send-selection.ts:26`) follow. **Alternative:** keep "Copilot Chat" until `rename-kinetic-docs` (rejected: the user would see "Kinetic chat" on the ribbon and "Copilot Chat" on the tab).

## Texts

| Where | Old | New |
| --- | --- | --- |
| `src/core/diagnostics/console-sink.ts:14` (`CONSOLE_PREFIX`) | `[Copilot Agents]` | `[Kinetic]` |
| `src/core/runtime/discovery.ts:11` (`SANDBOX_UNSUPPORTED`) | Copilot Agents does not support sandboxed Obsidian installs (Flatpak, Snap) in this version. | Kinetic does not support sandboxed Obsidian installs (Flatpak, Snap) in this version. |
| `src/core/runtime/state.ts:86` (`RECONNECT_LOCATION`) | Settings → Copilot Agents → Copilot CLI | Settings → Kinetic → Copilot CLI |
| `src/core/runtime/state.ts:141` (update-needed detail) | Copilot CLI {v} is newer than this version of Copilot Agents supports. Update Copilot Agents, or install Copilot CLI {req}. | Copilot CLI {v} is newer than this version of Kinetic supports. Update Kinetic, or install Copilot CLI {req}. |
| `src/core/runtime/state.ts:142` (not running) | Copilot isn't running: this Copilot CLI is newer than Copilot Agents supports. Update Copilot Agents. | Copilot isn't running: this Copilot CLI is newer than Kinetic supports. Update Kinetic. |
| `src/core/vault-tools/declined-notes.ts:11` (`HEAD`, model-facing) | [Copilot Agents plugin note, not written by the user] | [Kinetic plugin note, not written by the user] |
| `src/core/vault-tools/review-notices.ts:60` | Copilot Agents: the agent's changes in … were kept. … | Kinetic: the agent's changes in … were kept. … |
| `src/main.ts:291` (hover source) | Copilot Chat | Kinetic chat |
| `src/main.ts:294` (ribbon) | Open Copilot Chat | Open Kinetic chat |
| `src/main.ts:701` | Copilot Agents could not read {n} saved conversation(s). … | Kinetic could not read {n} saved conversation(s). … |
| `src/main.ts:704` | … saved by a newer version of Copilot Agents. … | … saved by a newer version of Kinetic. … |
| `src/main.ts:715` | Copilot Agents could not save a conversation. See the log. | Kinetic could not save a conversation. See the log. |
| `src/main.ts:807` | Copilot Agents can't write its log file … | Kinetic can't write its log file … |
| `src/main.ts:823` | Copilot Agents could not open {folder}: … | Kinetic could not open {folder}: … |
| `src/main.ts:861` | Copilot Agents: settings were saved by a newer version of the plugin. … | Kinetic: settings were saved by a newer version of the plugin. … |
| `src/main.ts:862` | Copilot Agents: settings could not be read. … | Kinetic: settings could not be read. … |
| `src/ui/chat/chat-views.ts:115` | Copilot Agents could not delete the conversation. See the log. | Kinetic could not delete the conversation. See the log. |
| `src/ui/chat/chat-view.ts:298` (tab title, Q5) | Copilot Chat | Kinetic chat |
| `src/ui/chat/send-selection.ts:36` (editor menu, Q5) | Send to Copilot Chat | Send to Kinetic chat |
| `manifest.json` `name`, `description` | Copilot Agents; Integrate GitHub Copilot for AI-powered text generation and assistance. | Kinetic; Run GitHub Copilot agents in your vault: … (Decision 1) |
| `package.json` `description` | Copilot Agents: GitHub Copilot agents for Obsidian | Kinetic: GitHub Copilot agents for Obsidian |
| `scripts/dev-obsidian.mjs:233` (dev log line) | copilot-agents loaded: … | kinetic loaded: … |

Texts that stay because they mean GitHub's product: "Copilot isn't running", "Copilot isn't signed in", "Copilot CLI" (section heading and texts), "Copilot could not create its working directory …", "GitHub Copilot CLI not found".

## Log points

No new log points from the rename itself: no behaviour changes that a log would explain. The log folder and file follow the id through `log-paths.ts`, which already receives `manifest.id` (`src/main.ts:794`); the console prefix becomes `[Kinetic]`. Log source names (`chat-session`, `runtime-connection`, `editor-actions`, …) are capability names (ADR 0015) and stay.

One new point (Q2): source `editor-actions`, level **warn**, once per numbered action at load: `Action "<name>" got command id <id>: <base id> is already taken`. It holds the action's name and ids, no prompt text; nothing to redact. Tested with the recording Log fake.

## Evidence

| Requirement (spec, or decision) | Today | Planned | Test |
| --- | --- | --- | --- |
| chat-session: working directory per OS | `src/adapters/node/workspace-directory.ts:7,16–30` (`PLUGIN_ID`) | same file, `pluginId` input (Q1) | `tests/workspace-directory.test.cjs` (arbitrary id), `tests/cli-launch.test.cjs:365` |
| working directory follows `manifest.id` (Decision 3) | `src/adapters/node/cli-launch.ts:234`; not wired | `cli-launch.ts:234` + `NodeCliLauncherOptions.pluginId`; `src/main.ts:410` | `tests/plugin-load.test.cjs` (real manifest), `tests/model-catalog.test.cjs:261`, `tests/cli-discovery.test.cjs:162` |
| diagnostics-logging: default log location | `src/adapters/node/log-paths.ts:52–62`, `src/main.ts:794` | unchanged code | `tests/log-paths.test.cjs` (arbitrary id), `tests/settings-plugin.test.cjs:393–407`; `tests/plugin-load.test.cjs` hard-codes `plugin.manifest = { id: 'copilot-agents' }` today (`:96`, `:310`, `:354`): planned are task 1.1 (log folder follows an arbitrary `manifest.id`) and task 3.2 (real manifest) |
| secret key (Decision 5) | `src/core/runtime/settings.ts:21` | same line | `tests/obsidian-secret-store.test.cjs:19–27`, `tests/plugin-data.test.cjs:232,243` |
| review-count key (Decision 5) | `src/adapters/obsidian/review-count.ts:9` | same line | `tests/plugin-load.test.cjs:588–622` |
| view type and labels (Decision 6) | `src/ui/chat/chat-view.ts:32`, `src/main.ts:287–296` | same lines | `tests/plugin-load.test.cjs:129,189,214`, view-type mocks in the tests that load `main.ts` |
| command ids (Decision 7) | `src/main.ts:302–374` | same lines | `tests/plugin-load.test.cjs:131,149,221–246` |
| action command ids (Decision 7, Q2) | `src/core/actions/run.ts:74–77`, `src/main.ts:384–390` | `run.ts` (`actionCommandId`, `actionCommandIds`), `main.ts` (built-in ids, warn) | `tests/editor-actions-run.test.cjs:53–57` + new clash cases; `tests/plugin-load.test.cjs` (an action named "Palette") |
| runtime-connection texts | `src/core/runtime/discovery.ts:11`, `src/core/runtime/state.ts:86,141–142` | same lines | `tests/discovery-candidates.test.cjs:101`, `tests/runtime-state.test.cjs:80–117`, `tests/chat-turns.test.cjs:982–1267` |
| vault-context menu item (Q5) | `src/ui/chat/send-selection.ts:36`, `chat-view.ts:298` | same lines | `tests/plugin-load.test.cjs:253–265`, `tests/chat-turns.test.cjs:4801` |
| declined-notes header (Q3) | `src/core/vault-tools/declined-notes.ts:11` | same line | `tests/declined-notes.test.cjs:22`, `tests/chat-session-manager.test.cjs:617`, `tests/chat-turns.test.cjs:2272`, `tests-integration/note-links.test.cjs:285` |
| other notices (Decision 8) | `src/main.ts:701–862`, `chat-views.ts:115`, `review-notices.ts:60`, `console-sink.ts:14` | same lines | `tests/plugin-data.test.cjs:192–198`, `tests/plugin-load.test.cjs:591,622`; the console prefix has no test yet (task 5.1 adds one) |

## Risks / Trade-offs

- [A hard-coded `copilot-agents` or `copilot-chat` survives somewhere] → task 6.2 greps the tree and fails the task on any hit. It leaves out archived changes, the docs change's files and the main specs in `openspec/specs/` (they keep the old names until ARCHIVE syncs this change's deltas), and matches the command ids only as quoted ids, because the bare `copilot-inline-edit` also matches the CSS classes `copilot-inline-edit-*` (`styles.css`, `src/ui/editor/inline-edit-popup.ts`), which are `rename-kinetic-css`.
- [The dev install keeps the old folder and the plugin loads twice, or not at all] → VERIFY moves the dev install by the checklist before the first build, and checks that the plugin list shows only Kinetic.
- [Conversations do not resume from the new working folder] → ADR 0026's "earlier turns" fallback; VERIFY opens an earlier conversation and sends a message.
- [AGENTS.md and `docs/ui-checks.md` still say `obsidian plugin:reload id=copilot-agents`] → VERIFY uses `npm run dev:obsidian -- reload` (follows the script, renamed here); the docs follow in `rename-kinetic-docs`.
- [Numbered command ids (Q2) shift when actions are reordered] → only for clashing names, logged; see Q2.

## Migration Plan

No code migration (Decision 4). After merge, before the first Kinetic build is installed on each laptop, the maintainer runs the manual checklist (proposal.md). Rollback: revert the PR; the old folders and keys were never touched, so the old build finds them again.

## ADRs

None. ADR 0008 already ties the log folder to the manifest id; ADR 0009's paths change value but not the decision (its note is `rename-kinetic-docs`); "no migration" is a one-off for two installs and constrains no future change.
