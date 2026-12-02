# Proposal

**Depends on `runtime-manager`.** Apply and archive that change first. This change plugs into its `CliLauncher` port, its deferred restart (`RESTART_FIELDS`, `launchKey`) and its Status setting.

## Why

The CLI starts with a fixed, minimal environment (F10), so npm-installed CLIs, `npx` and `uvx` MCP servers, proxies and `COPILOT_HOME` break, which contradicts ADR 0010. Discovery misses common install folders (F11). On Windows it misses WinGet installs entirely, and its registry lookup always fails because of quoting (two rows after F12). `.cmd` shims run through `cmd.exe /c` with arguments that break on spaces (F12). Normal discovery fallbacks are logged as errors. ADR 0017 sets the policy, and this change carries it out. It is the second half of runtime-connection 4a.

## What Changes

- **ADR 0017** (`docs/adr/0017-cli-environment-policy.md`, Accepted): the CLI gets the environment a terminal would give it.
- **The CLI's environment:**
  - **macOS and Linux:** the user's login-shell environment, read once per CLI start in the background, with a 10 s limit. It is read again on every start, including Reconnect and a settings restart.
  - **Windows:** Obsidian's environment, with `Path` rebuilt from the registry's user and machine values, so a CLI installed while Obsidian runs is found.
  - Every variable passes through except Electron's and Node's own controls and the plugin's marker, which a short denylist removes (design.md). `GH_TOKEN` and `GITHUB_TOKEN` pass through, as in a terminal.
  - **When the shell can't be read** (an error or the 10 s limit), the CLI gets Obsidian's environment with the known install folders put first on `PATH`. The "Copilot CLI" section says that this fallback was used, and why.
- **Three new settings in "Copilot CLI":**
  - "Use login shell environment": on or off, default on. Shown on macOS and Linux only.
  - "Extra PATH entries": one folder per line, default empty. They go first on `PATH`.
  - "Environment variables": `KEY=value` lines, default empty, applied last. Values never reach the log. **They are stored in Obsidian's secret storage, not in `data.json`**, because `openspec/config.yaml` forbids credentials in plain-text plugin data (design.md Decision 6). On an Obsidian without secret storage (before 1.11.4), the setting is not shown.

  All three apply without Reconnect, through runtime-manager's deferred restart.
- **Discovery order:**
  1. the path override;
  2. `copilot` on the resolved `PATH` (on Windows with the `PATHEXT` extensions it can start: `.com`, `.exe`, `.bat`, `.cmd`);
  3. the known install folders per OS, now including `~/.local/bin`, Linuxbrew and WinGet's `GitHubCopilotCLI` folder;
  4. not found.

  The PowerShell lookup is removed.
- **The native CLI binary comes first.** When the found file is the npm loader or a Windows `.cmd`/`.ps1` shim, the plugin starts the native `copilot` binary installed beside it, for the override too. The shim stays the fallback.
- **`.cmd` shims keep their arguments.** The `build.js` patch starts them as `cmd.exe /d /e:on /v:off /s /c "<quoted line>"` with verbatim arguments, using quoting ported from cross-spawn 7.1.1's batch-file escaping (design.md Decision 9).
- **A `.js` loader path is never handed to the SDK.** The SDK would start it with `process.execPath`, which in Obsidian is Obsidian itself. When no native binary sits beside it, the start fails with a reason that says what to pick instead. Found while writing this proposal.
- **Flatpak and Snap Obsidian are detected.** When no CLI is found there, the not-found notice says that sandboxed installs are not supported in this version.
- **Log levels follow ADR 0015.** Normal fallbacks are info or debug, not errors. New lines cover the environment source and its duration, the CLI path and how it was found, the candidates, the variable names (never values) and the `PATH` entries.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-connection`:
  - MODIFIED "The plugin finds the Copilot CLI": the new order and folders, the registry `PATH` on Windows, and `PATH` before the known folders.
  - MODIFIED "The CLI path override replaces discovery": the native binary beside an override shim is used.
  - MODIFIED "Windows command shims can be used as the CLI": the native binary is preferred, and arguments arrive intact.
  - MODIFIED "The path field says where to find the CLI on this platform": the Windows example names `copilot.exe`.
  - ADDED: the CLI gets the login-shell environment; on Windows, the current registry `PATH`; Obsidian's own controls are left out; tokens pass through; a failed lookup falls back and says so; the environment is read again at each start; the three settings; variable values never reach the log; the native binary is preferred; a loader without a native binary is reported; sandboxed Obsidian is named.
- `plugin-settings`: MODIFIED "The settings tab has one section per capability, in a fixed order". The three new settings are under "Copilot CLI". runtime-manager modifies the same requirement, so this delta carries that text forward.
- `diagnostics-logging`: MODIFIED "Messages the plugin already reports are logged". The discovery lines change text and level, and discovery fallbacks are no longer errors.

**Settings and log output:**
- *plugin-settings:* `useLoginShellEnvironment` (default `true`) and `extraPathEntries` (default `''`) are new top-level keys in the `runtime` data section. "Environment variables" lives in secret storage under the id `copilot-agents-cli-environment`, and `data.json` holds no copy. These are new settings with defaults and no stored shape changes, so per ADR 0013 and AGENTS.md there is **no migration and `settingsVersion` stays 2** (the task asked for a version and a migration; see design.md Open Questions).
- *diagnostics-logging:* see design.md, Log points. Removed: "PowerShell Copilot CLI lookup failed" (error) and "Copilot CLI not found in PATH" (error). The not-found error stays.

**Known gaps (`docs/known-gaps.md`).** Rows set to `in progress (cli-environment-and-discovery)` now, and to the status shown when applied:
- F10 → fixed.
- F11 → fixed.
- F12 → fixed. The quoting is unit-tested. Whether an argument arrives intact through a real `.cmd` is a Windows check (tasks 8.x). Until it has run, the status is "partly fixed (native binary first; quoting not verified on Windows)".
- F6 → the PowerShell part fixed (the lookup is removed). With runtime-manager, F6 is then fixed except the chat-view status (chat-session).
- "PowerShell lookup … always fails" → fixed (removed; `reg query` without a shell).
- "Current WinGet installs are not found" → fixed.
- "CLI discovery logs normal fallbacks as errors" → fixed.
- F10's note about `%APPDATA%\npm` first on `Path` → fixed (the npm prefix comes from `npm_config_prefix` or `.npmrc` when set).
- New rows:
  - **A `.js` CLI path starts Obsidian instead of Node.** Fixed by this change; recorded so the history shows it.
  - **Sandboxed Obsidian (Flatpak, Snap) can't start a host CLI.** Open, later change (`flatpak-spawn --host`).
  - **The Windows Defender Firewall prompt on the CLI's TCP listen was not tested** (the probe's hosted runners show no prompt). Open, a human Windows check.

## Out of scope

- Version and protocol check, sign-in state, which authentication is active (a token from the environment or `copilot login`), crash detection and restart, CLI stderr in the plugin log: runtime-connection 4b.
- A setting for the shell timeout: not planned.
- Flatpak and Snap support through `flatpak-spawn --host`: later, if asked for.
- Reconnect cancelling running editor actions: editor-actions.
- Per-server MCP environment and status: mcp-servers.
- The SDK's `network.resolveProxy` callback (the system proxy from Electron): not now (design.md mentions it as a later step).
- Merging `ci/windows-probe`: never.

## Impact

- **Code:**
  - New in core: `src/core/runtime/environment.ts` (merge, denylist, additions, log names), `src/core/runtime/discovery.ts` (candidates, native-binary paths), `src/core/runtime/shell-env.ts` (shell flags, markers and parsing; pure), `src/core/ports/environment.ts` (`EnvironmentSource`, `FileProbe`, `SecretStore`).
  - New in `src/adapters/node/`: `login-shell-env.ts`, `windows-registry-path.ts` and `file-probe.ts` (file checks, `realpath`, musl). `cli-launch.ts` is rewritten: it composes the sources, the core candidates and the native lookup, replacing runtime-manager's moved discovery; the sandbox check is core's `sandboxFrom()` plus a `/.flatpak-info` check in the launcher.
  - New in `src/adapters/obsidian/`: `secret-store.ts`.
  - Changed: `build.js`, `src/core/runtime/settings.ts`, `src/core/runtime/restart-policy.ts`, `src/ui/settings/runtime-section.ts`, `src/main.ts`.
  - New in `build-patches/`: `windows-cmd-line.cjs`.
- **Dependencies:** none added (design.md, Libraries considered).
- **Tests:** baseline discovery tests retargeted; pure core tests per OS; adapter tests with stubbed `child_process` and `fs`; one opt-in integration test (`tests-integration/cli-environment.test.cjs`).
- **Docs:** ADR 0017 and its row in `docs/adr/README.md`, `docs/architecture.md` (Copilot CLI discovery, environment, build patches), `docs/known-gaps.md`, AGENTS.md (the patch pitfall text).
