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
- [ ] 7.8 **Windows (human, Windows)** or a later run of the probe workflow: Reconnect twice on Windows (TCP) leaves one `copilot` process; disabling the plugin ends it. Not verifiable on macOS.
  - Open: no Windows machine on 2026-11-29. Left for a human on Windows or a later probe run.

## Workflow follow-up

- Apply `cli-environment-and-discovery` after this change; it depends on it.
- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human. Archive before `cli-environment-and-discovery`, because both modify the same plugin-settings requirement.
