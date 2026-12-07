# Proposal: rename-kinetic-runtime

## Why

"Copilot" in the plugin's name risks Microsoft's trademark and clashes with about 15 "…Copilot" plugins in the Obsidian directory. The plugin becomes **Kinetic** (`id: kinetic`), the sister of Latent. There are only two installs, both the maintainer's, so the id changes now, before the first Kinetic release (`0.1.0-beta.1`, after the cut-over to the fresh repo). This is step 2 of the Kinetic 0.x launch; Christoph decided the picks on 2026-12-07 (design.md, Decisions 1 to 11) and accepted Q1 to Q5 at gate P the same day.

## What Changes

- **BREAKING Manifest:** `id` `kinetic`, `name` `Kinetic`, a new description, and `minAppVersion` `1.11.4` (the first Obsidian with `app.secretStorage`); `versions.json` follows. `version` stays `0.0.0`.
- **package.json:** `name` `kinetic-plugin`, a description that names Kinetic; `package-lock.json` follows (no dependency change).
- **BREAKING Folders outside the vault follow the id from the manifest:** the CLI working folder becomes `…/kinetic/workspace` and the log folder `…/kinetic/logs` (macOS `~/Library/Logs/kinetic/`). The id is read from `manifest.id`; the hard-coded `PLUGIN_ID` goes. The old folders are left alone.
- **BREAKING Keys:** the secret `kinetic-cli-environment` (the CLI environment must be entered again once) and the local-storage key `kinetic-open-reviews` (the open-review count resets once).
- **BREAKING View type** `kinetic-chat` (an open chat tab closes once at the switch); hover-preview label "Kinetic chat"; ribbon tooltip "Open Kinetic chat".
- **BREAKING Command ids** without "copilot": `open-chat`, `toggle-chat`, `action-palette`, `inline-edit`, `decline-agent-changes`, and `action-<name>` for user actions. Custom hotkeys must be bound again. Command names stay.
- **Command-id clashes (design.md Q2, accepted by Christoph on 2026-12-07):** an action whose id is already taken, by a built-in command (an action named "Palette" gives `action-palette`) or by an earlier action with the same name, gets a numbered id (`action-palette-2`) and a warning in the log, so no action replaces another command.
- **Texts that name the plugin say Kinetic:** notices, the runtime-connection texts (`Settings → Kinetic → Copilot CLI`, "Update Kinetic"), the console prefix `[Kinetic]`, the kept-reviews notice, and the model-facing declined-notes header "[Kinetic plugin note, not written by the user]". "Copilot", "Copilot CLI" and "GitHub Copilot" stay where they mean GitHub's product. Full list in design.md, "Texts".
- **"Copilot Chat" as the chat's name becomes "Kinetic chat" (design.md Q5, accepted by Christoph on 2026-12-07):** the chat tab's title and the editor menu item "Send to Kinetic chat", matching the ribbon and hover label Christoph picked.
- **Dev and test tooling:** `scripts/dev-obsidian.mjs`, `copy-to-obsidian.sh.sample`, test temp-folder prefixes and the MCP test server's name use `kinetic`.
- **No migration code.** The plugin does not look for the old plugin folder, the old folders outside the vault or the old keys. The two installs move by hand with the checklist "Moving the two installs" in the maintainer's planning folder (`drafts/rename-to-kinetic.md`). No stored setting is renamed, so `SETTINGS_VERSION` stays.

**Out of scope** (named so nobody does them here):
- the CSS classes `copilot-*` (about 195 names in `styles.css` and `src/`): the next change, `rename-kinetic-css`;
- README, AGENTS.md, `docs/` (architecture, ui-checks), the ADR 0008/0009/0025 notes about the new paths, repo URLs: `rename-kinetic-docs`;
- the GitHub repo, BRAT, releases and version numbers: the cut-over and `0.1.0-beta.1`;
- migration code of any kind; deleting the old folders;
- internal type, class and file names that name the Copilot runtime (`CopilotChatView`, `VIEW_TYPE_COPILOT_CHAT`, `src/adapters/sdk/copilot-*`): they name GitHub's runtime;
- log source names (capability names, ADR 0015);
- archived changes under `openspec/changes/archive/`.

**Settings (plugin-settings):** none added, renamed or removed; the data file moves with the plugin folder. The secret holding the CLI environment gets a new key (Decision 5). **Log output (diagnostics-logging):** the log folder and file follow the id; the console prefix becomes `[Kinetic]`. One new log point (Q2): a warning from `editor-actions` when an action's command id is numbered (design.md, Log points).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: MODIFIED "Sessions run in a plugin-owned working directory" (the scenarios name the `kinetic` folders).
- `diagnostics-logging`: MODIFIED "The log file is outside the vault by default, one per vault" (the scenarios name the `kinetic` folders).
- `runtime-connection`: MODIFIED "Sandboxed Obsidian is named when no CLI is found" and "The update-needed message says what to update" (they name Kinetic).
- `vault-context` (Q5): MODIFIED "Selected text can be sent to the chat" and "The selection chip goes with the next message" (the menu item "Send to Kinetic chat").
- `editor-actions` (Q2): MODIFIED "Each action is also a command" (an action whose command would clash still gets its own command and replaces none).

Command ids appear in no spec today; they are recorded in design.md.

## Known gaps

- **Fixes:** the outdated `minAppVersion` `0.16.3` (known gap "plugin: `minAppVersion` 0.16.3 is older than the CodeMirror the plugin needs"): it becomes `1.11.4`, checked against every Obsidian API the code calls without a feature check (design.md, Decision 1).
- **Partly fixes:** F17 (editor-actions), its part "Two actions with the same name get the same command id": the second one gets a numbered id. The rest of F17 (deleted built-ins come back, commands registered once at load) stays open.
- **Finds:** none so far.

## Impact

- `manifest.json`, `versions.json`, `package.json`, `package-lock.json`.
- `src/adapters/node/workspace-directory.ts` (`pluginId` input, `PLUGIN_ID` removed), `src/adapters/node/cli-launch.ts` (`NodeCliLauncherOptions.pluginId`), `src/main.ts` (passes `manifest.id`; view, ribbon, hover, command ids, notices; built-in ids for the clash guard).
- `src/core/runtime/settings.ts`, `src/adapters/obsidian/review-count.ts` (keys); `src/ui/chat/chat-view.ts` (view type value, tab title); `src/ui/chat/send-selection.ts` (menu item); `src/core/actions/run.ts` (`actionCommandId`, the clash guard).
- Texts: `src/core/diagnostics/console-sink.ts`, `src/core/runtime/discovery.ts`, `src/core/runtime/state.ts`, `src/core/vault-tools/declined-notes.ts`, `src/core/vault-tools/review-notices.ts`, `src/ui/chat/chat-views.ts`.
- Tooling: `scripts/dev-obsidian.mjs`, `copy-to-obsidian.sh.sample`.
- Tests in `tests/` and `tests-integration/` that name the id, its paths, the keys, the view type, the command ids or the texts (design.md, Evidence).
- No new dependency, no new folder, no structure change (`docs/architecture.md` unchanged here).
