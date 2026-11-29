# Design

Depends on `runtime-health-checks`: its start step (with the version and sign-in checks and the 30 s timeout), its states `incompatible` and `signed-out`, and the `ready` fields. Policy for ending processes: [ADR 0018](../../../docs/adr/0018-end-only-processes-the-plugin-can-prove-it-started.md) (Accepted).

## Context

**What exists after 4a and `runtime-health-checks`:**
- The SDK adapter's `watchProcess()` (`src/adapters/sdk/copilot-runtime.ts`) reads the spawned child from the SDK's private `cliProcess` field. It logs the pid, the exit (code, signal, lifetime) and the live count, and `stop()` waits for the child's `exit` event.
- `onExit(listener)` is on the port but never fires ("unused until 4b").
- `CliProcessTracker` counts live children per factory.

**SDK 2.0.4:**
- The spawn (`dist/client.js:3590–3700`) listens to `stderr` and copies each line to `process.stderr` as `[CLI subprocess] …`, keeping a buffer for its start errors.
- On the child's `exit` it rejects `processExitPromise`.
- The connection's `exit` handler (`:4162`) and `markDisconnected` (`:4119`) mark the connection closed.
- Requests on a closed connection reject; a new `start()` would spawn a new process. No auto-restart exists.

**Measured on 2026-11-29 (this Mac), a parent process killed with SIGKILL:**
- stdio CLI (pid 75798): ended with its parent; the closed pipe ends it.
- TCP CLI (pid 75885): **still running 3 s later**. Windows always uses TCP, which matches the pid 27964 left running by a reload on Windows the same day.
- `copilot --help` lists no option that ties the CLI to its parent, and the SDK's `CopilotClientOptions` have none.

**`ps` on macOS:**
- `ps -o comm=,lstart= -p N` cuts `comm` to 16 characters and prints `lstart` in the user's locale ("So. 29 Nov. 23:36:41 2026").
- `LC_ALL=C ps -ww -o lstart=,comm= -p N` prints "Sun Nov 29 22:28:59 2026     /opt/homebrew/…/copilot". `new Date(<lstart>)` parses it as local time, with 1 s resolution.

**Windows:** `tasklist /FI "PID eq N" /FO CSV /NH` gives the image name but **no start time**. `(Get-Process -Id N).StartTime` gives it, through PowerShell.

## Goals / Non-Goals

**Goals:**
- A crash is noticed at once, running turns end with a clear message, and Copilot comes back by itself a few times.
- The CLI's stderr is in the plugin log, and the last lines are visible after a crash.
- A CLI left behind by an earlier instance is ended at the next start, without ever touching a process that isn't provably ours (ADR 0018).
- The restart policy and the "is this ours" decision are pure core code.

**Non-Goals:**
- Retrying a turn after a crash.
- Tying the CLI to Obsidian's process (Decision 7 reports what was found).
- The SDK's own console lines in the plugin log.
- Settings for the limits.

## Decisions

### 1. Port changes

```ts
// src/core/ports/copilot-runtime.ts
export interface CliExit {
  code: number | null;
  signal: string | null;
  /** The last stderr lines of this process, oldest first (at most 50). */
  lastStderr: string[];
}
interface CopilotRuntime<S> {
  …
  /** Fires once when the process exits and neither stop() nor forceStop() was called. */
  onExit(listener: (exit: CliExit) => void): () => void;
}

// src/core/ports/processes.ts (new)
export interface PidRecord { pid: number; startedAt: string; image: string; cliPath: string; vaultId: string }
export interface PidFile { read(): Promise<PidRecord[] | null>; add(record: PidRecord): Promise<void>; remove(pid: number): Promise<void> }
export interface ProcessInfo { image: string; startedAt: string | null }   // startedAt null: unreadable
export interface ProcessTable {
  lookup(pid: number): Promise<ProcessInfo | 'gone'>;
  endTree(pid: number): Promise<void>;
}
```

`onExit` keeps its name and signature shape. The info object gains `lastStderr`; nothing reads it today.

### 2. Crash detection and the crashed state

- **Adapter:** `stop()` and `forceStop()` set a flag before they act. On the child's `exit`, when the flag is not set, the adapter calls the `onExit` listeners once, with code, signal and the stderr ring (Decision 4).
- **Manager:** it subscribes to `onExit` for each runtime it creates. The listener acts only when:
  - that runtime is still the current one;
  - no start step is running for it (an exit during the start step is a failed start, which the start step already reports);
  - the state is `ready` or `signed-out`.
- **Then the manager:**
  1. drops the runtime. It calls `forceStop()` to release the SDK client, whose process is already gone, but never `stop()`, which would wait on a dead connection;
  2. calls `onRuntimeLost('Copilot stopped unexpectedly')` (Decision 3);
  3. sets the state, logs the crash at error, and schedules the restart (Decision 5).

```ts
| { status: 'crashed'; cliPath: string; code: number | null; signal: string | null;
    lastStderr: string[];            // the last 50; Status shows the last 5
    restarts: number;                // restarts already used in the window
    nextRestartAt: number | null }   // null: limit reached, Reconnect needed
```

Texts:

| State | Label | Detail (Status) | Not running |
|---|---|---|---|
| `crashed`, restart pending | Stopped unexpectedly | "The Copilot CLI exited (code C, signal S). Restarting in N s (restart R of 3)." + the last 5 stderr lines | — (requests wait, Decision 5) |
| `crashed`, limit reached | Stopped unexpectedly | "The Copilot CLI exited (code C, signal S) 3 times within 10 minutes. Use Reconnect to start it again." + the last 5 stderr lines | "Copilot stopped unexpectedly and was not restarted. Use Reconnect in Settings → Copilot Agents → Copilot CLI." |

### 3. What running turns and actions see

`RuntimeManagerOptions` gains `onRuntimeLost?: (reason: string) => void`. `main.ts` wires it to:
- each chat view's new `endRunningTurn(reason)`, which aborts the turn's controller with `reason`. The view shows the text streamed so far plus "_Copilot stopped unexpectedly_", marks the turn failed rather than cancelled, and drops the thread's session **without** `disconnect()`, because the connection is dead;
- the editor actions' abort controllers, with the notice "Copilot stopped unexpectedly". Nothing is inserted.

Turns are never sent again by the plugin. The user sends the message again once Copilot is back.

### 4. CLI stderr: log lines and ring buffer (adapter)

- In `watchProcess()`, add a listener to `child.stderr` beside the SDK's own; the SDK's listener is left in place.
- Bytes are split into lines on `\n` (`\r` trimmed). A partial last line waits for the next chunk. Each line is cut at 2 KB with " …(cut)".
- Each line is logged at debug as "CLI stderr: <line>", through the logger, so text redaction applies.
- A ring buffer per process keeps the last 50 lines and goes with the `onExit` info.
- `process.stderr` is not patched, so the SDK's `[CLI subprocess]` and `[copilot-sdk]` copies still go to Obsidian's console (known-gaps row).

### 5. Restart policy (core)

`src/core/runtime/crash-policy.ts`:

```ts
export const CRASH_WINDOW_MS = 10 * 60_000;
export const RESTART_DELAYS_MS = [2_000, 10_000, 30_000];
export function nextRestart(crashTimes: number[], now: number): { delayMs: number; attempt: number } | null;
```

- **The count:** crash times older than the window are dropped. With n crashes left in the window (the new one included), restart number n waits `RESTART_DELAYS_MS[n-1]`; when n > 3 → `null`, the limit.
- **The manager:**
  - schedules the restart with its injected timers, as a queued start (`start('crash restart')`), so 4a's lock and deferred-restart rules apply;
  - logs info "Restarting Copilot CLI in N s (restart R of 3)" at scheduling, and the state change at the start;
  - when the limit is reached, logs info "Copilot CLI crashed 3 times within 10 minutes; not restarting" and keeps `crashed` with `nextRestartAt: null`.
- **Waiting:** while a restart is scheduled, `isSettled()` is false. `waiting` is then true, so a chat message or action waits and shows "Copilot is starting", as for a queued start. After the limit, requests get `RuntimeNotRunning(crashed)`.
- **Reset:** Reconnect (by the user, a settings restart or "Check again") clears the crash times and cancels a scheduled restart. A runtime that stays `ready` or `signed-out` for `CRASH_WINDOW_MS` clears them too. A shutdown cancels a scheduled restart.
- A crash restart that fails to start becomes `failed`, as any start. It is not counted as a crash.

### 6. CLIs left behind by an earlier instance (ADR 0018)

**PID file** (`src/adapters/node/pid-file.ts`):
- **Location:** next to the default log file (ADR 0008, ADR 0016), as `<default log file name without .log>.cli-pids.json`, in the OS log folder. It is per vault, outside the vault, and stays there even when "Log-file path" is changed.
- **Format:**

  ```json
  { "version": 1, "entries": [ { "pid": 27964, "startedAt": "2026-11-29T21:28:59.000Z", "image": "copilot.exe", "cliPath": "C:\\…\\copilot.exe", "vaultId": "bef1e6" } ] }
  ```

  `startedAt` is the time the plugin saw the spawn. `image` is the basename of the spawned file (`copilot`, `copilot.exe`, `cmd.exe` for a shim, `node` for a loader).
- **Writes:** temp file plus rename. `add` at each spawn, from the SDK adapter's `watchProcess()`. `remove` on each exit the plugin saw, clean or crash.
- **Errors:** an unreadable or unwritable file → warn "Copilot CLI PID file could not be read/written", and startup goes on.

**The sweep** (launcher, before the first `prepare()` after plugin load, once per load):

1. `read()`. For each entry, `ProcessTable.lookup(pid)`.
2. Core `leftoverAction(record, info, now) → 'end' | 'gone' | { keep: reason }` (`src/core/runtime/leftovers.ts`):
   - `'gone'` when the process doesn't exist;
   - `'end'` only when `basename(info.image)` equals `record.image` (case-insensitive on Windows) **and** `|info.startedAt − record.startedAt| ≤ 2 s`;
   - otherwise `{ keep }`, with reason "image <x> ≠ <y>", "started at <t>, recorded <r>" or "start time unreadable".
3. `'end'` → `endTree(pid)`, then info "Ended a Copilot CLI left behind by an earlier instance (pid N, started X ago)". `{ keep }` → warn "Not ending pid N: <reason>". Every entry is then removed from the file; a mismatch or a gone process can never be ours again.

**Process lookups per OS** (`src/adapters/node/process-table.ts`, `execFile` with a 5 s timeout, no shell):

| | Image | Start time | End |
|---|---|---|---|
| macOS, Linux | `LC_ALL=C ps -ww -o lstart=,comm= -p N` → `comm` basename (macOS full path, Linux the 15-character name) | `lstart` from the same line, `new Date(...)`, local time, 1 s resolution | `process.kill(N, 'SIGTERM')`, then `SIGKILL` after 2 s if it still runs |
| Windows | `tasklist /FI "PID eq N" /FO CSV /NH` → first column | `powershell.exe -NoProfile -NonInteractive -Command "(Get-Process -Id N).StartTime.ToUniversalTime().ToString('o')"` through `execFile` | `taskkill /PID N /T /F` |

- **Beyond the task's lookup list:** `tasklist` has no start time, so Windows needs PowerShell for the second proof. It runs through `execFile` with an argument array, so `cmd.exe` never parses it; 4a's PowerShell bug came from `cmd.exe` quoting. Where PowerShell is blocked or slow, the start time is unreadable, so `{ keep }`: such a CLI is reported, not ended (new known-gaps row).
- **macOS and Linux kill a single process, not a group:** the SDK does not spawn the CLI detached, so it shares Obsidian's process group. With the native binary first (4a), the recorded process is the CLI itself. A loader (`node`) with a native grandchild is the rare case left (known-gaps row).

### 7. Tying the CLI to its parent: what was found

- **stdio** (macOS, Linux): the CLI ends with its parent already (measured). The sweep is a backstop there.
- **TCP** (Windows): nothing ties it. There is no CLI option (`--help`) and no SDK option.
- **Options seen, not built:**
  - a Windows job object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, which needs native calls (`koffi` is external and unused, AGENTS.md);
  - a watchdog process, which would be one more process to leave behind;
  - passing Obsidian's pid to the CLI, which has no such option.

  Reported here and as an open known-gaps row (ADR 0018, Alternatives).

### 8. Log points

Source `runtime-connection` for all.

| Level | Where | What | Redaction |
|---|---|---|---|
| error | manager | "Copilot CLI pid N stopped unexpectedly (code C, signal S)", with the last stderr lines as a detail | text redaction of the lines |
| info | manager | "Restarting Copilot CLI in N s (restart R of 3)"; "Copilot CLI crashed 3 times within 10 minutes; not restarting" | none |
| info | sweep | "Ended a Copilot CLI left behind by an earlier instance (pid N, started X ago)" | none |
| debug | adapter | "CLI stderr: <line>" (≤ 2 KB) | text redaction |
| debug | `pid-file.ts` | "Copilot CLI PID file: read N entries / added pid N / removed pid N" | none |
| debug | sweep | "Checking pid N: <image>, started <t> → end / gone / keep (<reason>)" | none |
| warn | sweep | "Not ending pid N: <reason>" | none |
| warn | `pid-file.ts` | "Copilot CLI PID file could not be read / written", with the error | structural |

The existing exit line ("Copilot CLI pid N exited …") and the live count stay as they are.

### 9. Platform differences

| | macOS | Linux | Windows |
|---|---|---|---|
| CLI outlives a dead parent | no (stdio, measured) | no (stdio) | yes (TCP; seen with pid 27964) |
| Image and start time | `ps` with `LC_ALL=C` | `ps` | `tasklist` and PowerShell `Get-Process` |
| Ending | SIGTERM, then SIGKILL | same | `taskkill /T /F` (tree: shim, `copilot.exe`, MCP servers) |
| stderr | stdio pipe | stdio pipe | pipe (TCP connection, stderr still piped) |

### 10. Libraries considered

| Package | Version | Decision |
|---|---|---|
| `tree-kill` | 1.2.2 | Not used. On Windows it runs `taskkill /T /F` itself, so the plain `execFile` call is as short. On POSIX it walks the tree with `ps`, which ADR 0018's one-process rule doesn't need |
| `ps-list`, `find-process`, `pidusage` | — | Rejected. `ps-list` is ESM-only and ships a native helper on Windows; `tasklist`, `ps` and one PowerShell call cover the two proofs |
| `p-retry`, `exponential-backoff` | — | Rejected. Core can't import them (ADR 0011), and three fixed delays need no library |
| `execa` | — | Not needed; `execFile` with `timeout`, as in 4a |

### Evidence table

Planned locations; `:line` is filled in when built.

| Requirement (spec) | Code (to be) | Test (to be) |
| --- | --- | --- |
| RC: The Copilot CLI section shows a crash | `src/core/runtime/state.ts` (`crashed` texts), `src/ui/settings/runtime-section.ts` | `tests/runtime-state.test.cjs`, `tests/settings-tab.test.cjs` |
| RC: Chat and actions report a runtime that isn't running (crashed) | `state.ts`, `manager.ts` (`createSession` after the limit) | `tests/chat-turns.test.cjs` |
| RC: A CLI that exits on its own is detected | `src/adapters/sdk/copilot-runtime.ts` (`onExit`), `src/core/runtime/manager.ts` (crash handler) | `tests/sdk-copilot-runtime.test.cjs` (exit without stop fires, after stop doesn't), `tests/runtime-manager.test.cjs`; integration test |
| RC: Running replies and actions end when the CLI stops unexpectedly | `manager.ts` (`onRuntimeLost`), `src/main.ts`, `src/chatView.ts` (`endRunningTurn`) | `tests/chat-turns.test.cjs` |
| RC: Copilot restarts after a crash, within limits | `src/core/runtime/crash-policy.ts`, `manager.ts` | `tests/crash-policy.test.cjs`, `tests/runtime-manager.test.cjs` (fake timers); integration test |
| RC: The CLI's error output reaches the plugin log | adapter (`watchProcess` stderr) | `tests/sdk-copilot-runtime.test.cjs` (lines, 2 KB cap, ring of 50, redaction) |
| RC: A CLI left behind by an earlier instance is ended | `src/adapters/node/pid-file.ts`, `src/adapters/node/process-table.ts`, launcher sweep | `tests/pid-file.test.cjs`, `tests/process-table.test.cjs` (stubbed `execFile`, the measured `ps` output), `tests/cli-launch.test.cjs` (sweep) |
| RC: A process that is not shown to be the plugin's CLI is never ended | `src/core/runtime/leftovers.ts` | `tests/leftovers.test.cjs` (image mismatch, time mismatch, unreadable time, gone, match) |

### Test plan

- **Baseline first:** "The CLI is stopped when the plugin unloads" (the existing tests stay green; a clean stop removes the PID entry), and "Reconnect restarts the connection with the current settings" (Reconnect resets the crash count).
- **Fakes:** `fake-runtime.cjs` gains `crash(exit)` to fire `onExit`. `fake-launcher.cjs` gains a fake `ProcessTable` and `PidFile`.
- **Integration** (`tests-integration/runtime-crash.test.cjs`, opt-in): start the real CLI through the manager, kill its pid from outside with `process.kill(pid, 'SIGKILL')`, and wait for:
  1. `crashed` with code or signal;
  2. a restart after about 2 s;
  3. `ready` with a new pid.

  The PID file lives in a temp folder. Nothing about the user's configuration is asserted (ADR 0010).

## Risks / Trade-offs

- [Ending the wrong process] → two proofs, never by name alone, never while this instance runs a CLI, and an unreadable proof means no action (ADR 0018).
- [A crash loop wastes resources] → 3 restarts in 10 minutes, then Reconnect.
- [stderr floods the log at debug] → debug only, 2 KB per line, and the log file rotates (ADR 0008).
- [A dead connection makes `stop()` hang] → after a crash only `forceStop()` is called.
- [PowerShell is slow or blocked on managed Windows machines] → 5 s timeout; the leftover is reported, not ended.

## Migration Plan

No data migration and no setting. The PID file is new and created on demand. Rollback: revert; a leftover PID file is ignored.

## Open Questions

- **The Windows tree kill is not measured yet:** that `taskkill /T /F` on a `.cmd` shim's `cmd.exe` ends its `copilot.exe` and the MCP servers. It is a human Windows check (tasks).
- **macOS and Linux with an npm loader CLI** (`node` with a native grandchild): with native-first it should not occur. Whether SIGTERM to the loader ends its child is not measured.
