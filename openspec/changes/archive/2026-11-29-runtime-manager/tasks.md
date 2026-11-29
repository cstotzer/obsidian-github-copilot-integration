# Tasks

## 1. Baseline tests against the current code

Before any code moves. These tests load today's `src/main.ts` and run green against it.

- [x] 1.1 Keep green and list here the existing tests that cover the baseline requirements this change touches: `tests/cli-discovery.test.cjs` (Homebrew on macOS, `which copilot` on macOS, none on Linux, log lines), `tests/model-catalog.test.cjs` ("a failed CLI start shows the error and loads no catalog", "unloading the plugin stops the CLI", "reconnecting closes chat sessions before stopping the old client", working directory). Verify: `npm test`.
  - Kept green: `tests/cli-discovery.test.cjs`, 6 tests (Homebrew, `which` on macOS, none on Linux, three log tests); `tests/model-catalog.test.cjs`, 19 tests, including failed start, unload, sessions closed before stop, working directory and log level.
- [x] 1.2 Add "The CLI path override replaces discovery" tests: an override path with spaces around it is started trimmed and nothing is searched; override on with an empty path searches. Verify: new tests in `tests/cli-discovery.test.cjs` pass against today's code.
- [x] 1.3 Add a "The plugin finds the Copilot CLI" test for Windows: `%APPDATA%\npm\copilot.cmd` exists → used (platform and env stubbed). Add one for Linux: no known location, `which` returns a path → used. Verify: `npm test`.
- [x] 1.4 Add a "Reconnect restarts the connection with the current settings" test: change `cliPath`, call `context.reconnect()`, expect the old client stopped and a client created with the new path. Verify: `npm test`.
- [x] 1.5 Add a "Windows command shims can be used as the CLI" test for the `build.js` patch: extract `SOURCE_PATCHES` (export it from `build.js` behind `require.main === module`), apply the shim patch to the SDK 2.0.4 `dist/client.js` text, and check that it matches once and that the result contains the `cmd.exe /c` branch. Verify: `npm test`; `npm run build:release` still passes.
  - Done in `tests/build-patches.test.cjs`. `build.js` runs `build()` only as a script and exports `SOURCE_PATCHES`; the patches are unchanged.
- [x] 1.6 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.
  - 2026-11-29: 287 tests pass (280 before, plus 5 in `cli-discovery.test.cjs` and 2 in `build-patches.test.cjs`); lint, typecheck and build pass.

## 2. Core: state, queue, port

- [x] 2.1 `src/core/runtime/state.ts`: `RuntimeState`, `PendingRestart`, `RuntimeStateChanged`, `isReady()`, `describeRuntimeState()` with an exhaustive switch (design.md Decision 3). Verify: `tests/runtime-state.test.cjs` covers each state's label, reason and "not running" text.
- [x] 2.2 `src/core/runtime/serial-queue.ts` (Decision 4). Verify: `tests/serial-queue.test.cjs`: order kept, a failing task does not block the next, `busy`, and the debug wait lines (recording log).
- [x] 2.3 `src/core/ports/copilot-runtime.ts` (Decision 2). Verify: `npm run lint` (no outside imports) and `npm run typecheck`.
- [x] 2.4 Group check: `npm test`, `npm run build:release` pass.

## 3. Core: manager and restart policy

- [x] 3.1 `tests/helpers/fake-runtime.cjs`: fake factory, runtime and launcher with deferred start and stop. Verify: used by 3.2–3.6.
- [x] 3.2 `RuntimeManager` start and stop: states, a failed start drops the runtime after `forceStop`, `missing`, `unusable` → `failed`, and the info and error log points. Verify: `tests/runtime-manager.test.cjs` "start → ready", "missing", "failed start keeps no runtime", "working directory failure", and log assertions with redaction of a token in the error.
- [x] 3.3 Reconnect and join (Decision 5). Verify: tests "double reconnect: one stop, one start", "reconnect during startup: at most one runtime alive at any time" (the fake counts live runtimes), "reconnect after settings read queues one more", and the debug "joined" line.
- [x] 3.4 `whenSettled`, `createSession`, `RuntimeNotRunning`, `listModels` with the policy filter and the stale-runtime check. Verify: tests "createSession waits for starting", "abort cancels the wait", "not running throws with state", "late model list from a replaced runtime is discarded".
- [x] 3.5 `src/core/runtime/restart-policy.ts` and the deferred restart (Decision 6): `RESTART_FIELDS`, `launchKey`, 1 s debounce, activity count, `pendingRestart`, and a user Reconnect replacing it. Verify: tests "debounced restart once after typing", "same launch key: no restart", "fix a wrong path restarts from failed", "deferred until activity ends", "Reconnect replaces pending", and the info lines with their wait time.
- [x] 3.6 `shutdown()` (Decision 8). Verify: tests "beforeStop runs before stop", "timeout → forceStop + warn", "debug lines with duration".
- [x] 3.7 Group check: `npm test`, `npm run build:release` pass.

## 4. Adapters

- [x] 4.1 `src/adapters/node/cli-launch.ts`: `NodeCliLauncher.prepare()` with `getCopilotCliPath()`, `getCopilotCliEnvironment()` and the working-directory creation moved from `main.ts` unchanged, with their log lines. Verify: the group 1 discovery tests pass, retargeted at the launcher, with the same assertions.
- [x] 4.2 `src/adapters/sdk/copilot-runtime.ts`: `SdkCopilotRuntime` (transport per OS, ADR 0009 session options, model mapping, `onExit`). Verify: `tests/sdk-copilot-runtime.test.cjs` with a stubbed SDK checks TCP on win32, stdio elsewhere, `mode: 'coding-agent'`, an explicit `path` and `env`, `denyAllTools` and the working directory on `createSession` and `resumeSession`.
- [x] 4.3 Add architecture lint cases for `src/adapters/sdk/` (SDK allowed; `ui/` and other adapters forbidden) to `tests/architecture-rules.test.cjs` and its fixtures. Verify: `npm test`, `npm run lint`.
- [x] 4.4 Group check: `npm test`, `npm run build:release` pass.

## 5. Wiring, chat, actions, settings tab

- [x] 5.1 `main.ts`: create the manager; register the settings tab, view, ribbon icon, commands and action commands before `void runtime.start()`; move the notices and the catalog load to the state listener; remove `copilotClient`, `workspaceDirectory`, `initializeCopilotClient`. Verify: `tests/plugin-load.test.cjs` "commands exist while start is pending" (start deferred in the fake); the group 1 tests pass, retargeted.
- [x] 5.2 `chatSession.ts` and `chatView.ts`: `createSession` through the manager, `beginActivity` around each turn, the "Copilot is starting…" placeholder, and the not-running message with its notice. Verify: `tests/chat-turns.test.cjs` "message during startup", "Stop while waiting", "chat after a failed start: no session, reason and Reconnect hint".
- [x] 5.3 `executeAction`: the same for actions and inline edit. Verify: `tests/model-catalog.test.cjs` "action without a CLI: notice, note unchanged" and "action during startup waits".
- [x] 5.4 `onunload` → `shutdown()`, then close diagnostics. Verify: the baseline unload test, and "chat sessions close before stop on unload".
- [x] 5.5 Settings tab: context changes, Status setting, Reconnect always shown and directly under Status, "Reconnecting…", pending-restart text, in-place update and unsubscribe on hide (design.md Decision 9). Verify: `tests/settings-tab.test.cjs` "status updates in place", "Reconnect without override", "pending text"; `tests/settings-tab-baseline.test.cjs` retargeted from `hasConnection`; `tests/button-styles.test.cjs` override-off case.
  - As built: the override-off case is in `tests/settings-tab.test.cjs` ("Reconnect is shown with "Use custom CLI path" off…"), because `button-styles.test.cjs` tests only the style helper. All other tests that read `copilotClient` or `hasConnection` were retargeted: `model-catalog`, `chat-turns`, `settings-tab`, `settings-tab-baseline`, `settings-baseline`, `settings-plugin` and `cli-discovery` (shared helper `tests/helpers/plugin-runtime.cjs`).
- [x] 5.6 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.
  - 2026-11-29: 363 tests pass; lint, typecheck and build pass.

## 6. Documentation

- [x] 6.1 `docs/architecture.md`: runtime model (manager, background start, states); Source files (`main.ts` slimmer; new core, adapter and port files); Ports table (`CopilotRuntime` built, with the 4a states and the type parameter); the `runtime-connection` module row; Events (`RuntimeStateChanged` built); Migration (lifecycle moved; the SDK session type stays until chat-session). Verify: the file names match the code (`git grep` for each path).
- [x] 6.2 `docs/known-gaps.md`: set the rows from proposal.md to their final status and add the "Obsidian does not await onunload" row. Verify: each row named in proposal.md has the new status.
- [x] 6.3 AGENTS.md: no change expected (no new commands or pitfalls). Confirm, or add a pitfall if the move found one. Verify: noted here.
  - Added the pitfall "Copilot runtime": only the SDK adapter constructs `CopilotClient`, use `plugin.runtime`, `beginActivity()`, and `isRuntimeNotRunning()` in tests.
- [x] 6.4 Group check: `npm test`, `npm run build:release` pass.

## 7. Manual checks in the dev vault (Obsidian CLI)

Each check: `npm run build` → `obsidian plugin:reload id=copilot-agents` → act → verify with `obsidian dev:errors`, `obsidian dev:console level=error`, `ps`/`pgrep` and the plugin log file. Settings change only through the settings tab's controls (DOM events through `eval`), and each check restores the value it changed. Record each result here.

- [x] 7.1 Confirm the dev vault: `obsidian eval code="app.vault.getName()"` returns the dev vault's name. Otherwise stop and ask.
  - 2026-11-29: `data-engineering-wiki-main`, the vault `copy-to-obsidian.sh` copies into.
- [x] 7.2 **Load does not wait:** right after `plugin:reload`, `obsidian eval code="JSON.stringify({cmd: !!app.commands.commands['copilot-agents:open-copilot-chat'], state: app.plugins.plugins['copilot-agents'].runtime.state.status})"` shows `cmd: true` and `state` `starting` or `ready`. The log shows the command registration before "Copilot runtime: starting → ready".
  - 2026-11-29: right after `plugin:reload`: `{"cmd":true,"state":"starting"}`; 4 s later `ready` (`/opt/homebrew/bin/copilot`, known location). Log: `stopped → starting`, then `starting → ready` with `durationMs: 1752`. `dev:errors` empty. Fixed on the way: a state change without details logged a trailing `{}`.
- [x] 7.3 **Status and Reconnect always visible:** with "Use custom CLI path" off, `obsidian dev:screenshot` of the settings tab shows Status "Ready" with the CLI path, and Reconnect in the call-to-action style.
  - 2026-11-29, checked through a DOM query of the open tab (the settings tab opens in its own window here, so `dev:screenshot` shows only the main window). With the override off: Status "Ready — Running /opt/homebrew/bin/copilot (known location).", Reconnect visible directly below it and the only `mod-cta` button, path field hidden.
- [x] 7.4 **Double Reconnect:** count CLI processes (`pgrep -f 'copilot.*--headless' | wc -l`) = 1. Click Reconnect twice through `eval` without awaiting. Afterwards the count is still 1, and the log has one stop, one start and "Reconnect joined the one already waiting".
  - 2026-11-29: two `click()`s on Reconnect in one `eval`. The log has one `ready → stopped`, one `stopped → starting`, one `Reconnect (Reconnect) took 1674 ms`. The plugin's CLI (the npm loader `node …/bin/copilot` and its native child) runs once, with new PIDs (26929/26930). The second click stops at the button's guard ("Reconnecting…"); the manager-level join is covered by `tests/runtime-manager.test.cjs`, and its debug line shows only at level debug. Seen: the catalog loads twice after Reconnect (the state listener and the tab's redraw); recorded in known-gaps.
- [x] 7.5 **Deferred restart:** start a chat reply through the chat view's DOM, and while it streams change the path field (override on, pointing at the same CLI through a different path, e.g. the symlink and its target). The section shows the pending text and the reply finishes. Then the log has "Restart deferred…" and "Deferred restart runs now…", and the CLI process id changed. Restore the setting; the restart after the restore is expected.
  - 2026-11-29: a running activity held open with `runtime.beginActivity()` through `eval`, instead of a real chat reply (that would use a premium request and wait about 64 s for MCP startup). Override turned on and the path set to the native binary through the tab's controls. After 2.5 s Status showed the pending text and the CLI PIDs were unchanged. After the activity ended: "Deferred restart runs now (waited 8.3 s)", one restart, "Reconnect (settings changed) took 428 ms", CLI now `copilot-darwin-arm64/copilot` (override). Not `npm-loader.js`: the SDK would start a `.js` path with Obsidian's own binary (cli-environment-and-discovery).
- [x] 7.6 **Unload:** `obsidian plugin:disable id=copilot-agents`. Within 5 s `pgrep` finds no CLI, and the log ends with "Copilot CLI stopped on unload in X ms". Record X for design.md's open question. `obsidian plugin:enable id=copilot-agents` afterwards.
  - 2026-11-29: `plugin:disable`: plugin CLI processes 2 at t+1 s, 0 at t+2 s; log `ready → stopped {"durationMs":921}`. X = 921 ms (includes closing the chat sessions). `plugin:enable` afterwards.
- [x] 7.7 **Failed start and fix:** set the override path to a non-existent file in the field. Status shows "Failed" with the error. A chat message reports that Copilot isn't running, with a Reconnect hint, and creates no session. Correct the path: Status returns to "Ready" without Reconnect. Restore.
  - 2026-11-29: path set to `/nonexistent/copilot-check` through the field. Status "Failed — Copilot could not be started: Copilot CLI not found at /nonexistent/copilot-check. …", no plugin CLI running. A chat message sent through the chat view's DOM got "_Error: Copilot isn't running: … Use Reconnect in Settings → Copilot Agents → Copilot CLI to try again._" and created no session. Path corrected to `/opt/homebrew/bin/copilot`: Status "Ready — Running /opt/homebrew/bin/copilot (override)." without Reconnect. Restored through the controls to override off and an empty path: Status "Ready … (known location)", `dev:errors` empty. The SDK's "Set COPILOT_CLI_PATH…" text is misleading here (known-gaps row). The test message "check: runtime not running" and its error reply stay in the dev vault's current conversation.
- [x] 7.8 **Windows (human, Windows, through BRAT):** Reconnect twice on Windows (TCP) leaves one `copilot` process; disabling the plugin ends it. Not verifiable on macOS. Proven by the log lines of task 8.4 and `Get-Process`.
  - Build: `1.5.0-dev.3` pre-release (https://github.com/cstotzer/obsidian-github-copilot-integration/releases/tag/1.5.0-dev.3, from run https://github.com/cstotzer/obsidian-github-copilot-integration/actions/runs/46282752543).
  - Steps:
    1. Install `1.5.0-dev.3` through BRAT, set "Log level" to debug, and reload Obsidian.
    2. In PowerShell, run `Get-Process copilot,cmd -ErrorAction SilentlyContinue | Select-Object Id,ProcessName,StartTime`.
    3. In the settings tab, click Reconnect twice quickly, then run the same command again.
    4. Disable the plugin, wait 5 s, then run it a third time.
    5. Send the three outputs and the log file ("Open log folder") for review.
  - Pass: the log shows exactly one live process after the double Reconnect (`Live Copilot CLI processes: 1 (pids N)`), with the old pid's `Copilot CLI pid M exited …` line; the unload's last adapter lines are `Copilot CLI pid N exited …` and `Live Copilot CLI processes: 0` (only the manager's "Copilot CLI stopped on unload in X ms" and "Copilot runtime: ready → stopped" follow); and `Get-Process` agrees with the log at each step, with no leftover `copilot` after the disable.
  - If the "started" line says "via cmd.exe", the logged pid is the `cmd.exe` shim and the real `copilot.exe` is its child: only `Get-Process` proves that one ended.
  - Before the human run, the same check runs on any OS as `tests-integration/runtime-lifecycle.test.cjs` (task 8.5); on Windows it uses TCP and `tasklist`.
  - Open: ticked by the human after the review of the Windows log.
  - 2026-11-29, Windows run (`1.5.0-dev.3`, log level debug), reviewed:
    - CLI: native WinGet `copilot.exe` (`…\WinGet\Packages\GitHub.Copilot_…\copilot.exe`), found by `where` after the PowerShell lookup failed (known gap, fixed by cli-environment-and-discovery). Transport tcp, no `cmd.exe` shim, so the logged pid is `copilot.exe` itself.
    - Reconnect: pid 24692 → 3436 → 4064. Each Reconnect logs the old pid's `exited (code null, signal SIGTERM)` and `Live Copilot CLI processes: 0` before the new `started` and `Live … 1 (pids …)`. The log never shows two live processes. The two Reconnects were about 10 s apart (each logs its own "Reconnect (Reconnect) took …", and there is no "joined" line), so they ran one after the other; the join was not exercised on Windows.
    - Unload: `Stopping Copilot CLI on unload`, `pid 4064 exited … after 19.8 s`, `Live Copilot CLI processes: 0`, `stopped on unload in 631 ms`, `ready → stopped`. This matches the pass rule.
    - `Get-Process`: output 2 shows only `copilot` 4064, which matches the log. Output 3 was taken after a re-enable and another Reconnect (pids 9080 → 1032) and shows only `copilot` 1032, so 4064 and 9080 had ended; it is not the check 5 s after the disable. Output 1 shows no `copilot`, although the log has pid 24692 live from 20:08:46; it was probably taken before the start. The `StartTime` column is empty because the command had `StartTime.` (with a dot), so the times can't confirm this.
    - No new known gap.
  - Accepted by the human on 2026-11-29 as is. The join of a quick double Reconnect and the `Get-Process` check 5 s after the disable were not shown on Windows. The join is covered by `tests/runtime-manager.test.cjs` and by `tests-integration/runtime-lifecycle.test.cjs` on macOS. The log proves the unload ends the CLI, and the later `Get-Process` output shows that pid 4064 had ended.

## 8. Fixes from the verify report (2026-11-29)

Tests first for each fix; each fix's test failed before its code change.

- [x] 8.1 **A shutdown ends every wait** (verify suggestion 1, design.md Decision 5). `isSettled()` checks `shutDown` before `starting`; `createSession` rejects with `RuntimeNotRunning` once the shutdown has begun, before and after its wait, so no session is created on the CLI being stopped, even when a start finishes in the same turn. Debug line "Session request rejected: the plugin is unloading (state …)". Verify: `tests/runtime-manager.test.cjs` "shutdown while starting: a waiting createSession rejects…", "createSession after shutdown began rejects…", "a session request that settles in the same turn as a shutdown is rejected".
- [x] 8.2 **No leaked activity** (verify suggestion 2). In `executeAction` the diff review and the insert run in their own `try { … } finally { releaseTracker(); endActivity(); }` (which also clears `pendingDiffReview`), so a throw in `showInlineDiff` or `editor.replaceRange` still ends the activity. Verify: `tests/chat-turns.test.cjs` "action: an insert that throws still ends the activity; a later settings change restarts instead of staying pending".
- [x] 8.3 **"Copilot is starting" whenever a request waits** (verify suggestion 3, spec "Chat and actions wait while Copilot is starting"). The manager exposes `waiting` (`!isSettled()`, core); the chat placeholder and the action notice read it instead of `state.status === 'starting'`, which covers stopped with a start queued and a Reconnect that has not stopped the old CLI. Verify: `tests/runtime-manager.test.cjs` "waiting: true while starting, …"; `tests/chat-turns.test.cjs` "action: sent during a queued Reconnect…", "chat view: a message sent while stopped with a start queued…".
- [x] 8.4 **Log lines that prove the CLI process lifecycle** (for 7.8), source `runtime-connection`, in the SDK adapter: info "Copilot CLI started (pid N, transport tcp|stdio, path …)" (with the `cmd.exe` shim note on Windows), info "Copilot CLI pid N exited (code C, signal S) after X s", info "Live Copilot CLI processes: n (pids …)" with each start and exit (one tracker per factory). The pid comes from the SDK's private `CopilotClient.cliProcess` (no build patch: reading the field needs no change to the SDK; a guard test fails when an SDK update drops it). `stop()` waits for the child's exit event (at most 5 s, then rejects naming the pid), so the unload logs the exit before the log file closes; the manager's shutdown timeout warning names the pid. Verify: `tests/sdk-copilot-runtime.test.cjs` (8 new tests), `tests/build-patches.test.cjs` "the SDK keeps the spawned CLI child in CopilotClient.cliProcess", `tests/runtime-manager.test.cjs` "shutdown timeout: the warning names the pid…".
- [x] 8.5 **Opt-in integration test for 7.8**: `tests-integration/runtime-lifecycle.test.cjs` runs the real manager, launcher and SDK adapter (per-OS transport) against the installed CLI, without sign-in and without a model catalog; skips when the CLI is missing. Checks: two `reconnect()` calls without awaiting leave exactly one CLI process (Unix: children of the test process and their descendants; Windows: `tasklist`), and `shutdown()` ends it within 5 s. Verify: `node --test tests-integration/runtime-lifecycle.test.cjs`.
  - 2026-11-29, macOS (stdio, `/opt/homebrew/bin/copilot`): pass. 1 CLI after start (pid 89755 and its native child 89756); after two Reconnects 1 CLI (pid 89838 and child 89839), old pid exited, one "Reconnect joined" line; `shutdown()` resolved after 845 ms, all processes gone 879 ms after the call.
- [x] 8.6 **Dev vault check of the new lines** (Obsidian CLI, as in 7.4 and 7.6): `npm run build`, `plugin:reload`, two `runtime.reconnect()` calls in one `eval`, then `plugin:disable`, `pgrep -fl copilot` before and after each step.
  - 2026-11-29, level info: plugin CLI 90390/90391 → after the double Reconnect 90893/90894 (one CLI), log "Copilot CLI pid 90390 exited (code 0, signal null) after 17.4 s", "Live Copilot CLI processes: 0", then "started (pid 90893, transport stdio, …)", "Live … 1 (pids 90893)". After `plugin:disable`: no plugin CLI; log "Copilot CLI pid 90893 exited (code 0, signal null) after 5.5 s", "Live Copilot CLI processes: 0", "ready → stopped {"durationMs":806}". `dev:errors` empty; `plugin:enable` afterwards.
- [x] 8.7 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.
  - 2026-11-29: 381 tests pass; lint, typecheck and build pass.

## Workflow follow-up

- Apply `cli-environment-and-discovery` after this change; it depends on it.
- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human. Archive before `cli-environment-and-discovery`, because both modify the same plugin-settings requirement.
