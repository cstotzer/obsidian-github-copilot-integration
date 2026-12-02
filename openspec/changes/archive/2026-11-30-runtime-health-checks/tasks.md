# Tasks

Start only on a branch with runtime-connection 4a applied (`runtime-manager` and `cli-environment-and-discovery` archived). `runtime-crash-recovery` comes after this change.

## 1. Baseline tests and a measurement

- [x] 1.1 Confirm the baseline tests for the requirements this change touches, against today's code, and list them here:
  - "A missing CLI is reported and nothing starts";
  - "A failed CLI start is reported and the plugin still loads";
  - "The CLI path override replaces discovery";
  - "The plugin finds the Copilot CLI" (Windows known locations);
  - "Reconnect restarts the connection with the current settings";
  - "The CLI is stopped when the plugin unloads";
  - "Chat and actions report a runtime that isn't running".

  Verify: `npm test`.
  - 2026-11-29, green against today's code:
    - missing: `tests/model-catalog.test.cjs` "a missing CLI gives the not-found notice and starts nothing", `tests/runtime-manager.test.cjs` "missing: …", `tests/cli-launch.test.cjs` "not found: …";
    - failed start: `model-catalog` "a failed CLI start shows the error and loads no catalog", `runtime-manager` "failed start keeps no runtime…";
    - override: `cli-discovery` "override: …" (two), `cli-launch` "override: trimmed…", "override at an npm shim…";
    - Windows known locations: `cli-launch` "Windows: WinGet's GitHubCopilotCLI…", "Windows: the npm prefix from .npmrc…", `cli-discovery` "Windows: an npm global CLI…";
    - Reconnect: `cli-discovery` "Reconnect with a new path…", `runtime-manager` "reconnect: …" (two);
    - unload: `model-catalog` "unloading the plugin stops the CLI", "unloading closes chat sessions…";
    - not running: `runtime-manager` "not running: …", `chat-turns` "chat view: after a failed start…", "action: without a CLI…".
- [x] 1.2 Add a baseline test for "The plugin uses the Copilot CLI's own login and configuration": after a start and a chat turn, the saved data has no token and the launch passes no token option. Verify: new test passes against today's code.
  - 2026-11-29: `tests/model-catalog.test.cjs` "the plugin uses the CLI's own login: no token option reaches the SDK, and no token is saved".
- [x] 1.3 **(human) Does a running CLI see a `copilot login` done after it started?** On this Mac:
  1. Run `copilot logout` in a terminal.
  2. Start the CLI from a scratch Node script with the SDK. The script prints `getAuthStatus()`, waits for Enter, then prints it again.
  3. While it waits, run `copilot login` in another terminal, then press Enter.
  - Partly answered by 7.5 (2026-11-30): a running CLI saw a sign-in made after it started, through the GitHub CLI (no restart). Not yet seen for a `copilot login` token.
  - Accepted by the human on 2026-11-30 on the 7.5 evidence: a running CLI sees a later sign-in, so "Check again" usually needs no restart; its one Reconnect stays for the case where it does not.
  4. Record both results here.
  5. Sign in again if needed.

  The design of "Check again" (design.md Decision 7) works either way; the result is recorded for the record.
- [x] 1.4 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.

## 2. Core: versions, auth texts, states, WinGet candidate

- [x] 2.1 `src/core/runtime/versions.ts`: `compareVersions`, `installKind`, `updateHint` (Decisions 5, 6). Verify: `tests/versions.test.cjs`:
  - equal, older and newer versions, `1.0.117` vs `1.0.9` (numeric parts);
  - npm's pre-releases as published: `1.0.117-5` < `1.0.117` < `1.0.118-0`;
  - a pre-release below its release; `1.0.117-1` vs `1.0.117-beta`;
  - unparsable → `null`;
  - install kind and hint for this Mac's npm path, a Homebrew Cellar path, both WinGet layouts, a Windows npm shim, and an unknown path.
- [x] 2.2 `src/core/runtime/auth.ts`: `AuthStatus`, `AuthKind`, `describeAuthKind` (Decision 1). Verify: `tests/auth-status.test.cjs`, a text per kind, including an unknown kind and `null`.
- [x] 2.3 `state.ts`: the `incompatible` and `signed-out` members and the `ready` fields; `describeRuntimeState` texts (Decision 2). Verify: `tests/runtime-state.test.cjs`:
  - each new state's label, detail and "not running" text;
  - both directions of `incompatible`, and an unknown version;
  - `ready` with an environment token, and with `checkError` (split into `versionError` and `authError` after verify, 2026-11-30);
  - the switch stays exhaustive (`npm run typecheck`).
- [x] 2.4 `discovery.ts`: `WINGET_PACKAGE_PREFIX`, `pickWingetPackage`, the candidate after `GitHubCopilotCLI` (Decision 9). Verify: `tests/discovery-candidates.test.cjs`: no folder, one folder, three folders → the newest, non-matching names and files ignored, and the order.
- [x] 2.5 Ports: `CopilotRuntime.getStatus`/`getAuthStatus`, `CliStatus`; `FileProbe.listDir`. Verify: `npm run lint`, `npm run typecheck`.
- [x] 2.6 Group check: `npm test`, `npm run build:release` pass.

## 3. Adapters

- [x] 3.1 SDK adapter: `getStatus`, `getAuthStatus` with the `authType` mapping; `classifyStartError`; `MIN_CLI_VERSION` from the build-time constant (Decisions 1, 4, 5). Verify: `tests/sdk-copilot-runtime.test.cjs` (mapping of every `authType`, both calls only after `start()`), and `tests/sdk-protocol-guard.test.cjs`, which runs the SDK's own `verifyProtocolVersion()` with protocol 3, 99 and none, plus the text check in both SDK builds.
- [x] 3.2 `build.js`: read `COPILOT_CLI_VERSION` from the SDK and `define` it; fail the build when it is not found. Verify: `tests/build-patches.test.cjs` checks that the regex finds `1.0.117` in SDK 2.0.4. `npm run build:release` passes. A deliberately broken regex fails the build (checked once, then reverted).
- [x] 3.3 `src/adapters/node/cli-version.ts`: the `--version` probe, with the `.cmd` path through `cmd.exe` (Decision 5). Verify: `tests/cli-version.test.cjs` with a stubbed `execFile`: the measured output, a timeout, no match, and a `.cmd` path built with `quoteCmdLine`.
- [x] 3.4 `file-probe.ts`: `listDir`. Verify: `tests/file-probe.test.cjs` on a temp folder (names, `mtimeMs`, directories; a missing folder gives an empty list).
- [x] 3.5 Group check: `npm test`, `npm run build:release` pass.

## 4. Manager and launcher

- [x] 4.1 The start step with the version and auth checks (Decision 3, steps 3–5). Verify: `tests/runtime-manager.test.cjs`:
  - protocol mismatch → `incompatible`, with the probed version;
  - version below the minimum → `incompatible`, the CLI stopped;
  - newer version → `ready`;
  - signed out → `signed-out` with the runtime kept;
  - `getStatus` or `getAuthStatus` failing → `ready` with `checkError` (now `versionError` or `authError`) and a warn line.
- [x] 4.2 The 30 s start timeout (Decision 3, step 6). Verify: with fake timers, a held-open start → `forceStop` on that runtime, `failed` with "Copilot did not start within 30 s", the warn line with the pid, a late result ignored, and the queue free for the next start.
- [x] 4.3 "Check again" (`checkSignIn`) and the lost sign-in (Decision 7). Verify:
  - "Check again" signed in → `ready`;
  - still signed out → exactly one Reconnect;
  - a failing `createSession` while `ready` with a signed-out CLI → `signed-out` and `RuntimeNotRunning`;
  - a failing `createSession` with a signed-in CLI → the original error;
  - two concurrent failures → one `getAuthStatus` call.
- [x] 4.4 Launcher: the override check (`missing`, `not-executable`) and the WinGet listing (Decisions 8, 9). Verify: `tests/cli-launch.test.cjs` and `tests/cli-discovery.test.cjs`:
  - an override that doesn't exist → `missing` with the plugin's text, and no "COPILOT_CLI_PATH" anywhere;
  - a WinGet package folder found as a known location;
  - the debug line.
- [x] 4.5 Group check: `npm test`, `npm run build:release` pass.

## 5. UI, notices, catalog

- [x] 5.1 `runtime-section.ts`: Status texts for the new states, "Check again" only in `signed-out` as the call-to-action, with Reconnect in the default style there (Decision 7, ADR 0014). Verify: `tests/settings-tab.test.cjs`, `tests/button-styles.test.cjs`, or the button checks in `settings-tab.test.cjs`.
  - As built: "Check again" is a button on the Status setting (shown only in `signed-out`), so the section's list of settings stays as plugin-settings specifies it; its style and Reconnect's change in place on each state change.
- [x] 5.2 `main.ts`: the notices for `incompatible` and `signed-out`; no catalog load in `signed-out`; the catalog loads after "Check again" reaches `ready`. Verify: `tests/model-catalog.test.cjs`.
- [x] 5.3 Chat and actions in `incompatible` and `signed-out`: no session, the "not running" text. Verify: `tests/chat-turns.test.cjs`.
- [x] 5.4 Log points of design.md Decision 10. Verify: recording-log tests, no error line for `incompatible` or `signed-out`, the login at info, and the CLI's message redacted.
- [x] 5.5 Integration test `tests-integration/runtime-health.test.cjs` (design.md Test plan). Verify: `npm run test:integration` passes on this Mac, or skips with the reason; `npm test` does not run it.
  - 2026-11-30, macOS: pass. CLI 1.0.117, protocol 4, minimum 1.0.117 (read like build.js does); signed in, kind `github-cli`.
- [x] 5.6 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.

## 6. Documentation

- [x] 6.1 `docs/architecture.md`: the states (`incompatible`, `signed-out`, the `ready` fields), the port methods, the start step with its checks and timeout, `versions.ts`, `auth.ts` and `cli-version.ts`. Verify: the named paths exist (`git grep`).
- [x] 6.2 `docs/known-gaps.md`: F7 fixed; F8 partly fixed (chat-session part open); the override-path and WinGet rows fixed; add rows for anything found and left open. Verify: each row named in proposal.md has its new status.
- [x] 6.3 AGENTS.md: the SDK patches pitfall names the `COPILOT_CLI_VERSION` define, which also must be re-checked after an SDK update. Verify: the text matches `build.js`.
- [x] 6.4 Group check: `npm test`, `npm run build:release` pass.

## 7. Manual checks

macOS checks run through the Obsidian CLI against the dev vault, as in 4a: `npm run build` → `obsidian plugin:reload id=copilot-agents` → act → verify with `obsidian dev:errors`, the plugin log and `ps`. Settings change only through the tab's controls; when the agent's permissions block a settings change, the step is handed to the human. Record each result here.

- [x] 7.1 Confirm the dev vault (`obsidian eval code="app.vault.getName()"`).
  - 2026-11-30: `data-engineering-wiki-main`.
- [x] 7.2 **Ready with version and sign-in:** Status reads "Ready — Running … CLI 1.0.117. Signed in as <login> through the GitHub CLI." (this Mac uses `gh`). The log has the version and sign-in lines at info.
  - 2026-11-30: after `plugin:reload`: state `ready`, version `1.0.117`, auth kind `github-cli`. Log at info: "Copilot CLI 1.0.117, protocol 4", "Signed in as <login> through the GitHub CLI", then "starting → ready" (1295 ms). `dev:errors` empty.
- [x] 7.3 **Override path that doesn't exist:** "Use custom CLI path" on, path `/nonexistent/copilot-check`. Status "Not found — The CLI path set in 'Path to Copilot executable' does not exist: /nonexistent/copilot-check." The notice is the same, nothing mentions `COPILOT_CLI_PATH`, and no CLI process runs. Restore.
  - Handed to the human (2026-11-30): it changes "Use custom CLI path" and the path, which the agent's permission classifier blocked in cli-environment-and-discovery. Covered by `tests/cli-launch.test.cjs` and `tests/settings-tab.test.cjs` meanwhile.
  - Confirmed by the human on macOS (2026-11-30, dev build). Log: error "The CLI path set in 'Path to Copilot executable' does not exist: /nonexistent/copilot-check", then `starting → missing` with that reason.
- [x] 7.4 **Start that hangs:** override path to a scratch script `#!/bin/sh` / `sleep 120`. After about 30 s, Status "Failed — Copilot could not be started: Copilot did not start within 30 s." The warn line names the pid, and `pgrep -f sleep\ 120` finds nothing right after. Restore.
  - Handed to the human (2026-11-30), for the same reason. Covered by `tests/runtime-manager.test.cjs` (fake timers) meanwhile.
  - Confirmed by the human on macOS (2026-11-30, dev build, the `exec sleep 120` script). Log: warn "Copilot did not start within 30 s; ended the CLI", then `starting → failed` after 30 007–30 074 ms. The warn line had no pid: the adapter knew the pid only once the SDK's start returned, which a hung start never does.
  - Fixed after verify in `1d8f324`: `processId` reads the SDK's `cliProcess` while `start()` still runs (`src/adapters/sdk/copilot-runtime.ts:151`). Tests: `tests/sdk-copilot-runtime.test.cjs:344` (pid known during the hang) and `:362` (real adapter, fake client: the warn line names the pid, and `forceStop` ends the child).
  - Retested by the human at 22:44 (2026-11-30): 30 s, then `starting → failed` (30 008 ms), and `pgrep -f "sleep 120"` empty. That run still had the 22:18 build in the dev vault, before the fix, so its warn line had no pid. The fixed build was copied and the plugin reloaded at 22:45.
  - Run again by the human at 22:47 (2026-11-30) with the fixed build: the plugin log has warn "Copilot did not start within 30 s; ended the CLI (pid 77980)", then `starting → failed`; no `sleep 120` left. The pid shows only in the plugin log (and the developer console), not in Status.
  - Seen on Windows with dev.6 (2026-11-30), not as a planned check: a start through the `.cmd` override did not finish; after 30 s the log had "Copilot did not start within 30 s; ended the CLI" without a pid (the pid is known only once the SDK's start returns), and the state went to failed. Whether the shim's child `copilot.exe` was left running was not checked.
- [x] 7.5 **(human) Signed-out flow:**
  1. `copilot logout` (and `gh auth logout` if the CLI uses `gh`), then Reconnect: Status "Signed out", the notice says to run `copilot login`, "Check again" is the call-to-action, and no models are loaded.
  2. `copilot login` in a terminal, then "Check again": Status Ready with the login, and the models load.
  3. Record whether "Check again" needed its one Reconnect (log: "still signed out; restarting the CLI once").
  - Confirmed by the human on macOS (2026-11-30, dev build). Log: "Copilot CLI is not signed in Not authenticated", `starting → signed-out`; after signing in, "Check again: signed in as … through the GitHub CLI" and `signed-out → ready` without a restart. The running CLI saw the new sign-in; "Check again" did not need its Reconnect.
- [x] 7.6 **(human) Old CLI:**
  1. `npm install -g --prefix "$TMPDIR/old-copilot" @github/copilot@1.0.100`, then run its `bin/copilot --no-auto-update --version` and check that it reports `1.0.100`. Without `--no-auto-update` it reports the newest version in `~/.copilot/pkg` (1.0.117 on this Mac, 2026-11-30), not its own; the plugin starts the CLI with the flag. Then set the override to that `bin/copilot`.
   - 2026-11-30: installed into the session scratchpad (`…/scratchpad/old-copilot`); `--no-auto-update --version` reports 1.0.100. This found that the plugin's `--version` probe lacked `--no-auto-update`; fixed in `src/adapters/node/cli-version.ts` (`VERSION_PROBE_ARGS`).
  2. Status "Update needed" names the version, `1.0.117` and the npm command, and the CLI process is gone. Chat says the same.
   - First run (2026-11-30, 22:19): 1.0.100 speaks protocol 3, so the start failed the SDK's protocol check and the state became `incompatible` ("Update needed"). But the log shows "Copilot CLI --version: GitHub Copilot CLI 1.0.117.": the plugin had not been reloaded after the `--no-auto-update` fix was built (22:18), so the old probe ran. To repeat after a reload.
   - Repeated after the reload (2026-11-30, 22:29 and 22:30), confirmed by the human: log "Copilot CLI --version: GitHub Copilot CLI 1.0.100.", then `starting → incompatible` with `version` 1.0.100 and `required` 1.0.117; Status "Update needed" names 1.0.100. No plugin-started 1.0.100 process was left (`pgrep -fl old-copilot` found only one started from a terminal, without `--headless`). The minimum-version path (protocol 4, version below 1.0.117) has no CLI to run it on; it is covered by `tests/runtime-manager.test.cjs`.
  3. Restore, and remove the temp prefix.
- [x] 7.7 **(human, Windows, through a BRAT pre-release)** WinGet package folder: with the CLI's folder taken off the user `Path` (or on a machine where it is not on `Path`), the log has "WinGet package folders: … (chosen)" and "Found Copilot CLI at: …\WinGet\Packages\GitHub.Copilot_…\copilot.exe (known location)". Restore `Path`.
  - Runs on the pre-release [1.5.0-dev.6](https://github.com/cstotzer/obsidian-github-copilot-integration/releases/tag/1.5.0-dev.6) (2026-11-30).
  - First run on dev.6 (2026-11-30, Windows): each start logs "WinGet package folders: GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe (chosen)". The package folder was still on the registry `Path`, so the CLI was found by PATH and the known-location candidate was not reached. To repeat with the folder taken off the user `Path`.
  - Same run: Status "Ready — Running <WinGet path>\copilot.exe (PATH), CLI 1.0.117. Signed in as <login> through copilot login. Environment: …"; log "Copilot CLI 1.0.117, protocol 4" and "Signed in as … through copilot login" at info. Starts took 12–16 s on that machine (2 s on 2026-11-29).
  - Accepted by the human as not verified end to end (2026-11-30): WinGet puts its package folder back on the user `Path`, so on that machine discovery always finds the CLI through `Path` and never reaches the known-location candidate. Seen on Windows: the package-folder listing ("… (chosen)"). The candidate after `Path` is covered by `tests/discovery-candidates.test.cjs` and `tests/cli-launch.test.cjs`.
- [x] 7.8 Checks left for Windows: 7.7. For a human on macOS: 7.5, 7.6 (and 7.3, 7.4 if the agent can't change the setting).
  - 2026-11-30: left for the human: 1.3, 7.3, 7.4, 7.5, 7.6 (macOS) and 7.7 (Windows, BRAT).

## Workflow follow-up

- Apply `runtime-crash-recovery` after this change; it depends on it.
- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human. Check `docs/known-gaps.md` and the capability table in `docs/product-spec.md` before archiving.
