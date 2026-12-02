# Proposal

**Depends on `runtime-health-checks`.** Apply and archive that change first: this one adds the state `crashed` next to its `incompatible` and `signed-out`, and modifies one requirement in the text that change gives it.

## Why

A CLI that exits on its own goes unnoticed (known gaps F9): every later request fails, nothing restarts it, and a running reply hangs until its inactivity limit. A CLI can also outlive Obsidian. Obsidian does not await `onunload()`, and on Windows a reload left the old CLI (pid 27964) running next to the new one. Measured on this Mac on 2026-11-29: a stdio CLI ends when its parent dies, but a TCP CLI keeps running, and Windows always uses TCP. And the CLI's stderr never reaches the plugin log, so a crash leaves no trace there.

This is runtime-connection 4b, second half. With `runtime-health-checks` it closes M0.

## What Changes

- **Crash detection.** The SDK adapter's `onExit` (unused until now) fires when the CLI process exits and the plugin did not stop it. The manager then:
  - drops the runtime;
  - ends running chat turns and editor actions with "Copilot stopped unexpectedly", without sending them again;
  - sets the new state `crashed` with the exit code, signal, the last stderr lines and the restart count.
- **Restart after a crash.** Up to 3 automatic restarts within 10 minutes, after 2 s, 10 s and 30 s, through the normal serialized start. After the third crash in the window, the state stays `crashed` and Status points to Reconnect. Reconnect, or 10 minutes without a crash, resets the count. A message sent while a restart waits for it waits too. A crash during the start step is a failed start, not a crash.
- **CLI stderr in the plugin log.** Each line at debug, through the logger (redacted, capped at 2 KB). The last 50 lines are kept per process; on a crash they go into the error entry, and Status shows the last 5. The SDK's own `[copilot-sdk]` and `[CLI subprocess]` lines still go to Obsidian's console.
- **CLIs left behind by an earlier instance** ([ADR 0018](../../../docs/adr/0018-end-only-processes-the-plugin-can-prove-it-started.md), Accepted).
  - The plugin records each CLI it starts in a PID file next to its log file, outside the vault, and removes the entry on a clean exit.
  - Before the first start after load, it ends each recorded process that still runs, but only when the process's image name and start time match the record. On Windows it ends the whole tree, so a `.cmd` shim's `copilot.exe` goes with it.
  - A process that fails either check is never touched, only logged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-connection`:
  - MODIFIED "Chat and actions report a runtime that isn't running" (in the text `runtime-health-checks` gives it): a crash without a restart.
  - ADDED:
    - the Copilot CLI section shows a crash;
    - a CLI that exits on its own is detected;
    - running replies and actions end when the CLI stops unexpectedly;
    - Copilot restarts after a crash, within limits;
    - the CLI's error output reaches the plugin log;
    - a CLI left behind by an earlier instance is ended;
    - a process that is not shown to be the plugin's CLI is never ended.

**Settings and log output:**
- *plugin-settings:* no new or changed settings. The restart limits are fixed (design.md).
- *diagnostics-logging:* new `runtime-connection` lines:
  - info: each restart attempt, the limit reached, a left-behind CLI ended;
  - debug: each stderr line, PID-file reads and writes, each process check;
  - warn: a recorded PID that doesn't match, a PID file that can't be read or written;
  - error: a crash, with the exit and the last stderr lines.

  CLI stderr goes through the logger's redaction. See design.md, Log points.

**Known gaps (`docs/known-gaps.md`).** Set when applied:
- F9, the open part (crash detection and restart) → fixed. F9 is then fixed as a whole.
- "Obsidian does not await `onunload()`" → partly fixed. A left-behind CLI is ended at the next start of the plugin. Between a quit and the next start it still runs, and where the Windows identity check can't run (design.md Decision 6), it is only reported.
- "The CLI's stderr and crash output do not reach the plugin log" → partly fixed. The CLI's stderr reaches the log. The SDK's own `[copilot-sdk]` and `[CLI subprocess]` lines still go only to Obsidian's console; that stays open until the SDK offers a hook.
- New rows planned:
  - **Nothing ties the CLI to Obsidian's process:** no CLI option or SDK setting does it, and a TCP CLI outlives its parent (measured). Open; see design.md, Decision 7.
  - **On Windows, the identity check reads the start time through PowerShell:** where PowerShell is blocked, left-behind CLIs are reported but not ended. Open.

## Out of scope

- Version, protocol and sign-in checks, start timeout, override path, WinGet folder: `runtime-health-checks`.
- Passing session errors to the chat: chat-session.
- MCP server status and failures: mcp-servers.
- A setting for the restart limits: not planned.
- Capturing the SDK's own `[copilot-sdk]` lines in the plugin log: later, only if the SDK offers a hook.
- Tying the CLI to Obsidian's process (a Windows job object, a parent-pid watch inside the CLI): not built; design.md Decision 7 reports what was found.

## Impact

- **Code:**
  - core: `src/core/runtime/manager.ts` (crash handling, restart timer, `onRuntimeLost`), `state.ts` (`crashed`), `src/core/runtime/crash-policy.ts` (new: the window, delays and reset), `src/core/runtime/leftovers.ts` (new: "is this PID ours"), `src/core/ports/copilot-runtime.ts` (`onExit` with the stderr tail), `src/core/ports/processes.ts` (new: `ProcessTable`, `PidRecord`).
  - adapters: `src/adapters/sdk/copilot-runtime.ts` (`onExit` wired, stderr listener and ring buffer, PID record on spawn and exit), `src/adapters/node/pid-file.ts` (new), `src/adapters/node/process-table.ts` (new: `ps`, `tasklist`, PowerShell start time, `taskkill`, `process.kill`).
  - UI: `src/ui/settings/runtime-section.ts` (the crashed text and the last stderr lines).
  - wiring: `src/main.ts` (`onRuntimeLost`: end chat turns and actions; the leftover sweep before the first start).
- **Dependencies:** none added (design.md, Libraries considered).
- **Docs:** ADR 0018 (Accepted) and its row in `docs/adr/README.md`; `docs/architecture.md` (the `crashed` state, the crash flow, the PID file); `docs/known-gaps.md`.
