# Proposal

## Why

The plugin has no log file. Its diagnostics are 29 `console.*` calls in `src/`, so they only show in Obsidian's developer console, which users rarely open. They are lost when Obsidian closes, and nothing stops a token or credential from being printed. FR-14 asks for a log file with a path and a level that apply without a restart, and logs that never contain tokens or credentials. ADR 0008 decided where the file goes, how it rotates, and that the Copilot CLI's log level follows the plugin's.

This comes next in M0 because every later capability logs through it, starting with runtime-connection 4a and 4b. Known gaps row "ADR 0008" records both gaps: no log file, and the CLI log level is never set.

## What Changes

- **One log for the whole plugin.**
  - Four levels: error, warn, info, debug. The default is info.
  - Each line names its source (the capability or module that wrote it), with time and level.
  - Logging never throws into the caller and never waits for the disk.
- **Redaction before anything is written.** GitHub tokens, `Authorization` and Bearer values, values of keys or environment variables that look like secrets, and MCP header values are replaced before any line reaches the file or the developer console.
- **A log file outside the vault (ADR 0008, file name per ADR 0016).**
  - The default is the OS log folder, one file per vault: the vault's name plus a short id of its folder path (`Notes-3f2a1c.log`). Two vaults with the same name in different folders get separate files. Moving the vault starts a new file.
  - The user can set a custom path.
  - The file rotates at 5 MB and keeps three older files, with a custom path too. Their names are set in design.md: `.1` to `.3` in the library's classical mode.
  - Pending lines are written when the plugin unloads.
  - Writing and rotating the file use the MIT library `rotating-file-stream` 3.2.x (no dependencies) in a new `src/adapters/node/` adapter. It is not written by hand. This change adds it as a runtime dependency, bundled into `main.js` (about 11 KB minified).
- **An unwritable log file doesn't break anything.** The user gets one notice that names the path. Logging continues to the developer console, and the plugin keeps working. The plugin tries again when the path setting changes.
- **Errors and warnings still go to the developer console**, redacted like the file.
- **Two new settings in a new "Diagnostics" tab section**, last in the tab:
  - "Log level": error, warn, info or debug; default info.
  - "Log-file path": empty means the default, which is shown as the placeholder.

  Both apply without a restart. The section also has an "Open log folder" button. It is an action and stores nothing.
- **The Copilot CLI starts with the plugin's log level.**
  - error → error, warn → warning, info → info, debug → debug.
  - The SDK passes the level to the CLI only when the process starts (`--log-level`), and has no call that changes it on a running CLI (design.md, CLI log level).
  - A level change therefore reaches the CLI at its next start: Reconnect, or the next Obsidian start. The plugin doesn't restart the CLI for it. A restart would stop running replies, and every new session would wait about 64 s while MCP servers load (known gaps).
- **Today's `console.*` calls go through the logger**, at the same places and with the same text, at the mapped level: `log` → info or debug, `warn` → warn, `error` → error. There are no new log points. The settings store keeps `console.error` as its default for a failing change listener. `main.ts` passes the logger in through the store's existing `onListenerError` option instead (design.md).
- **Logging becomes a standing rule for later changes.** Every refactor and implementation decides where its logging belongs:
  - `openspec/config.yaml` gets a design rule: design.md names the log points a change adds, changes or removes (source, level, what is logged, what must be redacted), logged where errors are translated (`docs/architecture.md`).
  - `openspec/config.yaml` also gets a tasks rule: those log points get a test where they can be tested without Obsidian. The existing proposal rule about log output stays.
  - `AGENTS.md`: log through the logger, never `console.*` in `src/`.
  - ESLint `no-console` in `src/`, with the logger's console sink as the only exception, so new code can't bypass the logger.

## Capabilities

### New Capabilities

- `diagnostics-logging`: the logger, its levels and sources, redaction, the log file with its default location, custom path and rotation, the unwritable-path fallback, the developer-console mirror, its two settings and the Diagnostics tab section with "Open log folder", and when a level change reaches the Copilot CLI.

### Modified Capabilities

- `plugin-settings`:
  - MODIFIED "The settings tab has one section per capability, in a fixed order": "Diagnostics" (diagnostics-logging) comes last.
  - MODIFIED "Buttons in the settings tab follow one style rule": "Open log folder" uses the default style.
- `runtime-connection`: ADDED "The CLI starts with the plugin's log level".

**Settings and log output:**
- *plugin-settings:* two new settings with defaults, `logLevel` and `logFilePath`, at the top level of `data.json` in a new `diagnostics` data section (ADR 0012). Adding settings with defaults needs no migration (ADR 0013), so `settingsVersion` stays 2.
- *diagnostics-logging:* this change creates the log output. Existing messages keep their text. Developer console change: info and debug lines that used to show there (for example "Found Copilot CLI at: …") now go to the log file only, while errors and warnings still show in the console. When the file can't be written, every line at the current level goes to the console.

**Known gaps (`docs/known-gaps.md`):**
- Fixes row "ADR 0008": the CLI log level is set and the log file exists.
- Fixes the row "Two vaults with the same name share one default log file", found while proposing this change, with the vault id (ADR 0016).
- Both rows are `in progress (diagnostics-logging)` now and become `fixed` when the change is applied.
- Adds open rows:
  - CLI discovery logs normal fallbacks as errors: "PowerShell Copilot CLI lookup failed" and "Copilot CLI not found in PATH". Kept unchanged, since this change adds no log points and changes no levels; for runtime-connection 4a.
  - The CLI's stderr and crash output, and the SDK's own `[copilot-sdk]` debug lines, don't reach the plugin log; for runtime-connection 4b.
  - `main.js` bundles MIT packages (`@microsoft/copilot-sdk`, `vscode-jsonrpc`) without their licence notices. This change adds a notice only for `rotating-file-stream`.
- Adds a note to F9: until Reconnect is always visible, a new CLI log level applies in practice only at the next Obsidian start (unless "Use custom CLI path" is on).

## Out of scope

- New log points, and deciding what each capability logs. That belongs to each capability's own change.
- A `CopilotRuntime` port, restarting the CLI when a setting changes, and a Reconnect that is always visible (runtime-connection 4a).
- Capturing the CLI's stderr or crash output into the plugin log (runtime-connection 4b).
- Showing, linking or rotating the CLI's own logs in `~/.copilot/logs/`.
- Per-session MCP diagnostics (`DiagnosticLogLevel`, experimental in the SDK), which belong to mcp-servers.
- The SDK's experimental `logging.file.*` calls. They write to a file the native host grants, not to a path the plugin chooses.
- Compressing rotated files, rotating by time, and `rotating-file-stream` 4.x, which needs Node ≥ 22. That is newer than the Electron in older Obsidian installers.
- Any SDK version change, or change to the `build.js` patches.
- Not planned, but possible later: a log viewer inside Obsidian, exporting the log, or "Copy diagnostics" for bug reports.

## Impact

- **New:**
  - `src/core/diagnostics/`: levels and the CLI level mapping, redaction, line format, the logger with named sources, the console sink, the `diagnostics` data section and tab section info, and the service that applies the settings live.
  - `src/core/ports/log-sink.ts`: the `LogSink` port.
  - `src/adapters/node/`, a new adapter folder: the file sink on `rotating-file-stream` and the default log path per OS.
  - `src/adapters/electron/`, a new adapter folder: opening the log folder in the system file manager.
  - `src/ui/settings/diagnostics-section.ts`.
  - ADR 0015 (Proposed): one logger with named sources, central redaction, no direct `console` use.
  - ADR 0016 (Proposed): the default log file name carries a short id of the vault's path. It replaces only the file-name part of ADR 0008. ADR 0008's status changes to "file name superseded by 0016" when 0016 is accepted, at archive time.
- **Dependency:** `rotating-file-stream` `3.2.10` in `dependencies`, pinned like the other runtime dependencies. It is MIT-licensed with no dependencies of its own, and uses only Node built-ins: `fs`, `fs/promises`, `path`, `stream`, `timers`, `util`, `zlib`, `child_process`. They are bundled, not external. Its MIT licence notice ships in `main.js` through esbuild's legal comments, which is checked in the tasks.
- **Changed:**
  - `src/main.ts`: creates the logger before the settings load, wires the sinks and the store's listener errors, registers both sections, and sets `observability.logLevel`. Its `console.*` calls are replaced.
  - `src/chatSession.ts`, `src/chatView.ts`, `src/ui/settings/settings-tab.ts`, `src/ui/settings/context.ts`: their `console.*` calls are replaced.
  - `eslint.config.mjs`: `no-console`, with the console sink as the only exception.
  - `openspec/config.yaml`: the design and tasks rules for log points.
  - The test mocks of every test that loads `main.ts` or `chatView.ts`.
  - `docs/architecture.md`, `AGENTS.md`, `docs/known-gaps.md`.
- **Behaviour on update:** after updating, the CLI gets an explicit `--log-level info`. Before, it got no flag and used its own default, which the SDK documents as `info` too (`node_modules/@microsoft/copilot-sdk/dist/types.d.ts:3021-3025`), so nothing changes at the default level. A log file appears in the OS log folder.
- **Downgrade:** older versions keep `logLevel` and `logFilePath` in `data.json` as unknown keys (ADR 0013) and don't use them.
