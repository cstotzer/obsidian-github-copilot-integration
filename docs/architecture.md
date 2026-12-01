# Architecture

How the plugin is built today. Where it is going is in `product-spec.md`; why it is built this way is in `adr/`. Update this file in the same change that alters the structure.

## Runtime model

The plugin runs inside Obsidian's renderer process. It does not call Copilot directly: `@microsoft/copilot-sdk` spawns the locally installed Copilot CLI as a separate process and talks to it over JSON-RPC (stdio on macOS/Linux, TCP on Windows). The CLI runs the agent loop, model calls and tools. See ADR 0002.

Runtime lifecycle (runtime-connection; `src/core/runtime/manager.ts`):

- **One owner.** `RuntimeManager` owns the CLI: it finds and prepares the launch through the `CliLauncher` port, starts one CLI process per `CopilotRuntime` (the SDK adapter), and publishes one `RuntimeState`: `stopped`, `starting`, `ready` (with the CLI path, how it was found, the CLI version and who is signed in), `missing` (no CLI found), `failed` (with the reason), `incompatible` (protocol or version not supported; the CLI is stopped) `signed-out` (nobody signed in; the CLI keeps running for "Check again") or `crashed` (the CLI exited on its own; with the exit, the last stderr lines and the restart). A failed start keeps no runtime.
- **Start step** (runtime-health-checks): prepare → start (the SDK's protocol check; a mismatch becomes `incompatible` through `CliProtocolMismatch`, with the version from `--version`) → `getStatus()` (below the SDK's `COPILOT_CLI_VERSION` → `incompatible`) → `getAuthStatus()` (`signed-out` or `ready`). The whole step is bounded at 30 s; then the CLI is ended and the state is `failed`. A failed check on a running CLI keeps `ready` with `versionError` or `authError`, each shown with its own text. A request that fails while `ready` checks the sign-in once.
- **One at a time.** Start, stop, Reconnect and the unload stop run in a small queue in core (`serial-queue.ts`). A Reconnect that has not yet begun its start is joined, so a double click starts one CLI.
- **Background start.** `onload()` registers the settings tab, view, ribbon icon and commands first, then calls `runtime.start()` without awaiting it. Chat messages and actions sent while Copilot starts wait for it (Stop or Escape cancels the wait). A request waits while the CLI is starting, while a start is queued, and while a Reconnect has not yet stopped the old CLI; `runtime.waiting` says so, and chat and actions then show "Copilot is starting". In any other state that isn't `ready`, they report that Copilot isn't running and point to Reconnect.
- **Settings apply without Reconnect.** A change to `cliPathOverride`, `cliPath`, `useLoginShellEnvironment`, `extraPathEntries` or the "Environment variables" restarts the CLI 1 s after the last change, when the CLI to start differs and no chat turn or action runs (`beginActivity()`). Otherwise the restart is pending, shown in the Copilot CLI section, and runs when the last turn or action ends.
- **Crash** (runtime-crash-recovery). The SDK adapter's `onExit` fires for an exit that neither `stop()` nor `forceStop()` caused. During the start step it makes the start `failed`. Afterwards, for the current runtime in `ready` or `signed-out`, the manager drops the runtime (`forceStop()` only), calls `onRuntimeLost`, which ends running chat replies and editor actions at once with "Copilot stopped unexpectedly" (`RuntimeLost` abort reason, `src/core/turn/run-turn.ts`; nothing is sent again, sessions are forgotten without `disconnect()`), sets `crashed`, logs the error with the last stderr lines, and schedules a queued start: 3 restarts within 10 minutes, after 2 s, 10 s and 30 s (`crash-policy.ts`). Requests wait while a restart is scheduled. Reconnect, `stop()` and the unload cancel it; Reconnect starts the count again.
- **CLI stderr and left-behind CLIs** (runtime-crash-recovery, [ADR 0018](adr/0018-end-only-processes-the-plugin-can-prove-it-started.md)). The SDK adapter finds the spawned child while `start()` runs, logs each stderr line at debug (cut at 2 KB, redacted), keeps the last 50 per process, and records the process in a PID file next to the default log file (`<vault>-<id>.cli-pids.json`, outside the vault), removing it at the exit. Before the first start after load, the launcher's sweep ends each recorded process that still runs only when its image and its start time (±2 s) match the record (`leftovers.ts`); otherwise it is kept and logged. Every entry is then removed.
- **Unload.** `shutdown()` ends every waiting session request (`RuntimeNotRunning`), cancels chat turns, closes chat sessions, then stops the CLI and ends it after 5 s. The SDK adapter's stop waits for the CLI process's exit event, so the exit is logged before the log file closes afterwards. Obsidian does not await `onunload()` (known gaps).

Copilot CLI environment and discovery (`src/adapters/node/cli-launch.ts`, [ADR 0017](adr/0017-cli-environment-policy.md); details in the design of `cli-environment-and-discovery`). Read once per CLI start, including Reconnect and settings restarts:

- **Environment source:** on macOS and Linux the user's login shell (`$SHELL -i -l -c`, `env -0` between random markers, 10 s limit with a process-group kill; `src/adapters/node/login-shell-env.ts`), unless "Use login shell environment" is off. On Windows Obsidian's environment with `Path` rebuilt from the registry (machine, user, then Obsidian-only entries) through `reg.exe` (`src/adapters/node/windows-registry-path.ts`). On failure, or with the login shell off, Obsidian's environment with the known install folders first on `PATH`; Status names the source and the reason.
- **Merge** (`src/core/runtime/environment.ts`): everything passes except a denylist of Electron, Chromium and Node controls (`ELECTRON_*`, `CHROME_*`, `NODE_OPTIONS`, `NODE_DEBUG`, Node's IPC variables) and the plugin's marker; then "Extra PATH entries" first on `PATH`, then "Environment variables" (secret storage) last. Obsidian's own `process.env` is never changed. The log has variable names, never values.
- **Discovery order** (`src/core/runtime/discovery.ts`): the path override; `copilot` on the resolved `PATH` (on Windows each `PATHEXT` extension, never `.ps1`); the known folders: macOS `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`; Linux `~/.local/bin`, `/usr/local/bin`, Linuxbrew, `/usr/bin`; Windows `%LOCALAPPDATA%\GitHubCopilotCLI`, WinGet `Links`, the npm prefix (`npm_config_prefix`, `.npmrc`, `%APPDATA%\npm`), scoop. Not found names Flatpak and Snap Obsidian as unsupported.
- **Native binary first:** when the hit (or the override) is the npm loader or a Windows `.cmd`/`.bat`/`.ps1` shim, the native `copilot-<os>-<arch>` binary of the same install is started (nested, then hoisted; `linuxmusl` first on musl). Without one, a `.cmd` shim is started through `cmd.exe` (Build), a POSIX loader symlink is started as is, and a `.js` path or a `.ps1` is reported as `failed`.

Session policy (ADR 0009, interim until `tool-permissions`):

- **Tools are denied:** every session (chat and editor actions) uses `denyAllTools`, which rejects each tool permission request with feedback that tools are not available. Nothing calls `approveAll`.
- **Working directory:** the CLI process and every session run in an empty, plugin-owned directory outside the vault, created before the CLI starts (macOS `~/Library/Application Support/copilot-agents/workspace`, Windows `%LOCALAPPDATA%\copilot-agents\workspace`, Linux `$XDG_STATE_HOME/copilot-agents/workspace`). If it cannot be created, the CLI is not started.

## Source files

- **`src/main.ts`** — Plugin entry point and composition root. `CopilotPlugin` (extends Obsidian `Plugin`) creates the logger first (`logger`, `consoleSink`; lazy getters), opens the settings store (`loadSettings()`) with the list of settings sections and the logger for listener errors, then starts the `DiagnosticsService` (`startDiagnostics()`) with the file sink and the default log path for this vault. `createRuntime()` wires the `RuntimeManager` to the Node launcher and the SDK adapter; `onRuntimeStateChanged()` shows the start notices and loads the model catalog when the runtime is ready. It registers the settings tab sections and builds the tab's context (store, runtime state, model catalog, Retry, Reconnect, confirmation dialog). It also holds the action modal and `executeAction()` (session through the runtime, streaming, text insertion). Registers the inline edit command and the "Send to Copilot Chat" context menu, then starts the runtime in the background.
- **`src/chatView.ts`** — Sidebar chat panel (`ItemView`). It shares the store's chat data with every other chat view and keeps its own current conversation. The toolbar (new conversation, the verbose toggle, the context note), the input with Send/Stop, the model picker and the selection chip stay here. It keeps one `MessageView` (`src/ui/chat/`) per shown message and passes it the Copy and Insert callbacks (the clipboard, and `insertIntoDocument`); it does not render messages itself. Each reply is a `ReplyTranscript` (core); the status line and the todo list sit between the messages and the input. It follows new content only within 40 px of the bottom. `setContextAndFocus()` takes text from the context menu and shows a dismissible chip above the input.
- **`src/core/turn/`** — `run-turn.ts`: `runTurn()` sends one prompt on the `CopilotSession` port and waits for the turn to end (completed, cancelled, failed or inactive), with a per-turn event subscription. It passes every `TurnEvent` to `onEvent` and the main agent's text to `onDelta` while the turn runs. Injectable timers keep it testable without the SDK. An abort with a `RuntimeLost` reason ends the turn at once as failed (`runtimeLost`), without asking the CLI. `events.ts`: the core `TurnEvent` union (chat-transcript, [ADR 0019](adr/0019-chat-transcript-as-a-timeline-of-typed-items.md)).
- **`src/core/chat-session/session-manager.ts`** — `ChatSessionManager`: one `CopilotSession` per chat thread, each message run as a turn through `runTurn()`; drops a session whose cancel the CLI did not confirm. It creates sessions through the runtime (`ChatRuntime`: `createSession`, `beginActivity`), so a message waits while Copilot starts and counts as running for a settings restart. It logs each turn's start and end at info without content, and tool calls at debug (redacted). `todos.ts`: `TodoTracker`, the agent's todo list per session (coalesced reads, off for the session after a failure).
- **`src/core/chat/transcript/`** — The reply timeline (chat-transcript, ADR 0019): `items.ts` (the item kinds), `reducer.ts` (pure `reduce()` from `TurnEvent`s, `finish()`, the tree), `reply-transcript.ts` (one running reply: state, anomalies at warn, the saved form at most once per second), `saved.ts` (limits: output 2,000, arguments 1,000, 200 items, 3 levels; `readSavedItems`), `fold.ts`, `summary.ts`, `reply-text.ts`, `markdown-blocks.ts`, `ansi.ts` (inlined ansi-regex 6.6.0 pattern).
- **`src/ui/chat/`** — The chat's messages and transcript UI: `message-view.ts` (one message: the user's prompt, or a reply with its `TranscriptView`, footer and Copy and Insert), `transcript-view.ts` (items by id, rendered by kind, folding), `keyed-list.ts` (keyed DOM list with an error line per failing item), `markdown-stream.ts` (closed blocks once, the open block every 100 ms), `renderers/` (text, reasoning, notice, tool, sub-agent, fold), `status-line.ts`, `todo-list.ts`, `format.ts` (including `formatReplyMeta`), `context.ts` (`RenderContext`).
- **`src/adapters/sdk/session.ts`** — `SdkSession`, the `CopilotSession` port on the SDK session: `mapSessionEvent()` maps SDK events to `TurnEvent`s (the table in chat-transcript's design.md), unmapped ones arrive as `activity` and are logged once per type at debug; `readTodos()` on the experimental `session.plan.readSqlTodosWithDependencies` with a shape check.
- **`src/sessionPolicy.ts`** — Interim session policy from [ADR 0009](adr/0009-deny-tools-and-own-working-directory.md): `denyAllTools` permission handler and `getWorkspaceDirectory()` for the per-OS working directory. Pure functions, no Obsidian or SDK runtime dependency.
- **`src/chatTypes.ts`** — `VIEW_TYPE_COPILOT_CHAT`, and the chat data types re-exported from `src/core/chat/types.ts` under their old names (`CopilotChatSettings` = `ChatData`).
- **`src/core/events/emitter.ts`** — Small typed emitter (`subscribe` returns unsubscribe; a listener that throws is reported and does not stop the others).
- **`src/core/runtime/`** — runtime-connection in core:
  - `state.ts`: `RuntimeState`, `PendingRestart`, `RuntimeStateChanged`, `describeRuntimeState()` (status and "not running" texts), `RuntimeNotRunning`.
  - `versions.ts`: `compareVersions()`, `installKind()` (from the CLI path) and `updateHint()`.
  - `auth.ts`: `AuthStatus`, `AuthKind` and `describeAuthKind()`.
  - `serial-queue.ts`: `SerialQueue`, the lock for start, stop and Reconnect.
  - `manager.ts`: `RuntimeManager` (state machine, Reconnect join, waiting while starting, activity count, deferred restart, bounded shutdown).
  - `restart-policy.ts`: `RESTART_FIELDS`, `launchKey()` (with the parsed environment variables as launch inputs), the 1 s debounce.
  - `crash-policy.ts`: the restart policy after a crash (`nextRestart()`, `recentCrashes()`: 3 within 10 minutes, after 2 s, 10 s, 30 s).
  - `leftovers.ts`: `leftoverAction()`, whether a recorded process is the plugin's CLI (image and start time; ADR 0018).
  - `settings.ts`: the `runtime` data section (below), and the secret-storage id of "Environment variables".
  - `environment.ts`: the CLI environment merge, the denylist, the guard variables, `PATH` helpers, parsing of the two text settings, `logNames()`.
  - `shell-env.ts`: login-shell flags per shell, the marker command and the output parser.
  - `discovery.ts`: discovery candidates and known folders per OS (with WinGet's newest `GitHub.Copilot_…` package folder, `pickWingetPackage()`), the npm prefix, `classifyHit()` and the native-binary paths, sandbox detection, the not-found reason.
- **`src/core/ports/copilot-runtime.ts`** — `CopilotRuntime<S>` (one CLI process: start, stop, forceStop, create and resume sessions, list models, `getStatus()`, `getAuthStatus()`, `onExit()` with `CliExit`), `CopilotRuntimeFactory` (with `minCliVersion`), `CliLauncher` (`prepare()` → `LaunchPlan`, `probeVersion()`), `CliProtocolMismatch` and their core types. `S` is the session type; core never names the SDK's.
- **`src/core/ports/processes.ts`** — `PidRecord`, `PidFile` (read, add, remove), `ProcessInfo` and `ProcessTable` (`lookup()`, `endTree()`), for the PID file and the leftover sweep (runtime-crash-recovery).
- **`src/core/ports/environment.ts`** — `EnvironmentSource` (one lookup per start), `FileProbe` (executable check, `realpath`, text, existence, folder listing, musl) and `SecretStore`.
- **`src/adapters/node/cli-launch.ts`** — `NodeCliLauncher.prepare()`: environment source → core merge → override or candidates → native binary → working directory (ADR 0009) → `LaunchPlan` with its `environment`. The first `prepare()` per launcher (that is, per plugin load) runs the leftover sweep first.
- **`src/adapters/node/pid-file.ts`** — `JsonPidFile` (`{ version: 1, entries }`, temp file plus rename, calls one after the other) and `pidFilePath()`.
- **`src/adapters/node/process-table.ts`** — `NodeProcessTable`: `LC_ALL=C ps -ww -o lstart=,comm=` on macOS and Linux; `tasklist` and a PowerShell `Get-Process` start time on Windows; `endTree()` with `taskkill /T /F` on Windows, SIGTERM then SIGKILL after 2 s elsewhere. All through `execFile` with a 5 s timeout.
- **`src/adapters/node/login-shell-env.ts`**, **`windows-registry-path.ts`**, **`file-probe.ts`** — the environment sources and the file checks behind the ports above.
- **`src/adapters/node/cli-version.ts`** — `probeCliVersion()`: `<cliPath> --no-auto-update --version` (5 s; without the flag the CLI reports the newest version in its update cache; a `.cmd` through `cmd.exe /d /e:on /v:off /s /c` with the line from `quoteCmdLine` in `build-patches/windows-cmd-line.cjs`, the same quoting the SDK patch uses; typed by `windows-cmd-line.d.cts`), used after a protocol mismatch.
- **`src/adapters/obsidian/secret-store.ts`** — `ObsidianSecretStore` on `app.secretStorage` (Obsidian ≥ 1.11.4); "Environment variables" live there, not in `data.json`.
- **`build-patches/windows-cmd-line.cjs`** — the `cmd.exe` line for `.cmd`/`.bat` shims, ported from cross-spawn 7.1.1; `build.js` injects it into the SDK patch.
- **`src/adapters/sdk/copilot-runtime.ts`** — `SdkCopilotRuntime` on `CopilotClient`: spawned connection with explicit `path` and `env`, TCP on Windows and stdio elsewhere, `mode: 'coding-agent'`, the CLI log level, and the ADR 0009 session options (`denyAllTools`, working directory, streaming) for every session. It logs each spawned CLI process (pid, transport, path), its exit (code, signal, lifetime) and the live count across the factory's runtimes; the pid is read from the SDK's private `CopilotClient.cliProcess` (`CLI_PROCESS_FIELD`), guarded by `tests/build-patches.test.cjs`, every 25 ms while `start()` runs and once after it. It also logs the CLI's stderr lines, keeps the last 50, records the process in the PID file, and fires `onExit` for an exit it did not cause.
- **`src/core/ports/settings-storage.ts`** — `SettingsStorage` port: `load()` (null when nothing is stored, rejects when unreadable) and `save(data)`.
- **`src/core/settings/`** — The settings machinery (plugin-settings):
  - `section.ts`: the `SettingsSection<T>` interface and field readers with fallback.
  - `migrations.ts`: `SETTINGS_VERSION`, `readVersion`, the migration steps (ADR 0013).
  - `store.ts`: `SettingsStore`, with one live value per section, typed change events per section (ADR 0012), serialised writes and the read-only rule for newer or unreadable data.
- **`src/core/settings/tab-sections.ts`** — `TabSectionInfo` (id, heading, order) and `orderTabSections()`: settings tab sections sorted by order then id, without those that don't apply (ADR 0014).
- **`src/core/diagnostics/`** — The logger (diagnostics-logging, [ADR 0015](adr/0015-one-logger-with-named-sources.md)):
  - `levels.ts`: `LogLevel`, `isEnabled`, `cliLogLevel` (warn → `warning` for the CLI).
  - `redact.ts`: structural and text-pattern redaction of tokens and credentials.
  - `format.ts`: the line format (local time with offset, level, `[source]`, message and details).
  - `logger.ts`: `Logger` and `Log` (`forSource('<capability>')`); filters by level, redacts before any sink, keeps a startup buffer until the first file sink, never throws.
  - `console-sink.ts`: the developer console sink (warn and error, or everything while the file fails); the only module that calls `console.*`.
  - `settings.ts`: data section `diagnostics` (`logLevel`, `logFilePath`) and its tab section info ("Diagnostics", 900).
  - `service.ts`: `DiagnosticsService` applies the settings live (level at once, path 1 s after the last change), swaps file sinks, falls back to the console and reports a failed file once per path.
- **`src/core/ports/log-sink.ts`** — `LogSink` port: `write(record)`, `flush()`, `close()`; records hold the redacted line.
- **`src/adapters/node/`** — `file-log-sink.ts`: `FileLogSink`, the `LogSink` on `rotating-file-stream` 3.2.10 in classical mode (`size: '5M'`, `rotate: 3`: `<file>.1` to `<file>.3`). `log-paths.ts`: the default log path per OS (ADR 0008) with the vault id in the file name (`<vault>-<id>.log`, [ADR 0016](adr/0016-log-file-name-with-vault-path-id.md)), and the "Log-file path" setting.
- **`src/adapters/electron/shell.ts`** — `openFolder()` through Electron's `shell.openPath` ("Open log folder").
- **`src/core/chat-session/settings.ts`** — Data section `chatSession` (`defaultChatModel`, "Default chat model") and its tab section info ("Chat", 200).
- **`src/ui/settings/`** — The settings tab (ADR 0014):
  - `settings-tab.ts`: the shell, which renders the sections in order with their headings, holds the model catalog's loading state, and ends the sections' subscriptions on redraw and close (`onCleanup`).
  - `runtime-section.ts`, `chat-section.ts`, `actions-section.ts`, `diagnostics-section.ts`: one module per capability.
  - `confirm-modal.ts`: the confirmation dialog for deleting or discarding.
  - `model-dropdown.ts`: the model dropdowns.
  - `context.ts`: `SettingsTabContext`, the only way sections reach plugin services.
- **`src/core/runtime/settings.ts`**, **`src/core/actions/settings.ts`**, **`src/core/chat/settings.ts`** — Settings sections of runtime-connection (`cliPathOverride`, `cliPath`, `useLoginShellEnvironment`, `extraPathEntries`), editor-actions (`actions`, `defaultModel`) and the stored chat data (`chatSettings`). Each has its defaults and validation. `src/core/actions/actions.ts` holds `CopilotAction` and the built-in actions; `src/core/chat/types.ts` holds the chat data types.
- **`src/adapters/obsidian/settings-storage.ts`** — `ObsidianSettingsStorage`: the `SettingsStorage` port. It reads `<plugin folder>/data.json` itself through `app.vault.adapter`, because `Plugin.loadData()` returns `undefined` instead of failing for invalid JSON. Invalid JSON rejects. It saves with `Plugin.saveData()`.
- **`src/inlineEditPopup.ts`** — Floating inline edit popup above the selection (`EditorView.coordsAtPos()`): input, submit, append/replace toggle. Enter submits, Escape dismisses.
- **`src/inlineDiffView.ts`** — CM6 state field and widgets that show a proposed edit as an inline diff with keep/undo before it is committed (`showInlineDiff()`).
- **`src/spinnerPlugin.ts`** — CM6 ViewPlugin rendering the braille spinner (`LoaderWidget`) and streamed text preview (`ContentWidget`) as decorations.
- **`src/requestPositionTracker.ts`** — CM6 StateField that maps tracked selection ranges through document changes, so insertions land correctly while the document changes during streaming.

## Data flow (editor actions)

1. User triggers an action (command palette or direct command) → `executeAction()`
2. A Copilot session is created through the runtime with system prompt plus selection/context (it waits while Copilot starts; in any other state that isn't ready the action stops with a notice)
3. `runTurn()` sends the prompt and forwards the main agent's text chunks (`message-delta` turn events, mapped from `assistant.message_delta` by the SDK adapter) while the turn runs
4. `spinnerPlugin.processText()` updates CM6 decorations for the live preview
5. When the turn completes (`session.idle`), the text is inserted as one undo step, or reviewed via the inline diff. A failed, inactive or cancelled turn inserts nothing
6. Decorations are cleared and the session is disconnected in the background

## Key patterns

- **Streaming preview:** text is shown through CM6 decorations (non-destructive) while streaming, then committed as one editor transaction.
- **Position tracking:** `requestPositionTracker` keeps the insertion target correct while the document changes.
- **Turns:** `src/core/turn/run-turn.ts` runs every turn (chat and editor actions) on the `CopilotSession` port. A turn has no total time limit; it ends on `session.idle` (completed), `session.error` (failed), cancel, or 5 minutes without any event from the CLI (inactive). Every CLI event counts as activity, also those the adapter does not map.
- **Chat transcript** (chat-transcript, ADR 0019): a reply is a timeline of typed items built by a pure reducer from `TurnEvent`s, rendered by kind and keyed by id. Its `content` is the reply's own text (what Copy and Insert use); `items` hold the timeline in compact form; `turn` holds how it ended, its duration and tokens. Reasoning is shown but not saved.
- **Abort handling:** an AbortController per turn (in chat the Stop button or Escape in the chat input; a global Escape listener for editor actions, tracked for cleanup on unload). Aborting calls `session.abort()` and waits up to 10 s for `session.idle`; if the CLI does not confirm, the chat drops that thread's session and the next message creates a new one. In chat, the Send button reads Stop while a turn runs; after a cancel it is disabled until the turn has ended, then reads Send again. Enter does nothing while a turn runs, and the model select is disabled for the whole turn. Sessions are disconnected in the background, so a CLI that does not answer cannot block the end of a turn.
- **Action system:** actions are `{name, icon, system, prompt, replaceSelection}`. Eight defaults; users add custom actions in settings. Each action is both a palette item and a standalone command.
- **Chat context injection:** "Send to Copilot Chat" stores the selection as `pendingSelectionContext`, shown as a chip and injected by `buildPromptWithContext()` on send.
- **Per-turn subscriptions:** each turn subscribes to its session's events for exactly as long as it runs, so output of one turn never reaches another.
- **Settings and the plugin data file:** `SettingsStore` (`src/core/settings/store.ts`) is the only path to `data.json`, and holds one copy of the data for the plugin, the settings tab and every chat view.
  - **Layout:** the data is split into sections, each owning top-level keys. Plugin options sit at the top level, chat history under `chatSettings`, and the file holds `settingsVersion`.
  - **Saving:** readers change `store.get(section)` in place and call `store.save(section)`. Listeners get a `SettingsChanged` event at once. The write runs after earlier writes: it reads the file again, migrates it, sets that section's keys and the version, and keeps every other key.
  - **Read-only:** with data from a newer version, or data that cannot be read, nothing is written in that session and the plugin shows a notice (ADRs 0012, 0013).
  - **Settings version 2:** `defaultChatModel` moved from the chat data to the plugin options; the `1 → 2` step keeps its value.
  - **Settings version 3** (chat-transcript): each saved reply gets `items` (one text item) and `turn`; its old trailing note (`_Cancelled_`, `_Error: …_`, the crash note) becomes a notice item and leaves `content`. On every load, a reply saved while it streamed is shown as interrupted.
  - **Adding settings:** a capability adds a section in its `src/core/` module and lists it in `SETTINGS_SECTIONS` in `main.ts`.
- **Settings tab:** one section per capability, in a fixed order (Copilot CLI 100, Chat 200, Editor actions 300, Diagnostics 900; later ones fill the gaps). A capability adds `TabSectionInfo` in its core module, a renderer in `src/ui/settings/`, and one entry in `SETTINGS_TAB_SECTIONS` in `main.ts`. A section with `applies()` returning false is hidden. Buttons follow one rule: at most one call-to-action button per section, for applying changes (Reconnect). Deleting or discarding uses the warning style and a confirmation dialog (Delete, Restore default actions). Everything else uses the default style. A running operation shows its state on its button and its result in the setting's description (Retry). See [ADR 0014](adr/0014-settings-tab-sections-and-button-styles.md).

- **Logging:** code logs through `logger.forSource('<capability>')`, never `console.*` (ESLint `no-console`; ADR 0015).
  - The logger filters by "Log level", formats one line per entry and redacts it before any sink sees it.
  - Sinks: the log file (`FileLogSink`, default `<OS log folder>/copilot-agents/<vault>-<id>.log`, rotated at 5 MB with `.1` to `.3` kept) and the developer console (warn and error; everything while the file can't be written).
  - `DiagnosticsService` applies a new level at once and a new path 1 s after the last change. A file that can't be written gives one notice per path, and logging continues in the console.
  - The Copilot CLI gets the level only when it starts (`--log-level`), so a change reaches it at the next start.
  - Logging happens where errors are translated (Events and errors, below).

## Build

esbuild (`build.js`): entry `src/main.ts` → `dist/main.js` (CommonJS, ES2018). `build.js` also patches the bundled SDK; see AGENTS.md for the patch list and externals. The Windows shim patch starts a `.cmd`/`.bat` CLI as `cmd.exe /d /e:on /v:off /s /c "<line>"` with `windowsVerbatimArguments`, the line quoted by `build-patches/windows-cmd-line.cjs` (cross-spawn 7.1.1's batch-file escaping). A `banner` carries the licence notices of `rotating-file-stream` and of the ported cross-spawn code, which have no `/*!` comment for esbuild to keep. `build.js` also reads the SDK's `COPILOT_CLI_VERSION` from `dist/cliVersion.js` and passes it as the define `__COPILOT_SDK_CLI_VERSION__` (the minimum CLI version, `MIN_CLI_VERSION` in the SDK adapter); the build fails when it is not found.

## Tests

`node --test tests/`. Tests transpile `src/**/*.ts` with TypeScript and stub `obsidian`, the SDK and modules that touch them. Shared helpers live in `tests/helpers/`: `loadSource(file, mocks)` transpiles a module and resolves its imports from `mocks` first, then loads relative imports from `src/` the same way (so core modules run for real). `fakeTimers()` is a manual clock for `runTurn`'s injectable timers. `fakeSession()` (`fake-session.cjs`) is a `CopilotSession` whose `emit(type, data)` goes through the real adapter mapping. `fake-dom.cjs` is a minimal Obsidian-style DOM (`createDiv`, `setText`, classes, clicks) for renderer and chat view tests. `tests/fixtures/turn-events/` holds recorded, redacted event logs of real turns (denied tool, todos, reasoning, question, sub-agent; CLI 1.0.117). `storeWith(data)` builds a real `SettingsStore` with the plugin's sections on in-memory data. `diagnosticsStubs()` stubs the three diagnostics adapters for tests that load `main.ts` or `chatView.ts`, and records what `main.ts` passes them. `recordingLogger()` / `useRecordingLogger(plugin)` give a real `Logger` whose lines a test can check (source, level, text). `fakeRuntimeWorld()` (`fake-runtime.cjs`) fakes the `CopilotRuntime` and `CliLauncher` ports, with starts and stops a test can hold open. `attachRuntime()` / `readyRuntime()` / `stubRuntime()` (`plugin-runtime.cjs`) give a test plugin a real `RuntimeManager` on those fakes, or a runtime that is simply ready.

CI (`.github/workflows/ci.yml`) runs on every push and pull request, on Node 20: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build:release`. The release workflow (`main.yml`) runs `npm ci`, `npm test` and the build again before it publishes.

`npm run test:integration` (`node --test tests-integration/`) runs opt-in tests against the installed Copilot CLI with the real SDK: `tool-permissions.test.cjs` creates sessions with the plugin's session policy and checks that shell, write, read and URL tool requests are rejected and have no effect, and reports tools that ran without a permission request; `turn-lifecycle.test.cjs` runs `runTurn()` against the CLI and checks that a turn ends with `session.idle` and that `session.abort()` is confirmed by `session.idle` within 10 s, with the session usable afterwards. `turn-events.test.cjs` checks the CLI behaviour the chat transcript relies on: a denied call starts before its permission request and ends with code `denied`, `session.todos_changed` fires and the todo read returns rows, and without a user-input handler no question is asked. `cli-log-level.test.cjs` starts the CLI with each mapped log level and checks that it connects and lists models; it sends no model requests. The others need `copilot login` and network access, use premium requests, take a few minutes, and skip when the CLI is missing or signed out. They are not part of `npm test` or CI.

## Target architecture

Where the code is going (ADR 0011). Sections above describe today's code; new modules go straight into this structure, and existing code moves when a change touches it.

```mermaid
flowchart LR
  UI["ui/<br/>views, modals, settings tab, CM6"] --> CORE
  MAIN["main.ts<br/>composition root"] --> UI
  MAIN --> ADP
  ADP["adapters/<br/>sdk · obsidian · smart-connections · node"] -- implement --> PORTS
  subgraph CORE["core/ (no outside imports)"]
    SVC["services and domain logic"] --> PORTS["ports/<br/>interfaces"]
  end
  ADP --> EXT["Copilot SDK/CLI · Obsidian API · Smart Connections · file system"]
```

### Dependency rules

| Folder | May import | Must not import |
|---|---|---|
| `src/core/` (incl. `ports/`) | other `core/` modules | `obsidian`, `@microsoft/copilot-sdk`, `@codemirror/*`, `node:*` (also no type-only imports) |
| `src/adapters/<system>/` | `core/`, its own outside system | `ui/`, other adapters |
| `src/ui/` | `core/`, `obsidian`, `@codemirror/*` | `@microsoft/copilot-sdk`, `adapters/` |
| `src/main.ts` | everything | — |

Enforced by `npm run lint` (`eslint.config.mjs`, also in CI), one block per folder. Package bans use `@typescript-eslint/no-restricted-imports`, which also catches `import type` and `import x = require()`. Bare Node built-in names come from `node:module`'s `builtinModules`. Relative imports between folders are checked by the local rule `architecture/folder-boundaries` (`eslint-rules/folder-boundaries.mjs`). It maps both ends of an import to `core`, `adapters/<system>` or `ui` relative to ESLint's working directory, so it covers any adapter folder without listing them. In `src/core/`, `no-restricted-syntax` also forbids `import('…')` types, dynamic `import()` and `require()`. Files directly in `src/` (today's modules and `main.ts`) are unrestricted. `tests/architecture-rules.test.cjs` lints fixtures under `tests/fixtures/architecture/` and checks that each forbidden import is reported and the allowed ones are not.

### Ports

| Port | Purpose | Adapter |
|---|---|---|
| `CopilotRuntime` | start/stop one CLI process, create and resume sessions, list models, read the CLI's version and sign-in. The `RuntimeManager` in core owns the state (`stopped`, `starting`, `ready`, `missing`, `failed`, `incompatible`, `signed-out`, `crashed`) | `adapters/sdk`. **Built** (`src/core/ports/copilot-runtime.ts`, `src/adapters/sdk/copilot-runtime.ts`); its sessions are the `CopilotSession` port |
| `CliLauncher` | find the CLI and prepare its launch (path, environment, working directory, log level) | `adapters/node`. **Built** (`src/adapters/node/cli-launch.ts`) |
| `EnvironmentSource` | read the CLI's environment for one start | `adapters/node` (login shell; Windows registry `Path`). **Built** (`src/core/ports/environment.ts`, `src/adapters/node/login-shell-env.ts`, `src/adapters/node/windows-registry-path.ts`) |
| `FileProbe` | check discovery candidates and native binaries on disk | `adapters/node`. **Built** (`src/adapters/node/file-probe.ts`) |
| `PidFile`, `ProcessTable` | record the CLIs the plugin starts; look up and end a recorded process (ADR 0018) | `adapters/node`. **Built** (`src/core/ports/processes.ts`, `src/adapters/node/pid-file.ts`, `src/adapters/node/process-table.ts`) |
| `SecretStore` | keep secrets outside the plugin data file | `adapters/obsidian` (`app.secretStorage`). **Built** (`src/adapters/obsidian/secret-store.ts`) |
| `CopilotSession` | send a prompt, receive core `TurnEvent`s, abort, close, read the todo list | `adapters/sdk` (maps SDK `SessionEvent` to `TurnEvent`). **Built** (`src/core/ports/copilot-session.ts`, `src/adapters/sdk/session.ts`) |
| `PermissionPrompt` | ask the user to approve a tool call | `ui/` (approval dialog, M2); interim deny-all policy in `core/` |
| `SettingsStorage` | read and write the plugin data file | `adapters/obsidian` (reads `data.json` through the vault adapter, saves with `saveData`). **Built** (`src/core/ports/settings-storage.ts`, `src/adapters/obsidian/settings-storage.ts`) |
| `LogSink` | write log lines | `adapters/node` (rotating file on `rotating-file-stream` 3.2.10, ADR 0008); the developer console sink is in `core/diagnostics`. **Built** (`src/core/ports/log-sink.ts`, `src/adapters/node/file-log-sink.ts`) |
| `VaultAccess` | read, search and write notes in scoped folders | `adapters/obsidian` |
| `SemanticIndex` | semantic search, related notes, blocks | `adapters/smart-connections` (ADR 0005) |
| `Clock` / timers | time and timeouts, faked in tests | `adapters/node` |

### Modules per capability

| Capability | `core/` | Adapters | `ui/` |
|---|---|---|---|
| `plugin-settings` | settings model, defaults, validation, migration, `SettingsStore` with change events. **Built:** `core/settings/`, `core/events/`, sections in `core/runtime/`, `core/actions/`, `core/chat/` ([ADR 0012](adr/0012-settings-sections-and-change-events.md), [ADR 0013](adr/0013-settings-versions-and-newer-data.md)) | `SettingsStorage` (obsidian) | settings tab shell, one section per capability. **Built:** `ui/settings/` ([ADR 0014](adr/0014-settings-tab-sections-and-button-styles.md)) |
| `diagnostics-logging` | `Logger` (levels, redaction), `DiagnosticsService`. **Built:** `core/diagnostics/` ([ADR 0015](adr/0015-one-logger-with-named-sources.md), [ADR 0016](adr/0016-log-file-name-with-vault-path-id.md)) | `LogSink` (node), "Open log folder" (electron); the CLI log level goes into the launch (`adapters/node/cli-launch.ts`) and the SDK adapter | Diagnostics section. **Built:** `ui/settings/diagnostics-section.ts` |
| `runtime-connection` | runtime state machine, lock, deferred restart, CLI environment merge and discovery candidates, version policy and sign-in texts, the start timeout, the crash restart policy and the leftover check. **Built (4a: runtime-manager, cli-environment-and-discovery; 4b: runtime-health-checks, runtime-crash-recovery):** `core/runtime/` | `CopilotRuntime` with `getStatus`/`getAuthStatus`/`onExit` (sdk), `CliLauncher` with `probeVersion` and the leftover sweep, `EnvironmentSource`, `FileProbe`, `PidFile`, `ProcessTable` (node), `SecretStore` (obsidian). **Built** | runtime status display. **Built:** Status (with the environment source, the version and sign-in, "Check again" while signed out, and a crash with the last stderr lines), Reconnect and the environment settings in `ui/settings/runtime-section.ts` |
| `chat-session` | `runTurn`, turn and conversation-session lifecycle, the transcript reducer. **Built (chat-transcript):** `core/turn/`, `core/chat-session/`, `core/chat/transcript/` | `CopilotSession` (sdk). **Built** | chat view; **built:** the transcript in `ui/chat/` |
| `chat-controls` | edit/resend and regenerate rules | — | message actions |
| `conversation-history` | conversation model, store | `SettingsStorage` or a dedicated storage port | conversation list |
| `vault-context` | context building, size limits | `VaultAccess` (obsidian) | context chips |
| `custom-agents` | agent definition parsing and validation | vault file loading (obsidian) | agent picker |
| `mcp-servers` | MCP config parsing, server status and failure model (ADR 0010) | status from `CopilotRuntime` (sdk) | MCP status, failure notices |
| `tool-permissions` | permission policy | `PermissionPrompt` (ui) | approval dialog |
| `semantic-context` | ranking and context assembly | `SemanticIndex` (smart-connections) | related-notes chips |
| `vault-tools` | tool definitions, scoping, undo journal | `VaultAccess` (obsidian), SDK tool registration (sdk) | diff preview |
| `editor-actions` | action model, prompt building | — | action palette, inline edit, CM6 helpers |

### Events and errors

- Core services expose typed events (for example `RuntimeStateChanged` (built, `core/runtime/state.ts`), `SettingsChanged`, `TurnEvent`, `McpServerFailed`) through a small subscribe/unsubscribe emitter in `core/`; the UI subscribes, core never calls the UI.
- Failures cross the boundary as core error types with a user-facing reason (`CliMissing`, `CliIncompatible`, `SignedOut`, `McpServerFailed`, `TurnInactive`, …). Adapters translate SDK and OS errors into these; the UI decides how to show them (notice, inline message, status). Logging happens where the error is translated.

### Migration of existing code

- Done in `chat-transcript`: `src/turnRunner.ts` → `core/turn/` (its session is the `CopilotSession` port; the SDK's `SessionEvent` is mapped to a core `TurnEvent` in `adapters/sdk`).
- `src/sessionPolicy.ts` → the deny-all policy to `core/permissions/`, `getWorkspaceDirectory` to `adapters/node/` (it reads platform paths).
- Done in `chat-transcript`: `src/chatSession.ts` → `core/chat-session/session-manager.ts`, on the `CopilotSession` port (`adapters/sdk/session.ts`).
- Done in `runtime-manager`: CLI discovery, the CLI environment and the client lifecycle from `src/main.ts` → `adapters/node/cli-launch.ts`, `adapters/sdk/copilot-runtime.ts` and `core/runtime/`. Done in `cli-environment-and-discovery`: the moved discovery and fixed environment inside the launcher are replaced (PowerShell and `where`/`which` removed).
- `src/spinnerPlugin.ts`, `src/requestPositionTracker.ts`, `src/inlineDiffView.ts`, `src/inlineEditPopup.ts` → `ui/editor/` when `editor-actions` is touched.
- `src/chatView.ts` → `ui/chat/`, shrinking as its logic moves to core. chat-transcript moved the reply rendering to `ui/chat/` and its logic to `core/chat/transcript/`; the input, toolbar, context chip and send flow stay until `chat-commands` brings the new input.
- Done in `plugin-settings-store`: the settings model, validation and write path from `src/main.ts` and `src/chatView.ts` → `core/settings/`, the section modules, and `adapters/obsidian/`. Done in `plugin-settings-tab`: the settings tab from `src/main.ts` → `ui/settings/`, one section per capability.
