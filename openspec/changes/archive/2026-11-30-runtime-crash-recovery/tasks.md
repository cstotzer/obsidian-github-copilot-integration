# Tasks

Start only after `runtime-health-checks` is applied and archived; this change builds on its start step and states.

## 1. Baseline tests

- [x] 1.1 Confirm the baseline tests for "The CLI is stopped when the plugin unloads" and "Reconnect restarts the connection with the current settings" are green against the code after `runtime-health-checks`, and list them here. Verify: `npm test`.
  - Green on 2026-11-30 after `runtime-health-checks` was archived (541 tests):
    - **The CLI is stopped when the plugin unloads:** `tests/model-catalog.test.cjs:338`, `:348`; `tests/runtime-manager.test.cjs:402`, `:411`, `:423`, `:431`, `:442`, `:457`, `:501`.
    - **Reconnect restarts the connection with the current settings:** `tests/runtime-manager.test.cjs:138`, `:147`, `:156`, `:167`, `:185`, `:386`; `tests/cli-discovery.test.cjs:225`; `tests/model-catalog.test.cjs:204`, `:377`.
- [x] 1.2 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.

## 2. Core

- [x] 2.1 `src/core/runtime/crash-policy.ts` (Decision 5). Verify: `tests/crash-policy.test.cjs`:
  - delays of 2 s, 10 s and 30 s;
  - `null` on the fourth crash in the window;
  - old crashes dropped after 10 minutes.
- [x] 2.2 `src/core/runtime/leftovers.ts` (Decision 6). Verify: `tests/leftovers.test.cjs`:
  - match → `end`, gone → `gone`;
  - image mismatch, start time off by more than 2 s, and an unreadable start time → `keep`, with the reason;
  - case-insensitive image on Windows.
- [x] 2.3 `state.ts`: the `crashed` member and texts (Decision 2). Verify: `tests/runtime-state.test.cjs`, both texts and the last 5 stderr lines.
- [x] 2.4 Ports: `CliExit`, `onExit` info; `src/core/ports/processes.ts`. Verify: `npm run lint`, `npm run typecheck`.
- [x] 2.5 Group check: `npm test`, `npm run build:release` pass.
  - 2026-11-30: 560 tests, lint, typecheck and the release build pass. Built differently from design.md (for verify):
    - `leftoverAction(record, info, platform)` takes the platform (case-insensitive image on Windows; Linux's 15-character `comm` matches a prefix of the recorded image), not `now`.
    - `crashed` also carries `pid` (for the error line) and `restartDelayMs` (for "Restarting in N s"); `describeRuntimeState` returns the last 5 stderr lines as `lines`, so Status can show them as lines.
    - A `crashed` state with a restart pending has a not-running text too ("Copilot stopped unexpectedly and is restarting."), as a fallback; requests wait then (Decision 5).

## 3. Adapters

- [x] 3.1 SDK adapter: `onExit` fires only for an exit not caused by `stop()`/`forceStop()`; the stderr listener with lines, the 2 KB cap and the 50-line ring; the PID record on spawn and exit (Decisions 2, 4, 6). Verify: `tests/sdk-copilot-runtime.test.cjs` with the fake child:
  - an exit after `stop` does not fire;
  - an exit without it fires once, with the ring;
  - lines split across chunks;
  - redaction of a line holding a registered secret;
  - add and remove on the fake `PidFile`.
  - 2026-11-30: also beyond design.md: `start()` looks for the spawned child every 25 ms while the SDK's start runs (`SPAWN_POLL_MS`), so stderr, the PID record and the pid are there from the spawn on, also for a start that hangs. The recorded `startedAt` is then within about 25 ms of the spawn, not the end of a start that may take 15 s on Windows, which the 2 s tolerance of Decision 6 needs. `onExit` fires for any exit without `stop()`/`forceStop()`; the manager decides whether it is a crash (Decision 2).
- [x] 3.2 `src/adapters/node/pid-file.ts`. Verify: `tests/pid-file.test.cjs` on a temp folder:
  - add, remove, read;
  - an atomic write (temp file plus rename);
  - an unreadable file → `null` and a warn line.
- [x] 3.3 `src/adapters/node/process-table.ts`. Verify: `tests/process-table.test.cjs` with a stubbed `execFile`:
  - the measured macOS `ps` line (`Sun Nov 29 22:28:59 2026     /opt/homebrew/…/copilot`) and a Linux line;
  - a `tasklist` CSV line and the PowerShell ISO time;
  - "no tasks" output → `gone`;
  - a PowerShell failure → `startedAt: null`;
  - `endTree` calls `taskkill /PID N /T /F` on win32, and SIGTERM then SIGKILL on POSIX (fake timers);
  - `LC_ALL=C` in the `ps` environment.
- [x] 3.4 Group check: `npm test`, `npm run build:release` pass.

## 4. Manager, launcher, wiring

- [x] 4.1 Crash handling in the manager (Decision 2). Verify: `tests/runtime-manager.test.cjs`:
  - `ready` + crash → `crashed`, `forceStop` but no `stop`, `onRuntimeLost` called, the error line with the stderr detail;
  - a crash during the start step → `failed`, no restart;
  - a crash of a runtime that is no longer current → ignored.
- [x] 4.2 Restarts (Decision 5). Verify, with fake timers:
  - restarts after 2 s, 10 s and 30 s, and the fourth crash stays `crashed` with `nextRestartAt: null`;
  - Reconnect resets the count and cancels a pending restart;
  - 10 minutes `ready` resets the count;
  - shutdown cancels a pending restart;
  - `waiting` is true while a restart is pending, and a `createSession` sent then waits and runs on the new CLI.
  - 2026-11-30: `tests/runtime-manager.test.cjs` (11 new tests), with `crash(exit)` on the fake runtime. Built that way:
    - An exit during the start step is kept on the start attempt; the step then ends `failed` with "The Copilot CLI exited during the start (code C)" and the stderr lines at error, instead of `ready` on a dead CLI.
    - "10 minutes `ready` resets the count" needs no timer: every crash before 10 minutes without one is outside the window (`recentCrashes`).
    - `stop()` cancels a scheduled restart too, like Reconnect and shutdown.
- [x] 4.3 The leftover sweep before the first start after load (Decision 6). Verify: `tests/cli-launch.test.cjs` with the fake `PidFile` and `ProcessTable`:
  - a match is ended and removed;
  - a mismatch is kept, logged at warn and removed from the file;
  - a gone entry is removed;
  - the sweep runs once per load, not on Reconnect.
  - 2026-11-30: wired in `main.ts` (`processPorts`): one `JsonPidFile` next to the default log file for the launcher's sweep and the SDK factory's records, `vaultId` = the log file's base name (`<vault>-<id>`), and `NodeProcessTable`. Without a default log file path (before the diagnostics start) neither is used. Tests: `tests/plugin-load.test.cjs`; the tests that load `main.ts` stub both adapters (`tests/helpers/diagnostics-stubs.cjs`).
- [x] 4.4 `main.ts` and `chatView.ts`: `onRuntimeLost` ends running chat turns ("Copilot stopped unexpectedly", text kept, session dropped without `disconnect`) and editor actions (notice, nothing inserted) (Decision 3). Verify: `tests/chat-turns.test.cjs`.
  - 2026-11-30: the abort carries a `RuntimeLost` reason (`src/turnRunner.ts`). `runTurn` then ends the turn at once as `failed` with `runtimeLost`, keeps the text and sends no `abort()` to the dead CLI; without that it would wait `ABORT_CONFIRM_MS` (10 s) for a confirm. Every chat view forgets all its sessions (`forgetAllSessions`), not only the running thread's: they all belonged to the CLI that is gone. The crash is logged at error by the manager; chat and actions log their end at warn.
- [x] 4.5 Status: the crashed texts with the last 5 stderr lines, Reconnect after the limit. Verify: `tests/settings-tab.test.cjs`.
  - 2026-11-30: the lines follow the description after "Last error output:", one per line; the Status description keeps line breaks (`white-space: pre-line`). Reconnect stays shown and the call-to-action in `crashed`.
- [x] 4.6 Log points of design.md Decision 8. Verify: recording-log tests for each row, including redaction of a stderr line.
  - 2026-11-30, one recording-log test per row of Decision 8:
    - error, crash with the stderr lines (redacted): `tests/runtime-manager.test.cjs` ("ready + crash → crashed", "log: the crash error carries the stderr lines through redaction");
    - info, restart and limit: `tests/runtime-manager.test.cjs` ("restarts after 2 s, 10 s and 30 s");
    - info, a left-behind CLI ended; debug, each process check; warn, "Not ending pid N": `tests/cli-launch.test.cjs` (sweep tests);
    - debug, each stderr line (redacted): `tests/sdk-copilot-runtime.test.cjs` ("stderr: …");
    - debug, PID-file reads and writes; warn, PID file unreadable or unwritable: `tests/pid-file.test.cjs`.
- [x] 4.7 Integration test `tests-integration/runtime-crash.test.cjs` (design.md Test plan). Verify: `npm run test:integration` passes on this Mac; `npm test` does not run it.
  - 2026-11-30 on this Mac (CLI 1.0.117, stdio): `crashed` 5 ms after `SIGKILL` (signal SIGKILL, restart 1 of 3, 2 s), `ready` again 2.6 s after the kill with a new pid, and the PID file holds only the new pid. `npm test` does not run it (`tests-integration/`).
  - In the same `npm run test:integration` run, `tool-permissions.test.cjs` failed twice on its read check ("the model never requested a read tool": the model answered without trying the tool). Neither that test nor `src/sessionPolicy.ts` changed since `09068f0`, where it passed once; it is the model's behaviour, not this change. Left as is.
- [x] 4.8 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.
  - 2026-11-30: 612 tests, lint, typecheck and the release build pass.

## 5. Documentation

- [x] 5.1 `docs/architecture.md`: the `crashed` state, the crash flow and restart policy, the stderr ring, the PID file and the sweep, the new ports and files. Verify: the named paths exist (`git grep`).
- [x] 5.2 `docs/known-gaps.md`:
  - F9 fixed;
  - "Obsidian does not await `onunload()`" partly fixed;
  - the stderr row partly fixed (the SDK's own lines stay open);
  - the two new rows of proposal.md.

  Verify: each row named in proposal.md has its new status.
  - 2026-11-30: F9 fixed; "Obsidian does not await `onunload()`" and the stderr row partly fixed; the two new rows (nothing ties the CLI to Obsidian's process; the Windows start time through PowerShell) open.
- [x] 5.3 ADR 0018: the human accepts it (Status Accepted) or asks for changes before archiving. Verify: the status in the file and in `docs/adr/README.md`.
  - Accepted by the human on 2026-11-29, before `runtime-health-checks` was applied.
- [x] 5.4 Group check: `npm test`, `npm run build:release` pass.

## 6. Manual checks

macOS checks run through the Obsidian CLI against the dev vault, as in 4a. Ending the CLI from outside needs no settings change. Record each result here.

- [x] 6.1 Confirm the dev vault.
  - 2026-11-30: `obsidian eval` → `data-engineering-wiki-main`; Ready on `/opt/homebrew/…/copilot-darwin-arm64/copilot`, override off.
- [x] 6.2 **Crash and restart:**
  1. Note the CLI pid (log "Copilot CLI started (pid N").
  2. `kill -9 N`.
  3. Status shows "Stopped unexpectedly … Restarting in 2 s (restart 1 of 3)", then Ready with a new pid.
  4. The log has the error line with code or signal, and "Restarting Copilot CLI in 2 s".
  - 2026-11-30, agent: `kill -9 28102` → `crashed` at once; log: error "Copilot CLI pid 28102 stopped unexpectedly (signal SIGKILL)" (`lastStderr` empty: this CLI printed nothing on stderr), "Restarting Copilot CLI in 2 s (restart 1 of 3)", "PID file: removed pid 28102"; 2.05 s later `crashed → starting`, Ready with pid 29410, "PID file: added pid 29410".
- [x] 6.3 **Restart limit:** kill the CLI four times within 10 minutes, each time after it is Ready again. After the fourth, Status says "… 3 times within 10 minutes. Use Reconnect…" and no new CLI starts. Reconnect starts one, and the count is reset.
  - 2026-11-30, agent, with the settings tab open (`app:open-settings`, `openTabById`) and Status read from the DOM after each `kill -9`: "Restarting in 2 s (restart 1 of 3)", "… 10 s (restart 2 of 3)", "… 30 s (restart 3 of 3)", then "Stopped unexpectedly — The Copilot CLI exited (signal SIGKILL) again after 3 restarts within 10 minutes. Use Reconnect to start it again."; no fifth CLI; Reconnect is `mod-cta`. Reconnect (clicked in the UI) → Ready (pid 37969); the next `kill -9` → "restart 1 of 3", Ready again (pid 38129).
  - Found and fixed here: the limit texts said the CLI "crashed 3 times within 10 minutes", but it is the fourth crash (3 is the number of restarts). Now "exited … again after 3 restarts within 10 minutes" in Status and "stopped unexpectedly again after 3 restarts within 10 minutes; not restarting" in the log (design.md Decisions 2 and 5 to update at verify).
- [x] 6.4 **Reply during a crash:** start a chat reply, then kill the CLI while it streams. The reply ends with "Copilot stopped unexpectedly", keeps its text, and is not sent again.
  - 2026-11-30, agent, through the chat view (`open-copilot-chat`, `handleSendMessage`): a 600-word story streaming (481 characters read), `kill -9 38129` → the reply ended at once, not streaming, with its text (998 characters) and "_Copilot stopped unexpectedly_"; the prompt is in the thread once; log: the crash error, then warn "[chat-session] Reply ended: Copilot stopped unexpectedly". After the restart, a new message got its reply ("ok") on a new session.
- [x] 6.5 **A recorded pid that isn't ours:**
  1. Start `sleep 600` in a terminal.
  2. With Obsidian closed, add an entry `{ pid: <sleep pid>, startedAt: <now − 1 h>, image: "copilot", … }` to the PID file.
  3. Start Obsidian. `sleep` still runs, and the log has "Not ending pid N: …".
  4. End `sleep`.

  The agent may edit the PID file in the OS log folder; it is the plugin's own file, outside the vault.
  - 2026-11-30, agent: `sleep 600` (pid 40241); an entry `{ pid: 40241, startedAt: <now − 1 h>, image: "copilot", … }` added to `data-engineering-wiki-main-bef1e6.cli-pids.json`; a plugin reload instead of closing Obsidian (a reload starts a new launcher, so a new sweep). `sleep` still ran; log: debug "Checking pid 40241: sleep, started … → keep (image sleep ≠ copilot)", warn "Not ending pid 40241: image sleep ≠ copilot"; the entry was removed. `sleep` ended afterwards.
  - The same reload also showed the end path for real: the old instance's CLI (pid 39355) still ran when the new instance swept (Obsidian does not await `onunload()`), matched image and start time, and was ended: "Ended a Copilot CLI left behind by an earlier instance (pid 39355, started 41 s ago)". It took 2 s, because `endTree()` always waited the full grace time; it now checks every 100 ms (`KILL_POLL_MS`) and returns once the process is gone (`tests/process-table.test.cjs`).
- [x] 6.6 **(human, Windows, through a BRAT pre-release) Left behind by a reload:**
  - Runs on the pre-release [1.5.0-dev.7](https://github.com/cstotzer/obsidian-github-copilot-integration/releases/tag/1.5.0-dev.7) (2026-11-30), as do 6.7 and 6.8.
  1. Note the CLI pid.
  2. Reload Obsidian (Ctrl+R).
  3. `Get-Process copilot` shows the old pid until the plugin starts.
  4. Then the log has "Ended a Copilot CLI left behind by an earlier instance (pid N …)", and `Get-Process copilot` shows only the new CLI.
  - 2026-11-30, human, Windows, dev.7: before the reload at 23:38:33 the log has no "Stopping Copilot CLI on unload" (Obsidian did not let the old instance finish), so its CLI (pid 3832) still ran. The new instance's sweep: "PID file: read 1 entries", "Checking pid 3832: copilot.exe, started 2026-11-30T22:37:54.861Z → end", "Ended a Copilot CLI left behind by an earlier instance (pid 3832, started 38 s ago)", entry removed, new CLI started. Again at 23:45:06 with pid 8024. The PowerShell start-time check worked on that company-managed machine (about 1.8 s per process). The human never saw more than one copilot process at a time.
- [x] 6.7 **(human, Windows) Tree kill of a shim:** with 4a's `copilot check (x86)\copilot.cmd` as the override:
  1. Reload Obsidian.
  2. The sweep ends `cmd.exe` and its `copilot.exe` (`Get-Process copilot,cmd` before and after).
  - 2026-11-30, human, Windows, dev.7, override `copilot check (x86)\copilot.cmd`: at the reload, "Checking pid 36312: cmd.exe, … → end", "Ended a Copilot CLI left behind by an earlier instance (pid 36312, started 88 s ago)". `taskkill /T` took the shim's `copilot.exe` too: the human never saw more than one copilot process at a time.
- [x] 6.8 **(human, Windows) Crash on TCP:** `Stop-Process -Id <cli pid> -Force`. Status goes "Stopped unexpectedly", then Ready with a new pid.
  - 2026-11-30, human, Windows, dev.7, with the `.cmd` override: `Stop-Process` on the CLI pid (33700, the shim's `cmd.exe`) → error "Copilot CLI pid 33700 stopped unexpectedly (code 4294967295)" (the -1 of `Stop-Process`), "Restarting Copilot CLI in 2 s (restart 1 of 3)", Ready 3 s later with pid 37748. No `copilot.exe` was left behind by the killed `cmd.exe` (never more than one copilot process).
- [x] 6.9 Checks left for Windows: 6.6, 6.7, 6.8.
  - 2026-11-30: 6.1–6.5 done on macOS by the agent; left for the human on Windows through a BRAT pre-release: 6.6, 6.7, 6.8.

## Workflow follow-up

- Archive `runtime-health-checks` first: this change modifies one requirement in the text that change gives it.
- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human, and with ADR 0018 accepted (done 2026-11-29). Check `docs/known-gaps.md` and the capability table in `docs/product-spec.md` before archiving.
