# Proposal: vault-write-toggle

## Why

"Vault tools in chat" turns off every vault tool at once: read, list, search, the Notes Explorer sub-agent, and the two write tools. That doesn't fit the plugin. Someone who installs a Copilot plugin for Obsidian wants the agent to at least read their notes. Reads never ask (ADR 0021) and stay inside "Allowed folders", which is already the way to limit what the agent reads. The thing a user may reasonably want to switch off is the agent changing notes. Writes always show a diff and wait for Allow once (ADR 0022), so the toggle is for users who don't want to be offered changes at all.

## What Changes

- **Reads are always on.** Every chat session gets `vault_read_note`, `vault_list_folder`, `vault_search_notes` and the Notes Explorer sub-agent, whatever the setting. Read calls are no longer refused because of the setting.
- **The toggle covers writes only.** In the "Vault tools" section, "Vault tools in chat" becomes "Agents can change notes" (on or off, **default off**). On: new chat sessions also get `vault_create_note` and `vault_edit_note`. Off: they don't, and a write call in a session that was opened while it was on is refused, before its card and again at Allow once. The change applies without a restart. "Allowed folders" is unchanged.
- **New refusal wording.** The refusal of a write while the toggle is off reads "refused: note changes off" on the block's row, and "changing notes is turned off in the plugin settings" for the model. It still shows as refused (red ✕), not denied (ADR 0023).
- **The chat system message follows the toggle.** On: today's message with vault tools, unchanged. Off: a new read-only message. It says the agent reads, lists and searches notes with the vault tools, never creates, changes or saves files, and gives changed content in its reply for the user to apply. Both messages keep the Obsidian Markdown and note-link instructions. The "Session created" debug line names the kinds `read-write` and `read-only`.
- **Settings storage (BREAKING for a downgrade).** The stored key `vaultToolsEnabled` is renamed to `vaultWriteToolsEnabled`. A migration step 3 → 4 copies a boolean value over and removes the old key, and `SETTINGS_VERSION` goes up to 4. A user who had vault tools on keeps writes on. A user who had them off keeps writes off and now gets reads. After a downgrade, the older plugin finds version 4 data and opens it read-only (ADR 0013). This was accepted when the rename was decided.
- **Logging.** The warn line "Called while vault tools are off: <tool>" becomes "Write called while note changes are off: <tool>". It's only logged for write calls, before the card and at Allow once. No other new log lines.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: the setting turns note changes on and off, not all vault tools. Reads and the Notes Explorer are offered in every chat session, and the refusal reason is now "note changes off". Each requirement or scenario that names "Vault tools in chat" now names "Agents can change notes".
- `chat-session`: the system message depends on whether note changes are on (read-write or read-only, both with vault tools). The transcript scenario for a refusal while the setting is off is now about a write, with the new reason. The "Session created" line names the kinds `read-write` and `read-only`.
- `plugin-settings`: this plugin writes settings version 4. Step 3 → 4 renames the vault tools setting to the note-changes setting, keeping its value. The tab and version scenarios name the new setting.

Settings: one setting changes (renamed, narrower meaning, default `false` instead of `true`), with a migration step and a new settings version (`plugin-settings`). Log output: one `vault-tools` warn line changes wording and now applies to writes only. The `chat-session` "Session created" debug line names new system-message kinds (`diagnostics-logging` is unchanged).

Known gaps (`docs/known-gaps.md`): this change fixes, partly fixes or adds no row, because no row names the old setting. The apply session checks this again.

## Out of scope

- A toggle per write tool (create vs edit).
- A way to turn reads off entirely. An empty scope through "Allowed folders" is the existing lever, and turning reads off is not a goal.
- Delete, rename and move tools (M3).
- Persistent approvals or policy settings (`tool-permissions`, later).
- Any change to the GitHub MCP ask rule (`github-mcp-asks`).
- New ADRs: this narrows one capability's setting and decides nothing across capabilities.

## Impact

- **Code:** `src/core/vault-tools/` (`settings.ts`, `service.ts`, `context.ts`, `results.ts`, `read-tools.ts`, `search.ts`, `plan.ts`, `write-tools.ts`, `notes-explorer.ts` comment), `src/core/settings/migrations.ts`, `src/core/chat-session/session-manager.ts`, `src/ui/settings/vault-tools-section.ts`, `src/chatView.ts`.
- **Tests:** `tests/vault-tools-service`, `vault-read-tools`, `vault-write-plan`, `vault-write-tools`, `chat-session-manager`, `chat-turns`, `settings-sections`, `settings-baseline`, `settings-tab`, the migration tests, and the helpers and tests that set `vaultToolsEnabled`. `tests-integration/vault-tools.test.cjs`.
- **Docs:** `docs/architecture.md` (the plugin-tools, plugin sub-agents and `core/vault-tools/` entries), `docs/product-spec.md` (the `vault-tools` row). The README describes no setting.
- **Dependencies:** none.
