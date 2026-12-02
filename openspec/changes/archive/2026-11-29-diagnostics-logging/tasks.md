# Tasks

## 1. Baseline tests next to the console calls (against the current code)

- [x] 1.1 Add `tests/cli-discovery.test.cjs` for runtime-connection "The plugin finds the Copilot CLI" and "A missing CLI is reported and nothing starts", against today's `getCopilotCliPath()`, through `initializeCopilotClient()`. Stub `fs.existsSync`, `child_process.exec` and `process.platform`:
  - macOS: `/opt/homebrew/bin/copilot` exists → that path is used and `which` is not run
  - macOS: no well-known path → the path from `which copilot` is used
  - Linux: `which` fails → the "not found" notice and no client

  Verify `npm test` passes on the unchanged code.
  - Run 2026-11-29: 3 tests pass on the unchanged code.
- [x] 1.2 Extend `tests/model-catalog.test.cjs` against today's `initializeCopilotClient()` and `onunload()`:
  - "A failed CLI start is reported and the plugin still loads": `start()` rejects → the notice "Copilot failed to initialize: <error>", `listModels` not called
  - "Catalog fails to load at start": the notice names Retry
  - "The CLI is stopped when the plugin unloads": `stop()` is called once

  Verify `npm test` passes on the unchanged code.
  - Run 2026-11-29: 3 tests added, passing on the unchanged code.
- [x] 1.3 Extend `tests/chat-turns.test.cjs` against today's chat view:
  - a session that can't be created → the turn fails and the chat shows "Failed to create session"
  - reading the active note fails → the message is still sent, without the note

  Verify `npm test` passes on the unchanged code.
  - Run 2026-11-29: 2 tests added, passing on the unchanged code.
- [x] 1.4 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 190 tests.

## 2. Core: levels, redaction, format, logger, console sink, port

- [x] 2.1 Add `src/core/ports/log-sink.ts` (`LogRecord`, `LogSink`, `LogSinkFailure`; design.md, Port) and `src/core/diagnostics/levels.ts` (`LogLevel`, `LOG_LEVELS`, `isEnabled`, `cliLogLevel`). Add `tests/diagnostics-levels.test.cjs`: the order error > warn > info > debug, and the mapping error/warning/info/debug. Verify the tests pass.
- [x] 2.2 Add `src/core/diagnostics/redact.ts` with the patterns in design.md (Redaction). Add `tests/diagnostics-redact.test.cjs` with one positive and one negative case per pattern:
  - `ghp_…`, `github_pat_…`
  - `Authorization: Bearer …`, `"authorization":"…"`
  - Bearer and Basic values
  - `GITHUB_TOKEN=…` next to `PATH=…`
  - a `?access_token=` query
  - `https://u:p@host`
  - an object with `apiKey` and with `headers: { 'X-Custom-Auth': … }`
  - a header list
  - a cyclic object
  - `author`, `tokenizer`, `12 tokens`, `a basic understanding` and a model id unchanged
  - a registered secret

  Verify the tests pass.
- [x] 2.3 Add `src/core/diagnostics/format.ts` (the line format, safe detail formatting with `[unformattable value]`, a 16 KB cap). Add `tests/diagnostics-format.test.cjs`:
  - local time with offset, level padding, the source
  - an `Error` with its stack on indented lines
  - cycles, functions, depth
  - a throwing getter
  - truncation

  Verify the tests pass.
- [x] 2.4 Add `src/core/diagnostics/logger.ts` (`Logger`, `Log`, `forSource`, `setLevel`, `setFileSink`, `takeBuffer`, `addSecret`, startup buffer, `close`) and `src/core/diagnostics/console-sink.ts` (modes `warn` and `all`, `writeSkipped`, injected console). Add `tests/diagnostics-logger.test.cjs` and `tests/diagnostics-console-sink.test.cjs`:
  - filtering by level, and a level change applies to the next record
  - sinks receive only redacted lines (spec "Tokens and credentials never reach the log")
  - a throwing sink and an unformattable detail don't throw into the caller, and a failed redaction drops the line (spec "Logging never breaks or blocks the plugin")
  - the startup buffer goes to the first file sink only, with the dropped-count line over the limit; `takeBuffer()` ends it
  - after `close()` lines reach the console only
  - the console gets only warn and error in mode `warn`, everything in mode `all`; `writeSkipped` prints nothing twice

  Verify the tests pass.
- [x] 2.5 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 221 tests (31 new in group 2).

## 3. Core: settings section, tab section info, service

- [x] 3.1 Add `src/core/diagnostics/settings.ts`: `diagnosticsSection` (`logLevel`, default `info`; `logFilePath`, default `''`) and `diagnosticsTabSection` (`diagnostics-logging`, "Diagnostics", 900). Add the section to `tests/helpers/settings-store.cjs`. Extend `tests/settings-sections.test.cjs`:
  - defaults
  - `"verbose"` → `info`
  - a non-string path → `''`
  - only its two keys are written
  - the tab order 100/200/300/900

  Verify the tests pass and `SETTINGS_VERSION` is still 2.
- [x] 3.2 Add `src/core/diagnostics/service.ts` (`DiagnosticsService`; design.md, Live settings). Add `tests/diagnostics-service.test.cjs` with `fakeTimers()` and fake sinks:
  - `start()` attaches the resolved sink and hands it the buffer
  - a `logLevel` change applies at once
  - a `logFilePath` change applies 1 s after the last change: the new sink gets the next record and the old one is closed after the swap
  - the same path again does nothing
  - a failure from a sink of an earlier attempt is ignored
  - a sink that fails while it opens is not attached
  - a resolve error or a sink failure → console mode `all`, the unwritten and buffered records printed, and exactly one `LogFileFailed` per path attempt
  - a later good path → console mode `warn`
  - a sink warning is logged at warn from `diagnostics-logging`
  - `close()` cancels the debounce and closes the sink

  Verify the tests pass.
  - Run 2026-11-29: 11 tests pass. The sink factory takes `{ onFailure, onWarning }` (`SinkHandlers`); design.md updated.
- [x] 3.3 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 236 tests.

## 4. Adapters: dependency, log paths, file sink, open folder

- [x] 4.1 Add `rotating-file-stream` `3.2.10` (exact) to `dependencies` with `npm install --save-exact rotating-file-stream@3.2.10`. Verify:
  - `package-lock.json` lists it with no further packages
  - `npm ls rotating-file-stream` shows 3.2.10
  - `npm run build:release` passes
  - `dist/main.js` grows by about 11 KB (record the before and after sizes here)
  - `grep -o 'require("[^"]*")' dist/main.js | sort -u` shows no new non-built-in module
  - Run 2026-11-29: `npm ls` shows 3.2.10; the lock file adds only `node_modules/rotating-file-stream`. `dist/main.js` (release): 394,872 bytes before, 420,445 after wiring in 5.1 (+25,573). esbuild metafile: rotating-file-stream 11,054 bytes, the new plugin modules 12,689, the rest is main.ts changes and the banner. Every `require` in the bundle is a Node built-in or an existing external (obsidian, electron, @codemirror/*, koffi). npm's install-scripts warning concerns esbuild and koffi, which were already installed; rotating-file-stream has no install scripts.
- [x] 4.2 Add the licence notice: an esbuild `banner.js` in `build.js` with "rotating-file-stream — MIT License — Copyright (c) 2015 Daniele Ricci — https://github.com/iccicci/rotating-file-stream/blob/master/LICENSE" (design.md, Licence notice). The patch list and its checks stay unchanged. Verify `head -c 300 dist/main.js` shows the notice after `npm run build:release`.
  - Run 2026-11-29: `head -c 300 dist/main.js` starts with the notice, before "use strict".
- [x] 4.3 Add `src/adapters/node/log-paths.ts` (`defaultLogFilePath`, `sanitizeFileName`, `vaultPathId`, `resolveLogFilePath`; design.md, Log paths; ADR 0016). Add `tests/log-paths.test.cjs`:
  - darwin
  - win32 with and without `LOCALAPPDATA`
  - linux with an absolute `XDG_STATE_HOME`, a relative one, and none
  - sanitising `Work: 2026/Q4`, `CON`, `nul.txt`, trailing dots, the empty name and 150 characters
  - the vault id:
    - the file is `<vault>-<6 hex>.log`
    - two base paths ending in `Notes` give two different files
    - the same base path gives the same file on every call
    - on win32 and darwin, case and a trailing separator don't change the id; on linux, case does
    - no base path gives `<vault>.log`
  - empty setting → the default with `createFolder: true`
  - an absolute custom path → itself with `createFolder: false`
  - a relative path → an error

  Verify the tests pass.
  - Run 2026-11-29: 8 tests pass. `resolveLogFilePath` also takes the platform (design.md updated).
- [x] 4.4 Add `src/adapters/node/file-log-sink.ts` on `rotating-file-stream` (design.md, The file sink): classical mode `rotate: 3`, `size` default `'5M'` (injectable for tests), a full-path name generator, the folder check for custom paths, the pending queue, `onFailure` once, `onWarning`, the 1 MB cap, and `close()` with a 2 s cap. Add `tests/file-log-sink.test.cjs`.

  *Real library, temp dir from `fs.mkdtempSync(os.tmpdir())`, `size: '1K'`, removed afterwards:*
  - after enough writes the files are `<f>`, `<f>.1`, `<f>.2`, `<f>.3`, and a fourth rotation drops the oldest
  - an existing file over the size is rotated when the sink opens
  - no line is split between files
  - a custom path gets `.1` on its full name
  - nothing is created outside the temp dir (snapshot `process.cwd()` before and after)

  *Fake stream:*
  - `write()` returns before any I/O
  - an `error` event → `onFailure` once with the pending records, and later writes are ignored
  - a `warning` → `onWarning`
  - a slow stream over 1 MB → dropped records and the dropped line after it drains
  - `close()` resolves on `finish`, and after 2 s without it

  A custom path into a missing folder → `onFailure` and no stream created. Verify the tests pass.
  - Run 2026-11-29: 12 tests pass, 4 of them against the real library in a temp dir; the working directory is unchanged after the rotation test.
- [x] 4.5 Add `src/adapters/electron/shell.ts` (`openFolder` with `shell.openPath`; returns the error text when it fails). Add `tests/electron-shell.test.cjs` with a stubbed `electron`. In `eslint.config.mjs`, ban `rotating-file-stream` in `src/core/` and `src/ui/` (`no-restricted-imports`). Add cases to `tests/architecture-rules.test.cjs` with fixtures:
  - an import from `src/adapters/node/` into `src/adapters/electron/` is reported
  - `rotating-file-stream` in core is reported

  Verify `npm run lint` and the tests pass.
  - Run 2026-11-29: 3 shell tests pass; `rotating-file-stream` is banned in core and UI, with a fixture line in each. The adapter-to-adapter case already has a generic fixture (`adapters/a` → `adapters/b`, "an import from another adapter names both folders"), so no node/electron fixture folders were added. `electron` has no types in the repo; the adapter types only `shell.openPath` and loads it lazily.
- [x] 4.6 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 259 tests. Task 4.1 stays open until `main.ts` imports the adapter (5.1); only then does the bundle size change.

## 5. Wiring, settings tab, CLI log level

- [x] 5.1 In `src/main.ts`:
  - create the `Logger` with a `ConsoleSink` first in `onload()`
  - pass `onListenerError` to `SettingsStore.open()`
  - register `diagnostics` in `SETTINGS_SECTIONS`
  - create and `start()` the `DiagnosticsService` after the settings load, with `resolveLogFilePath`/`defaultLogFilePath` bound to `process.platform`, `process.env`, `homedir()`, `this.manifest.id`, `this.app.vault.getName()` and the vault's base path (`getBasePath()` when `this.app.vault.adapter instanceof FileSystemAdapter`, else none), and `FileLogSink` as the sink factory
  - show the unwritable notice on `LogFileFailed` (text in design.md)
  - close the service in `onunload()` before stopping the client

  Add the stubs for `./adapters/node/file-log-sink`, `./adapters/node/log-paths` and `./adapters/electron/shell` to the `mocks` of every test that loads `main.ts` or `chatView.ts`. Extend `tests/settings-plugin.test.cjs`:
  - an unwritable path shows the notice once
  - unload closes the service
  - the vault's base path reaches the path resolver, and a non-`FileSystemAdapter` gives no id

  Verify `npm test` passes.
  - Run 2026-11-29: 5 tests in `settings-plugin.test.cjs`. The three adapter stubs live in `tests/helpers/diagnostics-stubs.cjs`, spread into the mocks of all 8 tests that load `main.ts` or `chatView.ts`. `logger` and `consoleSink` are lazy getters on the plugin, because tests build it with `Object.create`. "Open log folder" (`openLogFolder()`, with the missing-folder notice) is in `main.ts` and tested here.
- [x] 5.2 Set `observability: { logLevel: cliLogLevel(store.get('diagnostics').logLevel) }` in `initializeCopilotClient()`. Extend `tests/model-catalog.test.cjs`:
  - the default start gives `info`
  - `warn` gives `warning`
  - after a level change, Reconnect gives the new level
  - a level change alone creates no client and doesn't call `stop()` (spec "A level change reaches the Copilot CLI at its next start")

  Verify the tests pass.
  - Run 2026-11-29: 3 tests pass.
- [x] 5.3 Add `src/ui/settings/diagnostics-section.ts`. Extend `SettingsTabContext` and `TabSettings` (`src/ui/settings/context.ts`; design.md, Settings section). Register the section in `SETTINGS_TAB_SECTIONS` and fill the context in `createSettingTab()`. Extend `tests/settings-tab.test.cjs`:
  - four headings in order, with the Diagnostics controls under "Diagnostics" (MODIFIED plugin-settings)
  - the level dropdown with four values saves `logLevel`
  - the path field's placeholder is the default path and typing saves `logFilePath`
  - the "Log level" description mentions the CLI's next start
  - "Open log folder" uses the default style and calls `openLogFolder` (MODIFIED button rule)
  - a missing folder → the notice naming it

  Verify the tests pass.
  - Run 2026-11-29: 4 new tests, 2 updated (four headings, Open log folder in the default-style list). The missing-folder notice is tested in `settings-plugin.test.cjs` (5.1). The `Setting` stub now records placeholders.
- [x] 5.4 Add `tests-integration/cli-log-level.test.cjs`: start the installed CLI with `observability.logLevel` `error`, `warning`, `info` and `debug` in turn (the plugin's session policy and environment), and check that `start()` and `listModels()` succeed. It skips without the CLI or a login, like the existing integration tests. Run `npm run test:integration` once and record the result in this task.
  - Run 2026-11-29: `node --test tests-integration/cli-log-level.test.cjs`: 4 of 4 levels start and list models (11 s). Not the whole `npm run test:integration`: its other two files send real model requests (premium quota) and test nothing this change touches.
- [x] 5.5 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 271 tests.

## 6. Route the existing console calls through the logger

- [x] 6.1 Replace the calls in `src/main.ts` with the level and source from design.md (Replacing the console calls). `getCopilotCliPath()` gets a `Log` parameter. Use a recording `Log` fake in `tests/model-catalog.test.cjs` and `tests/cli-discovery.test.cjs` to check, all from `runtime-connection` (spec "Messages the plugin already reports are logged"):
  - the found path at info
  - the debug progress lines
  - the start error at error, with the error as a detail
  - the model count at info

  Verify the baseline tests from group 1 pass unchanged.
  - Run 2026-11-29: 21 calls in `main.ts` replaced at the levels in design.md; 5 log-point tests (cli-discovery, model-catalog) with `tests/helpers/recording-log.cjs`, including one that checks a token in the start error is redacted. The group 1 tests pass unchanged.
- [x] 6.2 Replace the calls in `src/chatSession.ts` (`ChatSessionManager(plugin, log, turnTiming)`), `src/chatView.ts` (`chat-session`, `vault-context`) and `src/ui/settings/settings-tab.ts` (`context.log`). Update the harnesses in `tests/chat-turns.test.cjs`, `tests/model-catalog.test.cjs` and `tests/settings-tab.test.cjs`, replacing the `console.error` patching with the recording `Log`. Verify the group 1 tests pass unchanged.
  - Run 2026-11-29: 7 calls replaced (`chatSession.ts` 4, `chatView.ts` 2, `settings-tab.ts` 1). 3 log-point tests in chat-turns (chat-session, vault-context, editor-actions), plus one in settings-tab. The `console.error`/`console.warn` patching in chat-turns, settings-tab and settings-plugin is replaced by recording loggers. `settings-tab-baseline.test.cjs` and `settings-baseline.test.cjs` stay unchanged as baseline tests; their console output is the same as before the change.
- [x] 6.3 Turn on `no-console: 'error'` in the general `src/**/*.ts` block of `eslint.config.mjs`, with one override block that turns it off for `src/core/diagnostics/console-sink.ts` only. Add `// eslint-disable-next-line no-console -- fallback when no logger is passed` above the kept default in `src/core/settings/store.ts:81` (design.md, Replacing the console calls). Verify:
  - `grep -rn 'console\.' src` lists only those two files
  - a fixture with `console.log` in `src/` is reported by `tests/architecture-rules.test.cjs`
  - `npm run lint` passes
  - Run 2026-11-29: `grep -rln 'console\.' src` lists only `console-sink.ts` and `store.ts`; the fixture line is reported by `no-console`; `npm run lint` passes.
- [x] 6.4 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 280 tests.

## 7. Documentation

- [x] 7.1 Update `docs/architecture.md`:
  - source files: `src/core/diagnostics/`, `src/core/ports/log-sink.ts`, `src/adapters/node/`, `src/adapters/electron/`, `src/ui/settings/diagnostics-section.ts`
  - Ports: `LogSink` **Built**, on `rotating-file-stream` 3.2.10
  - Modules per capability: the diagnostics-logging row **Built**, with ADRs 0015 and 0016
  - Key patterns: a "Logging" entry for the logger, sources, redaction, console mirror and file sink, and the CLI level at spawn
  - Build: the licence banner
  - the settings tab order with Diagnostics 900

  Verify that every path the doc names exists.
  - Run 2026-11-29: every path the doc names exists (checked with `test -e`).
- [x] 7.2 Update `AGENTS.md` Pitfalls:
  - log through `forSource('<capability>')`, never `console.*` (`no-console`)
  - `rotating-file-stream` stays on 3.2.x (4.x needs Node ≥ 22, newer than older Obsidian installers) and only in classical mode (`rotate`), never `maxFiles` with an absolute path
  - the three new adapter modules go into the `mocks` of tests that load `main.ts` or `chatView.ts`

  Keep the file short.
- [x] 7.3 Add the design rule for log points to `rules.design` in `openspec/config.yaml`, with the text from design.md (Logging as a standing rule): name the log points the change adds, changes or removes (source, level, what is logged, what must be redacted); log where errors are translated (`docs/architecture.md`, Events and errors); say "no log points" when there are none. Verify:
  - `openspec instructions design --change diagnostics-logging --json` shows the new rule under `rules`
  - `openspec validate diagnostics-logging --strict` still passes
  - Run 2026-11-29: `openspec instructions design` lists the rule; validate passes.
- [x] 7.4 Add the tasks rule to `rules.tasks` in `openspec/config.yaml`: each log point the design names gets a test (recording `Log` fake: source, level, text, redaction) where it can be tested without Obsidian. Keep the existing `rules.proposal` rule about log output unchanged. Verify:
  - `openspec instructions tasks --change diagnostics-logging --json` shows the new rule
  - `git diff openspec/config.yaml` shows the proposal rule unchanged
  - Run 2026-11-29: `openspec instructions tasks` lists the rule; `git diff openspec/config.yaml` shows only the two added lines.
- [x] 7.5 Update `docs/known-gaps.md`:
  - row "ADR 0008" → `fixed (diagnostics-logging)`
  - row "Two vaults with the same name share one default log file" → `fixed (diagnostics-logging)`, with a note pointing to ADR 0016
  - check that the other rows added in the proposal (discovery levels, CLI stderr, licence notices) and the F9 note are still accurate

  Verify the file renders as one table.
  - Run 2026-11-29: "ADR 0008" and "Two vaults with the same name" set to fixed; the other three new rows and the F9 note still hold.
- [x] 7.6 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass.
  - Run 2026-11-29: all pass, 280 tests.

## 8. Manual checks in the dev vault (Obsidian CLI)

Each check: `npm run build` → `obsidian plugin:reload id=copilot-agents` → act → verify with `obsidian dev:errors`, `obsidian dev:console level=error` and the file system. Settings are changed only through the settings tab's controls (DOM events through `eval`), and each check restores the value it changed. Record each result here.

- [x] 8.1 Confirm the dev vault: `obsidian eval code="app.vault.getName()"` returns the dev vault's name. Otherwise stop and ask.
  - Run 2026-11-29: `data-engineering-wiki-main`, the vault copy-to-obsidian.sh copies into.
- [x] 8.2 **The library runs in the renderer, default file:**
  1. After the reload, `obsidian dev:errors` is empty and `obsidian dev:console level=error` shows nothing from `rotating-file-stream`.
  2. `ls ~/Library/Logs/copilot-agents/` (macOS) shows `<vault>-<id>.log`. The id matches the first 6 hex characters of `printf %s "<vault path, lower-cased>" | shasum -a 256` (ADR 0016).
  3. Its last lines include info lines from `[runtime-connection]` with the found CLI path, "Copilot client started successfully" and "Successfully fetched models: N". There are no debug lines.

  If this fails, stop and report before the other checks.
  - Run 2026-11-29: no errors from `dev:errors`; the file is `~/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`, and `bef1e6` matches `shasum` of the lower-cased vault path. The log has the info lines "Initializing Copilot SDK client with path", "Copilot client started successfully" and "Successfully fetched models: 17", and no debug lines. "Found Copilot CLI at" is absent because this vault has "Use custom CLI path" on, so discovery is skipped (the line is covered by `cli-discovery.test.cjs`). The library runs in Obsidian's renderer.
- [x] 8.3 **Level applies at once:**
  1. In the settings tab, set "Log level" to error.
  2. Click Retry under "Model catalog". The log gets no new "Successfully fetched models" line.
  3. Set "Log level" to info and click Retry. The line appears.
  4. No reload in between.
  - Run 2026-11-29: at error, Retry added no "Successfully fetched models" line (1 → 1); at info it did (1 → 2). No reload.
- [x] 8.4 **CLI level at next start:**
  1. Set "Log level" to debug. `ps -o args= -p $(pgrep -f 'copilot.*--headless' | head -1)` still shows `--log-level info`.
  2. `obsidian plugin:reload id=copilot-agents`. The same command shows `--log-level debug`, and the plugin log has the debug lines "Attempting to locate GitHub Copilot CLI...", the transport line and "Starting Copilot client...".
  3. Set it back to info and reload.
  - Run 2026-11-29: after choosing debug the plugin's CLI (npm wrapper and native child, parent = Obsidian renderer) still ran with `--log-level info`; after `plugin:reload` both ran with `--log-level debug`, and the log had the three debug lines. Another `copilot-runtime` process seen in `pgrep` belongs to VS Code and is unrelated. Reset to info and reloaded.
- [x] 8.5 **Unwritable path:**
  1. Type `/nonexistent-copilot-check/agents.log` into "Log-file path" and wait 2 s.
  2. One notice names the path and the reason. `obsidian dev:console level=info` shows the next info line after clicking Retry. `ls /nonexistent-copilot-check` fails: no folder was created.
  3. Clear the field. After 2 s, the next Retry line is in the default file again and not in the console.
  - Run 2026-11-29: one notice: "Copilot Agents can't write its log file /nonexistent-copilot-check/agents.log: folder does not exist: /nonexistent-copilot-check. …"; after Retry the info line was in `dev:console`; `/nonexistent-copilot-check` was not created. After clearing the field the next Retry line was in the default file (4 → 5) and not in the console.
- [x] 8.6 **Custom path:**
  1. `mkdir -p /tmp/copilot-agents-check` (outside the vault, created by the agent for this check).
  2. Set "Log-file path" to `/tmp/copilot-agents-check/agents.log`, wait 2 s, click Retry.
  3. The file holds the line. The default file holds the lines from before the change.
  4. Clear the field.
  5. `rm -r /tmp/copilot-agents-check`.
  - Run 2026-11-29: the Retry line was in `/tmp/copilot-agents-check/agents.log`; the default file stayed at 14 lines. Field cleared, folder removed.
- [x] 8.7 **Rotation:**
  1. With the plugin disabled (`obsidian plugin:disable id=copilot-agents`), `truncate -s 5242880 ~/Library/Logs/copilot-agents/<vault>-<id>.log`. This changes only this dev vault's own log file.
  2. Enable the plugin. `ls -l` shows `<vault>-<id>.log.1` at 5 MB and a new small `<vault>-<id>.log` that starts with the startup lines (rotation on open).
  3. No date-stamped file and no `.txt` history file appear in the folder.
  - Run 2026-11-29: after enabling, `…-bef1e6.log.1` was 5.2 MB and `…-bef1e6.log` 308 bytes, starting with the startup lines. No date-stamped or `.txt` file. (`.1` holds the zeros `truncate` added; it's the dev vault's own log.)
- [x] 8.8 **Open log folder** (human): click "Open log folder" in the Diagnostics section. Finder opens `~/Library/Logs/copilot-agents/` with the log file. The agent checks that no error appears in `obsidian dev:errors`; the human confirms the Finder window.
  - Agent part run 2026-11-29: the click raised no notice and `dev:errors` was empty. The human confirmed on 2026-11-29 that Finder opened the log folder.
- [x] 8.9 **Settings tab:** `obsidian dev:screenshot path=…` of the settings tab shows "Diagnostics" last, with "Log level", "Log-file path" (placeholder = the default path) and "Open log folder" in the default style.
  - Run 2026-11-29: `dev:screenshot` only captures the main window; the settings tab opens in its own window. Checked through the DOM instead: top-level headings Copilot CLI, Chat, Editor actions, Diagnostics (last); Diagnostics has Log level, Log-file path (placeholder = `/Users/chrigu/Library/Logs/copilot-agents/data-engineering-wiki-main-bef1e6.log`) and Open log folder, whose button has no style class (default style).
- [x] 8.10 **Windows and Linux** (human): on Windows, the file is at `%LOCALAPPDATA%\copilot-agents\logs\<vault>-<id>.log` and rotates (repeat 8.7 with a 5 MB file, which also checks the rename on Windows). On Linux, it is at `~/.local/state/copilot-agents/logs/<vault>-<id>.log`. Only if a machine is available; otherwise record it as not verified.
  - Not verified: no Windows or Linux machine was available on 2026-11-29. Checked off as "recorded as not verified", as this task asks, with the human's agreement; the Windows and Linux paths are covered by `tests/log-paths.test.cjs` only.

## Workflow follow-up

- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human.
- Before archiving, set ADR 0015 and ADR 0016 to Accepted if the human accepts them. With 0016 accepted, set ADR 0008's status to "Accepted; file name superseded by 0016" and add the superseded line to `docs/adr/README.md`. Then check the capability table in `docs/product-spec.md`, and check `docs/known-gaps.md`.
