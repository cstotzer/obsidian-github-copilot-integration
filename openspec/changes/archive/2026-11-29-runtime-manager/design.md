# Design

## Context

Today (`origin/release/1.5`, `ae3901d`):

- `src/main.ts:327` `initializeCopilotClient()` runs discovery (`getCopilotCliPath()`, `:64`), builds the environment (`getCopilotCliEnvironment()`, `:133`), creates the working directory (ADR 0009), constructs `CopilotClient` and awaits `start()`. Then it loads the catalog. `onload()` awaits it at `:267`, before any command is registered (F6).
- On a start error the client stays in `this.copilotClient` (`:399` assigns before `:403` starts), so `executeAction()` (`:579`), `ChatSessionManager.getOrCreateSession()` (`src/chatSession.ts:31`) and `CopilotChatView.sendMessage()` (`src/chatView.ts:471`) all see a client and fail later with a session error.
- Reconnect (`context.reconnect` → `initializeCopilotClient()`) has no lock (F13). It is only shown while the override is on (`src/ui/settings/runtime-section.ts`, `showWhenOverride(reconnectSetting)`).
- `onunload()` (`:455`) does not close chat sessions and does not wait for `stop()`.
- Readers of `copilotClient`: `main.ts:206, 329-333, 399-403, 423-428, 466-467, 579, 644, 811`; `chatSession.ts:31, 41`; `chatView.ts:471`. Readers of `workspaceDirectory`: `main.ts:400, 654`; `chatSession.ts:52`.
- SDK 2.0.4: `CopilotClient.stop()` is idempotent (it returns the running `stopPromise`), and `forceStop()` exists (`dist/client.js:1185`, `:1465`). With `forSpawnedStdio`, `start()` resolves once the process is spawned and the JSON-RPC handshake is done. With `forSpawnedTcp`, it waits for the port line on stdout.
- Obsidian's `Plugin.onunload()` returns `void`. Obsidian does not await it.

Motivation: proposal.md.

## Goals / Non-Goals

**Goals:**
- One owner of the CLI lifecycle, in core, testable without Obsidian or the SDK.
- A state type that 4b only adds members to.
- No direct SDK access outside `src/adapters/sdk/` and `main.ts`. (`chatSession.ts` keeps the SDK session *type* until chat-session; see Decision 2.)

**Non-Goals:**
- Changing discovery or the CLI environment. `getCopilotCliPath()` and `getCopilotCliEnvironment()` move to `src/adapters/node/cli-launch.ts` unchanged. `cli-environment-and-discovery` replaces them.
- Crash detection. The adapter exposes an exit hook for 4b, and nothing listens to it yet.

## Decisions

### 1. Folders and ports

| Where | What |
|---|---|
| `src/core/ports/copilot-runtime.ts` (new) | `CopilotRuntime<S>` (one CLI connection), `CopilotRuntimeFactory<S>`, `CliLauncher` (finds the CLI and prepares the launch), and their core types `CliLaunch`, `SessionOptions`, `ModelInfo` |
| `src/core/runtime/state.ts` (new) | `RuntimeState`, `RuntimeStateChanged`, `describeRuntimeState()` (texts for the section and for chat and actions) |
| `src/core/runtime/serial-queue.ts` (new) | `SerialQueue`, the lock |
| `src/core/runtime/manager.ts` (new) | `RuntimeManager<S>`: state machine, Reconnect join, activity count, deferred restart, shutdown |
| `src/core/runtime/restart-policy.ts` (new) | `RESTART_FIELDS`, `launchKey(settings)`: which setting changes restart, and when the CLI to start is unchanged |
| `src/adapters/sdk/copilot-runtime.ts` (new) | `SdkCopilotRuntime`: the port on `CopilotClient`; the per-OS transport; the ADR 0009 session policy (`denyAllTools`, working directory) |
| `src/adapters/node/cli-launch.ts` (new) | `NodeCliLauncher`: today's discovery, environment and working-directory creation, moved unchanged from `main.ts` |
| `src/ui/settings/runtime-section.ts` | status line, Reconnect always shown, pending-restart text, subscription to state changes |
| `src/main.ts` | wiring only: creates the launcher, the factory and the manager; registers UI before `manager.start()` |

`src/adapters/sdk/` imports `src/sessionPolicy.ts` for `denyAllTools` and `getWorkspaceDirectory`. These stay in `src/` until chat-session moves them (architecture.md, Migration). The folder rule allows adapter → `src/` root files, because files directly in `src/` are unrestricted. A new lint case in `tests/architecture-rules.test.cjs` checks that `src/adapters/sdk/` may import the SDK and `src/core/` still may not.

### 2. The port

```ts
// src/core/ports/copilot-runtime.ts — no SDK, Node or Obsidian types
export interface CliLaunch {
  cliPath: string;
  env: Record<string, string>;
  workingDirectory: string;
  logLevel: CliLogLevel;            // from core/diagnostics/levels
}
export type LaunchPlan =
  | { kind: 'launch'; launch: CliLaunch; foundBy: string }   // foundBy: 'override' | 'known location' | 'PATH' | …
  | { kind: 'missing'; reason: string }
  | { kind: 'unusable'; reason: string };                    // e.g. working directory could not be created

export interface CliLauncher {
  /** Finds the CLI and prepares its launch from the current settings. Never throws. */
  prepare(): Promise<LaunchPlan>;
}

export interface SessionOptions { model: string; systemMessage: string }
export interface ModelInfo { id: string; name: string; disabledByPolicy: boolean }

/** One CLI process and its connection. Used once: a stopped or failed runtime is dropped. */
export interface CopilotRuntime<S> {
  readonly status: 'idle' | 'starting' | 'ready' | 'stopped' | 'failed';
  start(launch: CliLaunch): Promise<void>;   // rejects with the start error
  stop(): Promise<void>;                     // graceful
  forceStop(): Promise<void>;                // ends the process
  createSession(options: SessionOptions): Promise<S>;
  resumeSession(sessionId: string, options: SessionOptions): Promise<S>;
  listModels(): Promise<ModelInfo[]>;
  /** Called when the process ends without stop(); unused until 4b. */
  onExit(listener: (info: { code: number | null; signal: string | null }) => void): () => void;
}
export interface CopilotRuntimeFactory<S> { create(): CopilotRuntime<S> }
```

- **Session type as a parameter.** `S` is the SDK's `CopilotSession` in `main.ts` and `chatSession.ts`, and a fake in tests. Core never names the SDK type. chat-session later replaces `S` with the `CopilotSession`/`TurnEvent` port from architecture.md, and then only the type argument changes. The alternative was defining the session port now. Rejected: that is chat-session's move of `turnRunner.ts`, and it would double this change.
- **Session policy in the adapter.** `createSession` and `resumeSession` add `permissions: { onRequest: denyAllTools }`, `workingDirectory` (from the launch) and `events: { streaming: true, includeSubAgentStreamingEvents: false }`. The two call sites in `main.ts` and `chatSession.ts` stop repeating it, and ADR 0009's policy is set in one place.
- **`resumeSession`** is in the port as the architecture row asks. It is not called yet. chat-session or conversation-history uses it.
- **Policy-disabled models** are mapped to `disabledByPolicy` in the adapter. The manager filters them, so the catalog rule stays in core.

### 3. The state type

```ts
// src/core/runtime/state.ts
export type RuntimeState =
  | { status: 'stopped' }
  | { status: 'starting'; since: number }
  | { status: 'ready'; cliPath: string; foundBy: string; since: number }
  | { status: 'missing'; reason: string }
  | { status: 'failed'; reason: string; error: unknown; cliPath: string | null };

export interface PendingRestart { reason: string; since: number; waitingFor: number }

export interface RuntimeStateChanged {
  previous: RuntimeState;
  current: RuntimeState;
  pendingRestart: PendingRestart | null;
}
```

- Discriminated on `status`. 4b adds `{ status: 'incompatible'; version; required }`, `{ status: 'signed-out' }` and `{ status: 'crashed'; code; signal }`, and no existing member changes.
- Callers ask `isReady(state)`, or for "is it worth waiting" `state.status === 'starting'`. Everything else counts as "not running". So a new state is treated as not running without a code change.
- `describeRuntimeState()` is the one exhaustive `switch` (with a `never` check). A 4b member without a text fails `npm run typecheck`, which is intended.
- `unusable` from the launcher maps to `failed` with `cliPath: null`. The working directory that cannot be created keeps its message (ADR 0009, `tests/model-catalog.test.cjs` "a working directory that cannot be created stops the start").
- The event goes through `Emitter<{ RuntimeStateChanged: RuntimeStateChanged }>` (`src/core/events/emitter.ts`). It is also emitted when only `pendingRestart` changes, with `previous === current`.

### 4. The lock: `SerialQueue` in core

```ts
export class SerialQueue {
  /** Runs task after every earlier task has settled; its result or error goes to this caller only. */
  run<T>(label: string, task: () => Promise<T>): Promise<T>;
  get busy(): boolean;
}
```

- A promise chain: `tail = tail.then(run, run)`. A failing task does not block the next one. When `busy` is true on entry, the queue logs `debug` "Waiting for <running label> before <label>" and, when the task begins, how long it waited.
- About 30 lines, tested with deferred promises. `async-mutex` cannot be imported in core (ADR 0011). Putting the lock in the SDK adapter would serialize `start`/`stop` of one connection only. The state machine, the Reconnect join and the "one CLI at a time" rule span connections, so they need the lock where the state lives. So the lock stays in core. I see no reason to put it elsewhere.

### 5. The manager

```ts
export class RuntimeManager<S> {
  constructor(deps: {
    launcher: CliLauncher;
    factory: CopilotRuntimeFactory<S>;
    store: RuntimeSettingsSource;           // get('runtime'), subscribe('runtime', …)
    log: Log;                               // forSource('runtime-connection')
    beforeStop: () => Promise<void>;        // main.ts: cancel chat turns, close chat sessions
    timers?: ServiceTimers; now?: () => number;
    restartDebounceMs?: number;             // 1000
    shutdownTimeoutMs?: number;             // 5000
  });
  readonly state: RuntimeState;
  readonly pendingRestart: PendingRestart | null;
  subscribe(listener: (e: RuntimeStateChanged) => void): () => void;

  start(): Promise<RuntimeState>;           // queued; no-op when ready
  reconnect(reason: string): Promise<RuntimeState>;   // queued, joins (below)
  shutdown(): Promise<'stopped' | 'forced' | 'none'>; // unload

  /** Waits while starting; resolves with the settled state; rejects with AbortError on signal. */
  whenSettled(signal?: AbortSignal): Promise<RuntimeState>;
  createSession(options: SessionOptions, signal?: AbortSignal): Promise<S>;  // waits, then throws RuntimeNotRunning
  listModels(): Promise<ModelInfo[]>;       // throws RuntimeNotRunning; filters policy-disabled
  /** Counts a running reply or action; the returned function ends it. */
  beginActivity(): () => void;
}
export class RuntimeNotRunning extends Error { constructor(readonly state: RuntimeState) }
```

**A start** (inside the queue):
1. Set `starting` and emit.
2. `launcher.prepare()`. `missing` → state `missing`, notice (main.ts listener), done. `unusable` → `failed`.
3. `runtime = factory.create()`, then `await runtime.start(launch)`. On error: `await runtime.forceStop()` (ignore its error), drop the runtime, state `failed` with the error. **No runtime is kept.**
4. State `ready` with `cliPath`, `foundBy` and `since`.

The catalog load stays in `main.ts` (`fetchModels()`), triggered by the change to `ready`. It keeps its connection check: `listModels()` captures the runtime object, and a result from a replaced runtime is discarded as today.

**Stop** (inside the queue): `await beforeStop()`, then `await runtime.stop()`. If that throws, `forceStop()`. State `stopped`.

**Reconnect join.** The manager keeps `queuedReconnect: Promise<RuntimeState> | null`, the Reconnect that has not yet begun its start step.
- `reconnect()` returns `queuedReconnect` if there is one, and logs `debug` "Reconnect joined the one already waiting".
- Otherwise it creates one, `queue.run('reconnect', stop + start)`, and clears `queuedReconnect` as the start step begins, which is when it reads the settings.
- So a click while the first Reconnect still waits or stops joins it. A click after the first has read the settings queues one more, so a setting changed in between is never lost. At most one Reconnect runs and one waits.

**Waiting while starting (Scope 3: wait, not refuse).** `createSession(options, signal)` calls `whenSettled(signal)` first.
- Chat: `sendMessage` has already switched the button to Stop (`setTurnRunning(true)`). The assistant placeholder shows "Copilot is starting…" whenever the request waits (`runtime.waiting`, below; as built after verify: not only in state `starting`). Stop and Escape abort the same `AbortController` that the turn uses, which rejects the wait. The message is then marked cancelled, as for a turn cancelled before its first delta.
- Editor actions and inline edit: the spinner is already shown, and a notice "Copilot is starting…" appears when the request waits (`runtime.waiting`). Escape aborts as today.
- The wait counts against the turn: `runTurn` starts after the session exists, and its 5-minute inactivity limit is unchanged. A start always settles, because `prepare()` has its own timeouts (the shell timeout of 10 s in `cli-environment-and-discovery`) and `CopilotClient.start()` either connects or rejects when the process exits.
- Why wait instead of refusing: a message typed in the first seconds after Obsidian opens would otherwise fail although nothing is wrong. Waiting matches what the user wanted, and Stop gives control back.

**When a session waits** (`whenSettled`, added while building): while the state is `starting`; while it is `stopped` and a start is queued (plugin load, or between the stop and the start of a Reconnect); and while a Reconnect has not yet stopped the old CLI, so no session is created on a CLI that is about to stop. A shutdown ends every wait: `isSettled()` checks the shutdown first, and `createSession` rejects with `RuntimeNotRunning` once the shutdown has begun, before and after its wait. `RuntimeManager.waiting` (`!isSettled()`) exposes this to chat and actions.

**Not running.** `createSession` throws `RuntimeNotRunning(state)`. chat and actions show `describeRuntimeState(state).notRunning`, for example "Copilot isn't running: Copilot CLI not found. Use Reconnect in Settings → Copilot Agents → Copilot CLI after installing it." In chat the text goes into the assistant message and a notice; in actions it goes into a notice. No session is attempted.

**Activity.** `beginActivity()` is called by `ChatSessionManager.sendMessage` around `getOrCreateSession` and `runTurn`, and by `executeAction` around its whole turn, including the diff review. It returns an idempotent release function. A count of 0 runs a pending restart (Decision 6).

### 6. CLI settings apply without Reconnect (deferred restart)

- The manager subscribes to the `runtime` settings section (ADR 0012 change events). If `changed` contains a field from `RESTART_FIELDS` (`cliPathOverride`, `cliPath`; `cli-environment-and-discovery` adds its fields), it (re)arms a 1 s timer, like `DiagnosticsService` does for the log path (`src/core/diagnostics/service.ts`).
- **When the timer fires**, it compares `launchKey(settings)` with the key the current runtime was prepared from. The key is the override and the trimmed path, or "discover" when the override is off or the path is blank; change 2 adds the environment settings. The key does not depend on the state: in `missing` or `failed` a changed key always restarts.
  - Same key → nothing happens. Turning the override on with an empty path does not restart.
  - Different key and the activity count is 0 → `reconnect('settings changed')`, without `beforeStop` cancelling anything, because nothing runs.
  - Different key and something runs → `pendingRestart = { reason, since, waitingFor: count }`, emit, log `info` "Restart deferred until N running replies or actions end".
- **When the count drops to 0** with a pending restart: log `info` "Deferred restart runs now (waited X s)", then `reconnect('settings changed')`.
- **User Reconnect** clears `pendingRestart` before queueing. It still cancels running chat turns through `beforeStop`, as the baseline requirement says.
- While `starting`, a settings change behaves the same. The restart queues behind the start (Decision 5, join).
- Log level is not a restart field. diagnostics-logging keeps "A level change reaches the Copilot CLI at its next start".

### 7. Background startup

```ts
async onload() {
  await this.loadSettings();
  this.startDiagnostics();
  this.runtime = new RuntimeManager({...});
  this.addSettingTab(...); registerView(...); addRibbonIcon(...); addCommand(...)…; registerActionCommands();
  this.runtime.subscribe(e => this.onRuntimeStateChanged(e));   // notices, catalog load, chat selectors
  void this.runtime.start();                                     // not awaited
}
```

The notices keep their texts and move to the state listener: not found, failed ("Copilot failed to initialize: …"), "GitHub Copilot initialized successfully" after the catalog loads, and the catalog error. Notices are only shown for changes caused by a start, not for `stopped` during unload.

### 8. Unload

```ts
onunload() {
  abort editor actions (as today);
  const runtime = this.runtime; this.runtime = null;
  void runtime?.shutdown().finally(() => diagnostics?.close());
}
```

- `shutdown()` runs in the queue: `beforeStop()` (cancel chat turns, close chat sessions), then `stop()` raced against `shutdownTimeoutMs` (5 s). On timeout it logs `warn` "Copilot CLI did not stop within 5 s; ending it" and calls `forceStop()`.
- `debug` lines: "Stopping Copilot CLI on unload (waiting up to 5 s)" and the result with its duration.
- The log file closes after the shutdown, so these lines are written. Today the diagnostics close before the stop.
- **Obsidian does not await `onunload()`.** On disable the sequence completes, because the renderer keeps running. When Obsidian quits, the process can end before the 5 s are up. The SDK's child process is then orphaned until its stdin closes; with stdio it is usually ended by the closed pipe, and with TCP on Windows that is not certain. Recorded as a new known-gaps row for 4b.

### 9. Settings tab

- The tab shell gains `onCleanup(fn)`: a section's subscriptions end when the tab redraws or closes.
- `SettingsTabContext` changes:
  - `hasConnection()` becomes `runtimeState()`.
  - `subscribeRuntime(listener)` is added; it returns an unsubscribe function, and the tab shell calls it in `hide()`.
  - `reconnect()` resolves with the settled state.
  - `pendingRestart()` is added.
- The runtime section adds a "Status" setting before "Use custom CLI path". Its description is "<label> — <detail>", for example "Ready — Running /opt/homebrew/bin/copilot (known location)." The label is "Ready", "Starting…", "Not found", "Failed" or "Stopped"; the detail is the reason, or the path in use. (As built: the setting keeps the fixed name "Status", so the tab's layout and tests don't depend on the state.) When a restart is pending it adds "A restart is pending: it runs when the running reply or action ends. Reconnect applies it now and stops running replies."
- Reconnect moves directly under Status and is always shown. Its description becomes "Restart the Copilot CLI with the current settings. Replies that are still running are stopped." (no longer "with the path above"). While a Reconnect runs, the button shows "Reconnecting…" and is disabled (ADR 0014, a running operation shows its state).
- The section updates the Status setting in place on `RuntimeStateChanged`, without redrawing the tab, so a half-typed path keeps its focus.
- "Model catalog" uses `isReady(runtimeState())` where it used `hasConnection()`.

### 10. Log points

Source `runtime-connection` for all (ADR 0015).

| Level | Where | What | Redaction |
|---|---|---|---|
| info | manager, every state change | "Copilot runtime: <previous> → <current>", with the reason, `cliPath` and `foundBy` for ready, and `durationMs` for the start, stop or Reconnect, as details | the error detail goes through structural redaction (a token in an error message is masked, as in today's failed-start test) |
| info | manager | "Restart deferred until N running replies or actions end" (reason as detail); "Deferred restart runs now (waited X s)" | none |
| debug | `SerialQueue` | "Waiting for <running> before <next>", then "<next> started after X ms" | none |
| debug | manager | "Reconnect joined the one already waiting" | none |
| debug | manager `shutdown` | "Stopping Copilot CLI on unload (waiting up to 5 s)", then "Copilot CLI stopped on unload in X ms" | none |
| warn | manager `shutdown` | "Copilot CLI did not stop within 5 s; ending it"; with a known pid "Copilot CLI (pid N) did not stop within 5 s; ending it" | none |
| error | manager start step | "Failed to initialize Copilot SDK client:" with the error as a detail (existing text, now logged where the error is translated into `failed`) | structural |
| warn | manager stop step and shutdown | "Copilot CLI did not stop cleanly; ending it" with the stop error as a detail (then `forceStop()`) | structural |
| warn | manager | "Closing chat sessions before the stop failed" with the error as a detail; the stop goes on | structural |
| error | manager | "Copilot CLI could not be ended:" when `forceStop()` fails | structural |
| error | manager | "Runtime state listener failed:" when a `RuntimeStateChanged` listener throws (the other listeners still run) | structural |
| info | manager `reconnect` | "Reconnect (<reason>) took X ms" | none |
| debug | manager `createSession` | "Session request rejected: the plugin is unloading (state <status>)" (added after verify: a shutdown ends every wait) | none |
| info | SDK adapter `start` | "Copilot CLI started (pid N, transport tcp\|stdio, path …)"; on Windows with a `cmd.exe` shim it adds that the real `copilot.exe` is a child the pid does not cover (added for task 7.8) | none (pids and paths are not secrets) |
| info | SDK adapter, child `exit` event | "Copilot CLI pid N exited (code C, signal S) after X s" | none |
| info | SDK adapter, with each start and exit | "Live Copilot CLI processes: n (pids …)", the children the factory's runtimes started that have not exited | none |
| warn | SDK adapter `start` | "Copilot CLI process id unknown: the SDK client has no cliProcess child; its exit is not logged" (an SDK update dropped the private field) | none |

Kept unchanged: "Attempting to locate GitHub Copilot CLI..." (debug), "Found Copilot CLI at: …" / "via PATH" (info), "Initializing Copilot SDK client with path:" (info), the transport line (debug), "Starting Copilot client..." (debug), "Copilot client started successfully" (info), "Successfully fetched models:" (info), the not-found message (error). These move with their code to `adapters/node/cli-launch.ts` and `adapters/sdk/copilot-runtime.ts`. diagnostics-logging's "Messages the plugin already reports are logged" stays true.

Removed: "Error stopping Copilot SDK client:" (error) in `onunload`. It is replaced by the warn line above, plus an error-level line if `forceStop()` also fails.

### 11. Platform differences

- The transport choice (TCP on Windows, stdio elsewhere) moves into `SdkCopilotRuntime.start()` unchanged.
- `forceStop()` on Windows ends the process; there are no process groups. With TCP the CLI may outlive Obsidian on quit (Decision 8).
- Discovery and environment differences are unchanged here (`cli-environment-and-discovery`).

### Evidence table

Planned locations; `:line` is filled in when built.

| Requirement (spec) | Code (to be) | Test (to be) |
| --- | --- | --- |
| RC: A missing CLI is reported and nothing starts | `src/core/runtime/manager.ts` (`startStep`, `missing`), `src/main.ts` (`onRuntimeStateChanged`, notice), `src/ui/settings/runtime-section.ts` (Status) | `tests/cli-discovery.test.cjs` (baseline, kept), `tests/runtime-manager.test.cjs` "missing", `tests/settings-tab.test.cjs` "status not found" |
| RC: A failed CLI start is reported and the plugin still loads | `manager.ts` (`startStep`, `forceStop` and drop), `src/adapters/sdk/copilot-runtime.ts` (`start`) | `tests/model-catalog.test.cjs` "a failed CLI start…" (baseline, kept), `tests/runtime-manager.test.cjs` "failed start keeps no runtime", `tests/chat-turns.test.cjs` "chat after a failed start" |
| RC: Reconnect restarts the connection with the current settings | `manager.ts` (`reconnect`), `runtime-section.ts` (Reconnect always shown) | `tests/model-catalog.test.cjs` (baseline: sessions close first; new path), `tests/settings-tab.test.cjs` "Reconnect without override", `tests/runtime-manager.test.cjs` "reconnect after missing" |
| RC: The CLI is stopped when the plugin unloads | `manager.ts` (`shutdown`), `main.ts` (`onunload`) | `tests/model-catalog.test.cjs` "unloading the plugin stops the CLI" (baseline), `tests/runtime-manager.test.cjs` "shutdown closes sessions first", "shutdown times out → forceStop + warn" |
| RC: Plugin load does not wait for the CLI | `main.ts` (`onload`, `void runtime.start()`) | `tests/plugin-load.test.cjs` "commands exist while start is pending" |
| RC: Chat and actions wait while Copilot is starting | `manager.ts` (`whenSettled`, `createSession`), `src/chatSession.ts`, `src/chatView.ts` (placeholder), `main.ts` (`executeAction`) | `tests/runtime-manager.test.cjs` "createSession waits", "abort cancels the wait"; `tests/chat-turns.test.cjs` "message during startup", "Stop while waiting" |
| RC: Chat and actions report a runtime that isn't running | `src/core/runtime/state.ts` (`describeRuntimeState`), `chatView.ts`, `main.ts` (`executeAction`) | `tests/runtime-state.test.cjs`, `tests/chat-turns.test.cjs` "not running", `tests/model-catalog.test.cjs` "action without a CLI" |
| RC: Start, stop and Reconnect run one at a time | `src/core/runtime/serial-queue.ts`, `manager.ts` | `tests/serial-queue.test.cjs`, `tests/runtime-manager.test.cjs` "reconnect during startup: at most one runtime alive" |
| RC: A second Reconnect joins the one already waiting | `manager.ts` (`queuedReconnect`) | `tests/runtime-manager.test.cjs` "double reconnect: one stop, one start"; "reconnect after settings read queues one more" |
| RC: The Copilot CLI section shows the runtime state | `runtime-section.ts` (Status, `subscribeRuntime`), `src/ui/settings/context.ts` | `tests/settings-tab.test.cjs` "status updates in place" |
| RC: CLI settings apply without Reconnect | `src/core/runtime/restart-policy.ts`, `manager.ts` (`onSettingsChanged`) | `tests/runtime-manager.test.cjs` "debounced restart once", "same launch key: no restart", "fix a wrong path" |
| RC: A pending restart waits for running replies and actions | `manager.ts` (`beginActivity`, `pendingRestart`), `runtime-section.ts` | `tests/runtime-manager.test.cjs` "deferred until activity ends", "Reconnect replaces pending"; `tests/settings-tab.test.cjs` "pending text" |
| PS: The settings tab has one section per capability, in a fixed order | `runtime-section.ts` | `tests/settings-tab-sections.test.cjs` |
| PS: Buttons in the settings tab follow one style rule | `runtime-section.ts` | `tests/button-styles.test.cjs` (override off case) |

### Test plan

- **Baseline first** (tasks group 1), against today's `main.ts`. These cover what the move touches and has no test yet: override with a trimmed path; override on with an empty path → discovery; Windows `%APPDATA%\npm\copilot.cmd` found; Reconnect with a new path starts the new path; Linux CLI on `PATH`. The existing tests (Homebrew, `which`, none found, failed start, unload, sessions close before stop) are listed in tasks.md and must stay green through the move.
- **Fakes:** `tests/helpers/fake-runtime.cjs`, a `CopilotRuntimeFactory` whose runtimes record calls and whose `start` and `stop` resolve on demand (deferred). Used with `fakeTimers()` and `recordingLogger()`.
- **Log points:** each row of Decision 10 gets a recording-log assertion (source, level, text, and redaction for the error detail).

## Risks / Trade-offs

- [The wait while starting may feel like a hang if the CLI start hangs] → The placeholder says that Copilot is starting, and Stop works. A start that never settles needs a hung SDK `start()`; 4b's start timeout and version check cover it.
- [A deferred restart may wait a long time behind a slow action (the 64 s MCP startup, known gaps)] → The section shows the pending restart and offers Reconnect.
- [The type parameter `S` leaks SDK sessions through core signatures] → `S` is never inspected in core. chat-session replaces it with the session port.
- [Quit may orphan the CLI] → bounded wait plus `forceStop()` on disable. Quit is recorded as a known gap for 4b.
- [Moving the notices to a state listener can change their order] → baseline tests assert the texts; order is not specified.

## Migration Plan

No data migration. Rollback: revert the change. Settings are unchanged.

## Open Questions

- Shutdown timeout of 5 s: measured in manual check 7.6 on 2026-11-29 (macOS, stdio): the stop on disable took 921 ms, including closing the chat sessions. 5 s leaves room for a slow MCP shutdown. Changing the constant changes no spec text ("bounded").
