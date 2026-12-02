# Design

## Context

See proposal.md (Why). What exists today:

- **Logging:** 29 `console.*` calls in `src/`, listed with their new levels in *Replacing the console calls* below. No file, no levels, no redaction.
- **Settings machinery:** `SettingsStore` with data sections and change events (ADR 0012), settings versions (ADR 0013), and the settings tab with one section per capability (ADR 0014). `diagnostics-logging` is the next user each of those ADRs names.
- **Target architecture (ADR 0011, `docs/architecture.md`):** `Logger` in core, the `LogSink` port with its adapter in `adapters/node`, and the logging section in `ui/`. "Logging happens where the error is translated."
- **CLI start:** `CopilotPlugin.initializeCopilotClient()` builds the `CopilotClient` in `src/main.ts:360-367` without `observability`. There is no `CopilotRuntime` port yet; that comes with runtime-connection 4a.
- **Environment:**
  - Obsidian's renderer has Node (`fs`, `path`, `os`, `stream`) and Electron (`shell`). Desktop only; Windows, macOS and Linux.
  - `manifest.json` has `minAppVersion` `0.16.3`. Obsidian 0.16.x shipped with Electron 17–18 (Node 16.13), and the oldest installer still supported is 0.14.5 with Electron 18 ([Electron changelog](https://fevol.github.io/obsidian-typings/resources/electron-changelog)). Current installers ship Electron 39 (1.11.4) and 43 (1.13.6).
  - So the oldest Node a user can have is 16.

## Goals / Non-Goals

**Goals:**
- One logging API that every capability uses, testable without Obsidian, the SDK or a disk.
- Redaction in core, so no sink, today's or a later one, can receive an unredacted line.
- No hand-written file rotation: a maintained library does it, behind the `LogSink` port.
- File I/O off the caller's path: logging never blocks a streaming reply.
- The settings apply live, using the existing section and change-event machinery unchanged.

**Non-Goals:**
- Structured (JSON) log output, log shipping, a viewer.
- Changing what is logged or at which place.
- Moving `getWorkspaceDirectory()` from `src/sessionPolicy.ts` to `adapters/node` (planned in architecture.md). This change doesn't touch that module.

## Decisions

### CLI log level: only at spawn

Checked in `@microsoft/copilot-sdk` 2.0.4 (`node_modules/@microsoft/copilot-sdk/package.json:8`). The brief's reading is confirmed:

| Where | What it shows |
| --- | --- |
| `dist/client.js:866` | The constructor copies `options.observability?.logLevel` into `this.options.logLevel` once. |
| `dist/client.js:3536-3539` (`startCLIServer`) | The only use for a spawned CLI: `args.push("--log-level", this.options.logLevel)` when the process is spawned. |
| `dist/client.js:3731-3732` | The same for the in-process FFI runtime, which the plugin doesn't use. |
| `dist/client.js:769` | For `tcp`/`parent-process` connections the option is rejected as runtime-only. Spawned TCP (Windows) and spawned stdio accept it. |
| `dist/client.js:708-721` | `logDebug`/`logDebugTiming` read the same field. At `debug` or `all`, the SDK writes `[copilot-sdk] …` lines to `process.stderr` of the Obsidian process, not to any plugin log. |
| `dist/types.d.ts:3021-3025` | `logLevel?: "none" \| "error" \| "warning" \| "info" \| "debug" \| "all"`; when omitted, the runtime uses its own default, "currently `info`". |
| `dist/generated/rpc.js` | Every log-related request: `logging.file.open/write/flush/close` (818-836, experimental; opens a *new* runtime-owned file logger on a target "granted out of band … by its native host. Requests cannot select paths"), `session.log` (6479, a message in a session's timeline), `session.workflow.log` (5128), `session.debug.collectLogs` (5013), `ahp.connectionLogs.*` (2683-2701), `user.settings.migrateStaffLogLevelOnce` (3124, a one-time migration for staff accounts). None of them changes the level of the running CLI process. |

**Decision.** The client gets `observability: { logLevel: cliLogLevel(level) }` every time it is created (start and Reconnect). A change of the setting doesn't restart the CLI. The spec states this (diagnostics-logging, "A level change reaches the Copilot CLI at its next start"), answering ADR 0008's open consequence.
- *Alternative: restart the CLI on a level change.* Rejected: it interrupts running turns, and every new session then waits about 64 s while MCP servers load (known gaps). Restarting on a setting change belongs to runtime-connection 4a.
- *Alternative: write the CLI's level into the user's Copilot configuration.* Rejected: it changes the user's own CLI setup (ADR 0010 uses it, it doesn't own it).

Because Reconnect is shown only while "Use custom CLI path" is on (F9), the description says "from its next start, for example after restarting Obsidian" and doesn't promise Reconnect.

### Folders, modules and ports

| Folder | Module | Contents |
| --- | --- | --- |
| `src/core/diagnostics/` | `levels.ts` | `LogLevel` (`'error' \| 'warn' \| 'info' \| 'debug'`), `LOG_LEVELS`, `isEnabled(level, threshold)`, `cliLogLevel(level)` (warn → `warning`) |
| | `redact.ts` | `redactText(text, secrets)`, `redactValue(value)` (structural), the patterns below |
| | `format.ts` | `formatEntry(time, level, source, message, details)` → the line format below; safe stringify |
| | `logger.ts` | `Logger` (root: level, sinks, startup buffer, `forSource(name): Log`, `setLevel`, `setFileSink`, `takeBuffer`, `addSecret`, `close`); `Log` (`error/warn/info/debug(message, ...details)`) |
| | `console-sink.ts` | `ConsoleSink`: a `LogSink` that writes to an injected console-like object (`error`, `warn`, `info`, `debug`), with an `all` mode for the fallback |
| | `settings.ts` | `diagnosticsSection` (`logLevel`, `logFilePath`), `diagnosticsTabSection` (`diagnostics-logging`, "Diagnostics", 900) |
| | `service.ts` | `DiagnosticsService`: applies the section live (level at once, path debounced), swaps file sinks, switches to the console fallback and emits `LogFileFailed` |
| `src/core/ports/` | `log-sink.ts` | `LogSink`, `LogRecord`, `LogSinkFailure` |
| `src/adapters/node/` (new) | `file-log-sink.ts` | `FileLogSink`: the `LogSink` on `rotating-file-stream`; tracks unwritten records and reports the first failure |
| | `log-paths.ts` | `defaultLogFilePath({ platform, env, homedir, pluginId, vaultName, vaultBasePath })`, `sanitizeFileName()`, `vaultPathId()`, `resolveLogFilePath(setting, defaultPath, platform)` |
| `src/adapters/electron/` (new) | `shell.ts` | `openFolder(path)`: Electron `shell.openPath` |
| `src/ui/settings/` | `diagnostics-section.ts` | The Diagnostics tab section |

The console sink is in core because it uses only the global `console`, which is not an import ADR 0011 bans. It gets the console injected, so tests check it without patching globals. `rotating-file-stream` is imported only in `src/adapters/node/file-log-sink.ts`: core sees `LogSink`, and the library is never named outside the adapter. The two new adapter folders are covered by the existing `src/adapters/**` lint block and by `architecture/folder-boundaries`, so `eslint.config.mjs` needs no new block for them. `eslint.config.mjs` bans `rotating-file-stream` in `src/core/` and `src/ui/` (`no-restricted-imports`), and `tests/architecture-rules.test.cjs` gets two cases:
- `rotating-file-stream` in core and in UI is reported
- `console.*` in `src/` is reported by `no-console`

An import from one adapter into another, such as `adapters/node` into `adapters/electron`, is already covered by the generic fixture (`adapters/a` → `adapters/b`), so no node/electron fixture folders were added.

**Port:**

```ts
// src/core/ports/log-sink.ts
export interface LogRecord {
  readonly time: Date;
  readonly level: LogLevel;
  readonly source: string;
  /** Formatted and redacted; no trailing newline; continuation lines indented. */
  readonly line: string;
}

export interface LogSinkFailure {
  readonly path: string;
  readonly reason: string;
}

export interface LogSink {
  /** Takes one record. Never throws, never waits for I/O. */
  write(record: LogRecord): void;
  /** Resolves when every record taken so far is written, or dropped after a failure. */
  flush(): Promise<void>;
  /** Stops taking records and writes what is pending. */
  close(): Promise<void>;
}
```

The file sink gets `onFailure(failure: LogSinkFailure, unwritten: readonly LogRecord[])` and `onWarning(reason: string)` (`SinkHandlers` in `core/diagnostics/service.ts`) from the service's sink factory. It calls it once, on its first failure, with the records it could not write. The service prints those to the console, so nothing is lost silently.

**Logger API** ([ADR 0015](../../../../docs/adr/0015-one-logger-with-named-sources.md)): `logger.forSource('runtime-connection').info('Found Copilot CLI at:', path)`. The signature mirrors `console`, so each replacement is one-to-one. The source is a capability name from the product spec, or for code without one, the module name. Every method catches everything it calls, so it never throws.

**Startup buffer.** The logger exists before the settings load, so the settings store's own notices and listener errors are logged too.
- Until the service attaches the first file sink, records go to the console sink (warn and error) and into a buffer of up to 500 records.
- The first file sink gets the buffer. Past 500 records the oldest are dropped and counted, and the line `[N earlier lines dropped]` comes first.
- When no file can be opened at start, `takeBuffer()` hands the buffer to the console instead.

### Line format

```
2026-11-29T10:44:48.123+01:00 INFO  [runtime-connection] Found Copilot CLI at: /opt/homebrew/bin/copilot
2026-11-29T10:44:50.004+01:00 ERROR [chat-session] Failed to create Copilot session: Error: boom
  at createSession (…)
```

- Local time with milliseconds and UTC offset (ISO 8601), so it matches the user's clock and still sorts.
- The level in upper case, padded to five characters.
- The source in brackets.
- The message, then each detail separated by a space:
  - strings as they are
  - an `Error` as `name: message`, with its stack frames on continuation lines
  - other values as JSON from a safe copy, which shows cycles as `"[Circular]"`, functions as `"[Function]"`, and caps depth at 6
  - a detail that still can't be turned into text, for example a getter that throws, becomes `[unformattable value]`; the message stays
- Continuation lines are indented by two spaces, so one entry stays recognisable.
- One entry is cut at 16 KB, ending in `… [truncated]`.
- Each entry is written as one `stream.write(line + '\n')`, so `rotating-file-stream` never splits it between two files (its "Rotation logic"). Lines end in `\n` on every OS.

### Redaction

Two passes. Both run in the logger before the record is built:

1. **Structural**, on details that are objects. A copy is walked, and the original is never changed. The value of a key is replaced with `[REDACTED]` when:
   - the key name matches `/(token|secret|passw(or)?d|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?secret|credential|authorization|cookie|session[-_]?key)/i` (not `pwd`, which would hit the `PWD` env var, the working directory), or
   - the key is inside an object stored under a key named `headers` (any case). Every MCP header value is redacted, because header names are free-form (`X-Custom-Auth`). A header list (`[{ name, value }]`) keeps the names and drops the values.
2. **Text**, on the formatted line:
   - GitHub tokens: `\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,255}\b` and `\bgithub_pat_[A-Za-z0-9_]{22,255}\b`.
   - Authorization values: `(authorization["']?\s*[:=]\s*["']?)[^"'\r\n,}]+` (case-insensitive) keeps the name and redacts the value, including a `Bearer`/`token` scheme.
   - `\b(Bearer|Basic) [A-Za-z0-9._~+/=-]{8,}` (case-sensitive) keeps the scheme. A free-standing `token <value>` is not redacted, because it would match ordinary text. After an `Authorization` name the rule above covers it.
   - Secret-named assignments in text, such as env dumps, query strings and JSON: `\b([A-Za-z0-9_.-]*(token|secret|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|credential)[A-Za-z0-9_.-]*)(["']?\s*[:=]\s*["']?)([^\s"'&,;}]+)` with the `i` flag. It keeps the name and separator.
   - Passwords in URLs: `(\b[a-z][a-z0-9+.-]*://[^/\s:@]+:)[^@\s/]+@` → `$1[REDACTED]@`.
   - Registered secret values: exact matches of values added with `logger.addSecret(value)`, 8 characters or longer. There are no callers yet. This is the hook for mcp-servers, which will know its configured credentials.

The placeholder is `[REDACTED]`. If redaction throws (it shouldn't), the line becomes `[log line dropped: redaction failed]`: it fails closed, and the original text is never written. The patterns are tested one by one with positive and negative cases, for example `author`, `tokenizer`, `12 tokens` and `a basic understanding` stay, and `PATH` stays.

### Log paths

`defaultLogFilePath()` in `adapters/node/log-paths.ts`: the folder from ADR 0008 and the file name from [ADR 0016](../../../../docs/adr/0016-log-file-name-with-vault-path-id.md). The plugin id comes from `manifest.json` (`copilot-agents`), and `<file>` is `<vault>-<id>.log`:

| OS | Path |
| --- | --- |
| macOS (`darwin`) | `<home>/Library/Logs/copilot-agents/<file>` |
| Windows (`win32`) | `%LOCALAPPDATA%\copilot-agents\logs\<file>`; without `LOCALAPPDATA`, `<home>\AppData\Local\copilot-agents\logs\<file>` |
| Linux and others | `$XDG_STATE_HOME/copilot-agents/logs/<file>` when `XDG_STATE_HOME` is absolute, else `<home>/.local/state/copilot-agents/logs/<file>` (same rule as `getWorkspaceDirectory`) |

- **Joining:** `path.win32.join` on Windows and `path.posix.join` elsewhere, chosen by the `platform` argument, so tests run every OS on any OS.
- **Vault name** (`app.vault.getName()`), sanitised by `sanitizeFileName()`:
  - `<>:"/\|?*` and control characters become `_`
  - trailing dots and spaces are dropped (Windows)
  - Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, any case, with or without an extension) get a trailing `_`
  - the name is cut to 100 characters
  - an empty result becomes `vault`

  The same rule on every OS.
- **Vault id** (ADR 0016): `vaultPathId(basePath, platform)` = the first 6 hex characters of `sha256` (`node:crypto`, in the adapter) of the normalised vault path.
  - The path comes from `FileSystemAdapter.getBasePath()` (`node_modules/obsidian/obsidian.d.ts:4503`), read in `main.ts` with an `instanceof FileSystemAdapter` check.
  - Normalising: resolve it with the platform's `path.resolve`, drop trailing separators, and lower-case it on `win32` and `darwin`, whose default file systems are case-insensitive. So `C:\Vaults\Notes\` and `c:\vaults\notes` give the same id.
  - Without a `FileSystemAdapter`, there is no id and the name is `<vault>.log`. That isn't expected, since the plugin is desktop-only.
  - The file is `${sanitizeFileName(vaultName)}-${id}.log`, for example `Notes-3f2a1c.log`.
  - Moving or renaming the vault folder changes the id: the log continues in a new file, and the old one stays (ADR 0016, Consequences).
- **Custom path:** `resolveLogFilePath(setting, defaultPath, platform)`:
  - after trimming, empty gives the default, with `createFolder: true`
  - an absolute path (`path.isAbsolute` for the platform) gives itself, with `createFolder: false`; the id doesn't apply
  - anything else gives a failure with the reason "the log-file path must be absolute", reported like an unwritable path

  No `~` expansion: the placeholder shows a full path to copy from.

### The file sink on `rotating-file-stream`

**Version and why.** `rotating-file-stream` **3.2.10**, pinned exactly in `dependencies`, as the other runtime dependencies are:
- MIT, no dependencies, published 2026-08-13; `engines.node >= 14` (`npm view rotating-file-stream@3.2.10`).
- 4.0.0 (2026-11-11) needs Node ≥ 22. That excludes Electron 18 (Node 16), which `minAppVersion` 0.16.3 still allows, so 4.x is out.
- Releases 3.2.1 to 3.2.10 all declare Node ≥ 14; 3.2.0 declared Node ≥ 18.

**Bundle.** It was checked in the scratchpad with this repo's esbuild 0.27 and the release options from `build.js` (`bundle`, `format: 'cjs'`, `target: 'es2018'`, `platform: 'node'`, `minify`):
- esbuild picks the package's ESM build (`dist/esm/index.js`).
- It adds **10,979 bytes** minified to the bundle (about 4.1 KB gzipped). Today's release `main.js` is about 395 KB.
- The bundle `require`s only Node built-ins: `child_process`, `zlib`, `stream`, `fs`, `fs/promises`, `path`, `util`, `timers`. With `platform: 'node'` they stay `require` calls, and Obsidian's renderer provides them.
- `child_process` and `zlib` are only used for compression, which the sink doesn't turn on.
- Nothing is added to `external`, and `build.js`'s patches don't change.
- That it really *runs* in Obsidian's renderer is the first manual check (task 8.2), before anything else relies on it.

**Options.**

```ts
createStream((index) => (index ? `${path}.${index}` : path), { size: '5M', rotate: 3 })
```

- **`rotate: 3` (classical logrotate mode)** instead of the brief's `maxFiles: 3`. Tried in the scratchpad (3.2.10, `size: '1K'`, 20 writes of 300 bytes):
  - *classical*: `Notes.log`, `Notes.log.1`, `Notes.log.2`, `Notes.log.3`, the three old files 1200 bytes each. This is exactly ADR 0008's `.1` to `.3`.
  - *`maxFiles: 3` with a file name string*: rotated files get date-stamped names (`20261129-1347-03-<filename>`), and a history file `Notes.log.txt` sits next to the log. With an **absolute** file name, the default name generator puts the date in front of the whole path, so the rotated files land in folders under the **process's working directory** (`./20261129-1347-03-/var/folders/…/Notes.log`). In Obsidian that's the app's working directory, not the log folder. The scratch run's stray folders were found and removed.
  - So: classical mode, with a name generator that takes the full path. Never a bare absolute string with `maxFiles`.
  - With `rotate`, the README says `maxFiles`, `maxSize`, `history`, `immutable` and `initialRotation` have no effect.
- **When it rotates:** after each `write`, when the file has reached `size`, and once when the stream opens if the existing file is already that large. Both were confirmed in the scratchpad (README "Rotation logic", "Under the hood"). A file can therefore be larger than 5 MB by the last line. One `write` is never split between files.
- **File names:** `<path>.1` (newest) to `<path>.3`. The oldest is deleted on the next rotation. The same for the default and custom paths: `agents.log` → `agents.log.1`.

  The old files' names follow the library: they are what its classical mode and our name generator produce, not a scheme the plugin writes itself. The spec only requires rotation at 5 MB, three old files kept, next to the log file. So a later library version or mode with other names (for example date-stamped ones in `maxFiles` mode) changes design.md and the temp-dir tests, not the spec. Today the classical mode gives exactly ADR 0008's `.1` to `.3`.
- Compression, time intervals and `teeToStdout` stay off.

**Adapter behaviour (`FileLogSink`):**
- **Open:**
  - For `createFolder: false` (custom path), the sink first checks with `fs.promises.stat` that the folder exists. The library itself creates missing folders (scratchpad: `…/no/such/a.log` was created), so this check is what keeps a half-typed path from leaving empty folders behind. A missing folder is a failure: "folder does not exist".
  - For the default path the library creates the folder.
  - Records written before the stream exists wait in a small array.
- **Write:**
  - `stream.write(line + '\n', callback)`. Each record stays in a pending queue until its callback runs.
  - Node's `Writable` buffers in memory, so `write()` returns at once and the disk work happens later.
  - When `stream.writableLength` exceeds 1 MB (the disk is much slower than logging), new records are dropped and counted. The next record after the stream drains is preceded by `[N lines dropped: log file too slow]`.
- **Failure:**
  - The stream's `error` event (EACCES on a read-only folder, ENOSPC, a failed rename during rotation) marks the sink failed. The scratchpad confirmed EACCES arrives as an `error` event, not a throw.
  - The sink then calls `onFailure({ path, reason: error.message }, pending)` once.
  - Per the README, the stream is closed after an error, so later `write()` calls are ignored. The service has already detached the sink.
- **Warnings:** the library's `warning` event (a non-fatal problem, such as an old file it could not remove) goes to an `onWarning` callback. The service logs it at warn from `diagnostics-logging`. This is the capability's own diagnostic, not a log point of another capability.
- **flush():** resolves when the pending queue is empty.
- **close():** `stream.end()` and waits for `finish`, with a 2 s cap. Called from `onunload()` through the service.

  When the plugin is disabled, Obsidian keeps running and the stream finishes. When Obsidian quits, lines still in the stream's memory buffer can be lost. That is usually nothing, because writes complete within milliseconds. Accepted, since the library has no synchronous flush.
- **Injectable `createStream`** (default: the library's). Tests pass a fake stream to cause `error`, `warning` and slow writes, and use the real library with `size: '1K'` against a temp dir for rotation and names.

### Live settings and switching the sink

`DiagnosticsService` (core) owns the policy. It is created in `main.ts` with:
- the logger and the console sink
- the store
- `resolvePath(setting): { path, createFolder } | { path, error }` (from `log-paths.ts`, bound to the platform, env, home, plugin id and vault name)
- `openSink(path, createFolder, { onFailure, onWarning }): LogSink` (creates a `FileLogSink`). The service ignores both callbacks from a sink of an earlier attempt.
- timers (injectable, as in `runTurn`)

Its behaviour:

- **start():** reads the section, sets the level, resolves the path, attaches the first file sink and hands it the startup buffer.
- **Subscribe:** to `store.subscribe('diagnostics', …)`.
  - `changed` includes `logLevel` → `logger.setLevel()` at once.
  - `changed` includes `logFilePath` → (re)start a 1 s debounce. When it fires, the service resolves the path.
    - Same as the current path, and not failed: nothing.
    - Otherwise it starts a new **attempt**:
      1. creates the new sink
      2. swaps it in (`logger.setFileSink(next)`), so the next record goes to the new file
      3. calls `previous.close()`, so the old file gets everything logged before the swap
    - A failure reported by a sink from an earlier attempt is ignored: that sink was already replaced.
    - A resolve error is handled like a sink failure.
  - The debounce exists because the text field saves on every keystroke (plugin-settings, "Option changes are saved as they are made"). Without it, each prefix of a typed path would be opened in turn.
- **Failure (resolve error or `onFailure`):**
  - Sets console mode `all`, so every record at the current level goes to the developer console.
  - Prints the unwritten records and any startup buffer that mode `warn` left out.
  - Detaches the file sink.
  - Emits `LogFileFailed { path, reason }` once per path attempt.
  - `main.ts` subscribes and shows the notice: "Copilot Agents can't write its log file <path>: <reason>. Logs go to the developer console until the log-file path changes." (10 s).
  - A new attempt sets console mode back to `warn`.
- **close():** cancels the debounce, unsubscribes and closes the logger, which closes the file sink. Called from `onunload()`.

The settings store's listener errors are logged: `main.ts` passes `onListenerError: (error) => settingsLog.error('Settings listener failed:', error)` to `SettingsStore.open()`. The option exists today (`src/core/settings/store.ts:29, 81`). The store's default (`console.error`) stays for callers that don't pass it, such as tests, so `store.ts` doesn't change.

### Settings section and tab section

- **Data section `diagnostics`** (ADR 0012), keys at the top level:
  - `logLevel`: one of `LOG_LEVELS`; anything else gives `info`.
  - `logFilePath`: a string; anything else gives `''`.

  Both are new keys with defaults, so there's no migration and `SETTINGS_VERSION` stays 2 (ADR 0013). The section is added to `SETTINGS_SECTIONS` in `main.ts`, to `tests/helpers/settings-store.cjs`, and to `TabSettings` in `src/ui/settings/context.ts`.
- **Tab section** `diagnosticsTabSection = { id: 'diagnostics-logging', heading: 'Diagnostics', order: 900 }` (ADR 0014: diagnostics from 900). The renderer `src/ui/settings/diagnostics-section.ts` has:
  - **Log level:** a dropdown with Error, Warning, Info, Debug (values `error`, `warn`, `info`, `debug`). Description: "Messages at this level and above are written to the log. The plugin uses a new level at once; the Copilot CLI uses it from its next start, for example after restarting Obsidian."
  - **Log-file path:** a text field. Placeholder: the resolved default path for this vault (`context.defaultLogFilePath`). Description: "Leave empty to use the default location outside the vault. A custom file's folder must already exist. When the file reaches 5 MB it is renamed to .1, and up to three old files (.1 to .3) are kept."
  - **Open log folder:** a button in the default style. It calls `context.openLogFolder()`, which opens the folder of the current resolved path, or shows "Log folder does not exist: <folder>" when it is missing.
- **`SettingsTabContext` additions:**
  - `defaultLogFilePath: string`
  - `openLogFolder(): Promise<void>`
  - `log: Log` (for the tab's own catalog error)

### Replacing the console calls

The source names are capability names. The level follows the brief: `log` → info for results, debug for progress; `warn` → warn; `error` → error. The text stays the same.

| Place today | Call | New level | Source |
| --- | --- | --- | --- |
| `src/main.ts:78` | `log('Found Copilot CLI at:', path)` | info | runtime-connection |
| `src/main.ts:99` | `log('Found Copilot CLI via PowerShell:', psPath)` | info | runtime-connection |
| `src/main.ts:103` | `error('PowerShell Copilot CLI lookup failed')` | error (kept; see known gaps) | runtime-connection |
| `src/main.ts:113` | `log('Found Copilot CLI via PATH:', path)` | info | runtime-connection |
| `src/main.ts:117` | `error('Copilot CLI not found in PATH')` | error (kept; see known gaps) | runtime-connection |
| `src/main.ts:311` | `log('Attempting to locate GitHub Copilot CLI...')` | debug | runtime-connection |
| `src/main.ts:320` | `error(message)` (CLI not found) | error | runtime-connection |
| `src/main.ts:337` | `error(message)` (working directory) | error | runtime-connection |
| `src/main.ts:342` | `log('Initializing Copilot SDK client with path:', cliPath)` | info | runtime-connection |
| `src/main.ts:348` | `log('Windows detected - using TCP mode')` | debug | runtime-connection |
| `src/main.ts:350` | `log('Unix/macOS detected - using stdio mode')` | debug | runtime-connection |
| `src/main.ts:370` | `log('Starting Copilot client...')` | debug | runtime-connection |
| `src/main.ts:372` | `log('Copilot client started successfully')` | info | runtime-connection |
| `src/main.ts:374` | `error('Failed to initialize Copilot SDK client:', error)` | error | runtime-connection |
| `src/main.ts:384` | `error('Failed to fetch available models:', error)` | error | runtime-connection |
| `src/main.ts:406` | `log('Successfully fetched models:', n)` | info | runtime-connection |
| `src/main.ts:431` | `error('Error stopping Copilot SDK client:', error)` | error (after `close()` this reaches the console only) | runtime-connection |
| `src/main.ts:634` | `error('Copilot SDK error:', result.error)` | error | editor-actions |
| `src/main.ts:640` | `error('Copilot SDK error:', error)` | error | editor-actions |
| `src/main.ts:653` | `error('Error disconnecting session:', error)` | error | editor-actions |
| `src/main.ts:746` | `warn(message, issue)` (settings issue) | warn | plugin-settings |
| `src/chatSession.ts:28` | `error('Copilot client not initialized')` | error | chat-session |
| `src/chatSession.ts:58` | `error('Failed to create Copilot session:', error)` | error | chat-session |
| `src/chatSession.ts:94` | `error('Error disconnecting session:', error)` | error | chat-session |
| `src/chatSession.ts:107` | `error('Error destroying session:', error)` | error | chat-session |
| `src/chatView.ts:549` | `error('Error sending message:', result.error)` | error | chat-session |
| `src/chatView.ts:617` | `error('Error reading file for context:', error)` | error | vault-context |
| `src/ui/settings/settings-tab.ts:57` | `error('Failed to fetch available models:', e)` | error | runtime-connection |
| `src/core/settings/store.ts:81` | default `onListenerError` → `console.error` | **kept** as the default; `main.ts` passes the logger through the option (above) | plugin-settings |

`getCopilotCliPath()` is a module function in `main.ts`, so it gets the `Log` as a parameter. `ChatSessionManager` gets a `Log` as a constructor argument (`new ChatSessionManager(plugin, log, turnTiming)`), passed by `chatView.ts` from `plugin.logger`. `CopilotChatView` reads `plugin.logger.forSource(…)`.

After this, `no-console: 'error'` is turned on for `src/**/*.ts`. It fits `eslint.config.mjs` without contortions: the general block for `src/**/*.ts` gets the rule, and one more flat-config block for `src/core/diagnostics/console-sink.ts` turns it off. The console sink is the only file-level exception.

The settings store's kept default (`store.ts:81`, used only when no `onListenerError` is passed, as in tests) gets a single `// eslint-disable-next-line no-console -- fallback when no logger is passed` instead of a second override. That keeps the config to one exception, and the reason sits next to the line.

### Logging as a standing rule for later changes

This change adds the logger. Later changes must use it on purpose: each refactor and implementation decides where its logging belongs. Three places record that, as tasks in group 7:

- **`openspec/config.yaml`, `rules.design`.** New rule: "Name the log points the change adds, changes or removes: source (capability name), level, what is logged, and what must be redacted. Log where errors are translated (docs/architecture.md, Events and errors), not where they are only passed on. State 'no log points' when there are none."
- **`openspec/config.yaml`, `rules.tasks`.** New rule: "Each log point the design names gets a test (recording Log fake: source, level, text, redaction) where it can be tested without Obsidian."
- **The existing `rules.proposal` rule** about log output ("Say whether the change adds or changes settings (plugin-settings) or log output (diagnostics-logging)") stays as it is.
- **`AGENTS.md`.** A pitfall: log through the logger (`forSource('<capability>')`), never `console.*` in `src/`; `npm run lint` enforces it.
- **ESLint.** `no-console` as above, so a change that forgets the rule fails `npm run lint` in CI.

`docs/architecture.md`'s "Events and errors" already says "Logging happens where the error is translated". The design rule points to it, so the doc isn't repeated.

### Licence notice

The library's MIT licence asks for its notice in copies. Its `dist` has no `/*!` or `@license` comment that esbuild would keep, so `build.js` gets an esbuild `banner` with the `rotating-file-stream` notice ("rotating-file-stream, MIT License, Copyright (c) 2015 Daniele Ricci", with a link to the licence). This is not a source patch: the patch list and its checks don't change.

Today's `main.js` carries no notice for the other bundled MIT packages either (`@microsoft/copilot-sdk`, `vscode-jsonrpc`). That is recorded as an open gap, not fixed here.

### Platform differences

- **Paths:** per OS, as in the table above. Windows uses `LOCALAPPDATA`, Linux uses `XDG_STATE_HOME`.
- **Windows rename:** in classical mode the library closes the file before renaming it (`reclose()` before `move()`/`classical()` in `dist/cjs/index.js:158-234`). An antivirus scanner or an editor can still hold the file. A failed rename arrives as an `error` event: one notice, then the console. The README's Windows note (`bash.exe` as the npm script shell) only concerns running the package's own tests.
- **Sanitising and the id:** the sanitising rule is the same on every OS, the strictest one (Windows). The id is lower-cased on Windows and macOS (case-insensitive file systems) and kept as is on Linux. A synced vault has a different id per device when its path differs, which is harmless: logs are per device.
- **Node version:** 3.2.10 needs Node ≥ 14. Obsidian's oldest supported Electron (18) has Node 16.
- **CLI transport:** unchanged. `observability.logLevel` works with spawned TCP (Windows) and spawned stdio (macOS/Linux), as `dist/client.js:769` and `:3536-3539` show.
- **Open log folder:** `shell.openPath` opens Finder, Explorer or the desktop's file manager. On Linux without a file manager it resolves with an error string, and the plugin shows it as a notice.

### Evidence table

`path:line` values as built (2026-11-29).

| Requirement (spec) | Code | Test |
| --- | --- | --- |
| DL: Every log line has a time, a level and a source | `src/core/diagnostics/format.ts:52` (`formatEntry`), `src/core/diagnostics/logger.ts:58` (`forSource`) | `tests/diagnostics-format.test.cjs`, `tests/diagnostics-logger.test.cjs` |
| DL: The log level filters what is logged | `src/core/diagnostics/levels.ts:18` (`isEnabled`), `src/core/diagnostics/settings.ts:19` | `tests/diagnostics-logger.test.cjs`, `tests/settings-sections.test.cjs` |
| DL: A level change applies at once | `src/core/diagnostics/service.ts:108` | `tests/diagnostics-service.test.cjs`, manual check 8.3 |
| DL: A level change reaches the Copilot CLI at its next start | `src/main.ts:393` (`observability`), `src/ui/settings/diagnostics-section.ts:17` (description) | `tests/model-catalog.test.cjs`, `tests/settings-tab.test.cjs`, manual check 8.4 |
| DL: Tokens and credentials never reach the log | `src/core/diagnostics/redact.ts:32`, `:51`; `src/core/diagnostics/logger.ts:140` | `tests/diagnostics-redact.test.cjs`, `tests/diagnostics-logger.test.cjs`, `tests/model-catalog.test.cjs` (token in a start error) |
| DL: The log file is outside the vault by default, one per vault | `src/adapters/node/log-paths.ts:30` (`sanitizeFileName`), `:39` (`vaultPathId`), `:66` (`defaultLogFilePath`); `src/main.ts:775` (base path) | `tests/log-paths.test.cjs`, `tests/settings-plugin.test.cjs`, manual check 8.2 |
| DL: The user can set the log-file path | `src/adapters/node/log-paths.ts:73`; `src/core/diagnostics/service.ts:109` (debounce), `:118` (`applyPath`); `src/ui/settings/diagnostics-section.ts:47` (placeholder) | `tests/log-paths.test.cjs`, `tests/diagnostics-service.test.cjs`, `tests/settings-tab.test.cjs`, manual check 8.6 |
| DL: The log file rotates by size | `src/adapters/node/file-log-sink.ts:115` (`rotate: 3`, `size: '5M'`) | `tests/file-log-sink.test.cjs` (real library), manual check 8.7 |
| DL: An unwritable log file is reported once … | `src/adapters/node/file-log-sink.ts:107` (folder check), `:116` (`error` event), `:168`; `src/core/diagnostics/service.ts:149`; `src/main.ts:784` (notice) | `tests/file-log-sink.test.cjs`, `tests/diagnostics-service.test.cjs`, `tests/settings-plugin.test.cjs`, manual check 8.5 |
| DL: Errors and warnings also show in the developer console | `src/core/diagnostics/console-sink.ts:33` | `tests/diagnostics-console-sink.test.cjs`, manual check 8.5 |
| DL: Logging never breaks or blocks the plugin | `src/core/diagnostics/logger.ts:132`, `src/core/diagnostics/format.ts:25`, `src/adapters/node/file-log-sink.ts:139` (1 MB cap) | `tests/diagnostics-logger.test.cjs`, `tests/diagnostics-format.test.cjs`, `tests/file-log-sink.test.cjs` |
| DL: Pending lines are written when the plugin unloads | `src/adapters/node/file-log-sink.ts:77`, `src/core/diagnostics/service.ts:96`, `src/main.ts:463` | `tests/file-log-sink.test.cjs`, `tests/settings-plugin.test.cjs` |
| DL: Messages the plugin already reports are logged | the call sites in *Replacing the console calls*, e.g. `src/main.ts:88` | `tests/cli-discovery.test.cjs`, `tests/model-catalog.test.cjs`, `tests/chat-turns.test.cjs`, `tests/settings-tab.test.cjs` |
| DL: The Diagnostics section offers the log settings … | `src/ui/settings/diagnostics-section.ts:25`, `:60`; `src/main.ts:795` (`openLogFolder`); `src/adapters/electron/shell.ts:22` | `tests/settings-tab.test.cjs`, `tests/settings-plugin.test.cjs`, `tests/electron-shell.test.cjs`, manual checks 8.8 and 8.9 |
| PS: The settings tab has one section per capability (MODIFIED) | `src/main.ts:165` | `tests/settings-tab.test.cjs`, manual check 8.9 |
| PS: Buttons follow one style rule (MODIFIED) | `src/ui/settings/diagnostics-section.ts:60` | `tests/settings-tab.test.cjs`, manual check 8.9 |
| RC: The CLI starts with the plugin's log level | `src/main.ts:393`, `src/core/diagnostics/levels.ts:25` | `tests/model-catalog.test.cjs`, `tests/diagnostics-levels.test.cjs`, `tests-integration/cli-log-level.test.cjs` |

### Test plan

1. **Baseline first**, against today's code and before any call site moves. These requirements sit next to the replaced calls and have no test today:
   - runtime-connection "The plugin finds the Copilot CLI": macOS well-known path first, then `which copilot`; with `fs`, `child_process` and `process.platform` stubbed.
   - runtime-connection "A missing CLI is reported and nothing starts".
   - runtime-connection "A failed CLI start is reported and the plugin still loads": a notice with the error, no catalog load.
   - runtime-connection "The connection loads a model catalog", scenario "Catalog fails to load at start": a notice that names Retry.
   - runtime-connection "The CLI is stopped when the plugin unloads".
   - chat-session: a session that can't be created fails the turn with "Failed to create session" in the chat.
   - vault-context: when reading the active note fails, the message is still sent without it.
   - These go into a new `tests/cli-discovery.test.cjs` and into `tests/model-catalog.test.cjs` and `tests/chat-turns.test.cjs`. The missing-CLI case lives in `cli-discovery`, because `model-catalog` doesn't stub the PATH lookup and would find a real CLI on the machine.
2. **Core:** levels, redaction (each pattern, positive and negative), format, logger (filtering, sources, startup buffer and `takeBuffer`, never throws, sinks see only redacted lines), console sink, section read and validation, service (fake timers: level at once, path debounced, swap order, stale-attempt failures ignored, failure → console `all` + one event, recovery).
3. **Adapters:**
   - `log-paths` for darwin, win32 and linux, with and without the env variables, sanitising, and the vault id (two folders with the same name give different files, the same folder gives the same file, case and trailing separators on win32 and darwin, no base path gives `<vault>.log`).
   - `file-log-sink`:
     - *Real library against a temp dir, `size: '1K'`:* names `.1`–`.3`, a fourth rotation drops the oldest, a file over the size rotates on open, one write is never split, a custom path gets `.1` on its full name. Also no file or folder appears outside the temp dir: a regression check for the `maxFiles` pitfall.
     - *Fake stream:* an `error` event → `onFailure` once with the pending records; a `warning` → `onWarning`; the 1 MB cap with its dropped line; `close()` waits for `finish` with the cap.
     - A custom path into a missing folder fails before any stream is created.
   - `electron/shell` with a stubbed `electron`.
4. **Wiring:**
   - `model-catalog.test.cjs`: the client options carry `observability.logLevel` per level, and a level change creates no new client.
   - `settings-tab.test.cjs`: four headings, the Diagnostics controls, the placeholder and descriptions, the button style.
   - `settings-plugin.test.cjs`: the unwritable notice once; unload closes.
   - Every test that loads `main.ts` or `chatView.ts` stubs `./adapters/node/file-log-sink`, `./adapters/node/log-paths` and `./adapters/electron/shell` (AGENTS.md pitfall).
5. **Integration (opt-in):** `tests-integration/cli-log-level.test.cjs` starts the real CLI with each of `error`, `warning`, `info` and `debug` through `observability.logLevel` and checks that it starts and lists models. This confirms the installed CLI accepts every mapped value.

## Risks / Trade-offs

- [The library doesn't run in Obsidian's renderer as it does in Node] → Its imports are Node built-ins the renderer provides. The first manual check (8.2) loads the built plugin in the dev vault and finds the file, before the rest of the checks.
- [A library update changes rotation behaviour or naming] → Pinned to 3.2.10. The temp-dir tests check names and rotation against the real library, so an update that changes them fails `npm test`.
- [The `maxFiles` mode's default naming with absolute paths writes into the working directory] → Classical mode with a full-path generator only. A test checks that nothing is written outside the temp dir. ADR 0015 and AGENTS.md don't need it: the library is used in one file.
- [Quitting Obsidian can lose lines still in the stream's memory buffer] → Usually none, since writes finish within milliseconds. Disabling the plugin closes the stream fully. Accepted.
- [A redaction pattern misses a secret format] → The patterns cover the formats this plugin handles: GitHub tokens, Authorization headers, env and MCP config. Structural redaction catches secret-named keys whatever their value looks like. `addSecret` is the hook for known values. New formats get a pattern and a test in the change that brings them.
- [A pattern redacts too much] → Negative tests. Redacting a harmless value costs readability, not safety.
- [Moving or renaming a vault leaves its old log files behind (ADR 0016)] → Each location's files are bounded by rotation (about 20 MB). "Open log folder" shows them. Cleaning up old files is not planned.
- [Info lines no longer show in the developer console] → The log file has them, and "Open log folder" finds it. When the file fails, the console gets everything.
- [Discovery logs normal fallbacks as errors] → Kept unchanged on purpose (no level changes beyond the mapping); a known-gaps row for runtime-connection 4a.
- [`--log-level debug` makes the SDK write `[copilot-sdk]` lines to Obsidian's stderr] → They are harmless and invisible to users; recorded with the 4b row.

## Migration Plan

- No settings migration: two new keys with defaults, and `SETTINGS_VERSION` stays 2.
- `npm install` picks up the new dependency. CI's `npm ci` uses the updated lock file.
- On the first start after the update, the default log folder is created and the file starts. Nothing in the vault changes.
- Rollback: an older plugin version ignores `logLevel` and `logFilePath` and keeps them as unknown keys (ADR 0013). The log files stay in the OS log folder until the user deletes them.

## Open Questions

- Should the "Log-file path" description also show the current failure, so the reason stays visible after the notice is gone? This can be added later without changing the specs' notice behaviour.
