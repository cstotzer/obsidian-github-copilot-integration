# Tasks

Start only after `runtime-manager` is applied (its `NodeCliLauncher`, `RuntimeManager` and Status setting exist).

## 1. Baseline tests against the current code

- [x] 1.1 Confirm that runtime-manager's baseline tests are green against `src/adapters/node/cli-launch.ts`: override trimmed, override empty, Windows `%APPDATA%\npm\copilot.cmd`, Linux `which`, Reconnect with a new path, shim patch. Add a Windows test for today's `where copilot` fallback (PowerShell stubbed to fail). Verify: `npm test`.
  - 2026-11-29: green in `tests/cli-discovery.test.cjs` (override trimmed and empty, Windows `%APPDATA%\npm\copilot.cmd`, Linux `which`, Reconnect with a new path) and `tests/build-patches.test.cjs` (shim patch). Added "Windows: without a known location, PowerShell failing, the CLI from `where copilot` is used". 382 tests pass.
- [x] 1.2 Record here the baseline expectations that change on purpose, and update those tests in the group that changes the behaviour:
  - "macOS: a CLI in /opt/homebrew/bin is used without asking the PATH" → `PATH` first (group 4);
  - "log: a missing CLI is logged at error" stays;
  - the PowerShell and `which` error lines go (group 4).

  Verify: list written here, `npm test` green.
  - Changing on purpose, all in `tests/cli-discovery.test.cjs`, updated in group 4:
    - "macOS: a CLI in /opt/homebrew/bin is used without asking the PATH": becomes "used when it is first on the resolved `PATH`, or `PATH` has none" (`PATH` comes before the known folders).
    - "macOS: without a well-known CLI, the one from `which copilot` is used", "Linux: … `which copilot`", "Windows: … `where copilot`": no `which`/`where` runs any more; the CLI is found on the resolved `PATH` (`foundBy` stays `PATH`).
    - "log: the PATH fallback logs its result at info": the text "Found Copilot CLI via PATH: <path>" becomes "Found Copilot CLI at: <path> (PATH)".
    - "log: startup on macOS logs the located path…": "Found Copilot CLI at: <path>" gains " (<foundBy>)".
    - "log: a missing CLI is logged at error…": the not-found error stays; the "Copilot CLI not found in PATH" error goes.
    - "the launch carries the CLI environment…": the fixed `PATH`-only environment becomes the resolved one.
    - Windows `%APPDATA%\npm\copilot.cmd`: the shim stays found; with a native binary beside it, that binary is started (group 4).
- [x] 1.3 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.

## 2. Core: environment, shell parsing, discovery

- [x] 2.1 `src/core/runtime/environment.ts`: `DENYLIST`, `applyDenylist`, `stripGuards`, `mergeEnvironment`, `parseEnvironmentLines`, `parsePathEntries`, `logNames`, `envGet` (design.md Decision 2, Decision 6). Verify: `tests/cli-environment.test.cjs`:
  - each denylist rule, case-insensitive on win32;
  - `GH_TOKEN` passes;
  - guards stripped unless already in `process.env`;
  - extra `PATH` first and deduplicated;
  - user variables last, including a user `PATH`;
  - parse errors by line number;
  - the win32 name characters.
- [x] 2.2 `src/core/runtime/shell-env.ts` (Decision 3). Verify: `tests/shell-env.test.cjs`:
  - flags for zsh, bash, fish, tcsh, csh, pwsh (unsupported);
  - the command text;
  - NUL parse with a multi-line value;
  - newline parse with continuation;
  - no markers → error;
  - noise before and after the markers ignored.
- [x] 2.3 `src/core/runtime/discovery.ts` (Decisions 5, 7, 8, 10). Verify: `tests/discovery-candidates.test.cjs`:
  - order per OS;
  - `PATHEXT` order per directory;
  - no `.ps1` and no extensionless candidate on win32;
  - the npm prefix from env, `.npmrc` and default;
  - WinGet `GitHubCopilotCLI`;
  - Linuxbrew and `~/.local/bin`;
  - sandbox detection.

  `tests/native-binary.test.cjs`:
  - `classifyHit` for a loader, a `.cmd`, a `.ps1` and a native binary;
  - nested before hoisted;
  - `linuxmusl` before `linux`;
  - the macOS layout measured in design.md Context;
  - the probe's Windows layout.
- [x] 2.4 `src/core/ports/environment.ts` (`EnvironmentSource`, `FileProbe`, `SecretStore`). Verify: `npm run lint`, `npm run typecheck`.
- [x] 2.5 Group check: `npm test`, `npm run build:release` pass.

## 3. Adapters: environment sources, files, secrets

- [x] 3.1 `src/adapters/node/login-shell-env.ts` (Decision 3). Verify: `tests/login-shell-env.test.cjs` with a stubbed `spawn` and fake timers:
  - `$SHELL` and its fallbacks;
  - `detached`, `cwd: home`, stdin ignored;
  - the guard variables in the child's env;
  - the 4 MB cap;
  - a 10 s timeout → `process.kill(-pid, 'SIGKILL')` → fallback reason;
  - spawn error → fallback;
  - the warn and debug log points.
- [x] 3.2 `src/adapters/node/windows-registry-path.ts` (Decision 4). Verify: `tests/windows-registry-path.test.cjs` with a stubbed `execFile` and the probe's `reg query` output shape:
  - `REG_EXPAND_SZ` expanded;
  - machine before user, then process-only entries;
  - a missing user value;
  - one hive failing → warn;
  - both failing → fallback;
  - U+FFFD handling.
- [x] 3.3 `src/adapters/node/file-probe.ts` (`checkExecutable`, `realpath`, `readText`, `exists`, `isMusl`). Verify: `tests/file-probe.test.cjs` on temp files, with the execute bit on POSIX.
- [x] 3.4 `src/adapters/obsidian/secret-store.ts` on `app.secretStorage`, with `available` false when it's missing. Verify: `tests/obsidian-secret-store.test.cjs` with a stubbed `App`.
- [x] 3.5 Group check: `npm test`, `npm run build:release` pass.

## 4. Launcher: discovery, native binary, fallback

- [x] 4.1 Rewrite `NodeCliLauncher.prepare()`:
  - the environment source by OS and setting;
  - the merge;
  - the override or the candidates;
  - the native lookup;
  - `unusable` for a `.js` path and a `.ps1`;
  - the sandbox reason;
  - `LaunchPlan.environment`.

  Delete the PowerShell and `where`/`which` code. Verify: `tests/cli-launch.test.cjs`, `tests/cli-discovery.test.cjs` (retargeted per 1.2).
- [x] 4.2 Log points of design.md Decision 11. Verify: recording-log tests:
  - no error line when the CLI is found after a fallback;
  - the info line with `foundBy`;
  - the debug candidates, variable names and `PATH` entries;
  - a variable's value is absent at debug;
  - warn for a shim without a native binary, a failed shell and a sandbox.
- [x] 4.3 Integration test `tests-integration/cli-environment.test.cjs` (design.md Test plan). Verify: `npm run test:integration` passes on this Mac (or skips with the reason when signed out), and `npm test` does not run it.
- [x] 4.4 Group check: `npm test`, `npm run build:release` pass.
- [x] 4.5 Windows `PATH` candidates use only the `PATHEXT` extensions the plugin can start (`.com`, `.exe`, `.bat`, `.cmd`), in `PATHEXT`'s order (design.md Decision 7, revised after the Windows run of 8.3). Verify: `tests/discovery-candidates.test.cjs` with the run's `PATHEXT` (`.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC`) gives 4 candidates per directory; `npm test`, `npm run build:release` pass.
  - 2026-11-29: `STARTABLE_EXTENSIONS` in `src/core/runtime/discovery.ts`; test "Windows: only the PATHEXT extensions the plugin can start, in PATHEXT order" failed before the filter and passes after. 484 tests pass; build passes.

## 5. Spawning `.cmd` shims (F12)

- [x] 5.1 `build-patches/windows-cmd-line.cjs` (Decision 9, ported from cross-spawn 7.1.1's batch-file escaping) with the MIT credit. Verify: `tests/windows-cmd-line.test.cjs`, covering a spaced path, `(x86)`, spaced arguments, `&`, `%`, `^`, `"`, a trailing `\`, backslashes before a quote, a line break (throws), and the same output as cross-spawn's `batchCommand`/`batchArgument` when that package is installed.
- [x] 5.2 Rewrite the `build.js` shim patch (`/d /e:on /v:off /s /c`, `windowsVerbatimArguments`, injected function) and add the banner line; export `SOURCE_PATCHES` for tests. Verify: `tests/build-patches.test.cjs` checks one match per patch against SDK 2.0.4 and that the injected function behaves like the module. `npm run build:release` passes. A deliberately broken `find` fails the build (checked once, then reverted).
- [x] 5.3 AGENTS.md "SDK patches" pitfall: name `/d /e:on /v:off /s /c` with verbatim arguments and `build-patches/`. Verify: the text matches `build.js`.
- [x] 5.4 Group check: `npm test`, `npm run build:release` pass.

## 6. Settings and the "Copilot CLI" section

- [x] 6.1 `src/core/runtime/settings.ts`: `useLoginShellEnvironment` (default `true`) and `extraPathEntries` (default `''`); no migration, `SETTINGS_VERSION` stays 2. Verify: `tests/settings-sections.test.cjs` (defaults; invalid values fall back) and `tests/settings-migrations.test.cjs` (v2 data without the keys → defaults, version unchanged).
  - As built: the v2 test is in `tests/settings-sections.test.cjs` ("version-2 data without the environment keys reads with the defaults; the version stays 2"), next to the defaults test; `tests/settings-plugin.test.cjs` now expects the two defaults in the saved runtime section.
- [x] 6.2 `restart-policy.ts`: the two fields in `RESTART_FIELDS` and `launchKey`; the secret change notifies the manager (`notifyLaunchInputChanged`). Verify: `tests/runtime-manager.test.cjs` restarts once per field change and on a secret change, and not when the parsed variables are unchanged (a comment line added).
  - As built: `RuntimeManager` takes `launchInputs()` (main.ts passes the parsed variables as JSON, so a comment line changes nothing) and `notifyLaunchInputChanged()`; `launchKey(settings, inputs)`.
- [x] 6.3 `main.ts`: create `ObsidianSecretStore`, register each variable value with `logger.addSecret()` on load and change, and pass the store to the launcher. Verify: `tests/plugin-data.test.cjs`: the saved data has no variable value; a recording-log test finds no value in any line.
  - As built: `useSecretStore()` in main.ts registers the values (length ≥ 4) with `logger.addSecret()` on attach and on change, and calls `notifyLaunchInputChanged()`; the settings context gets `environmentVariables` (`available()`, `get`, `set`). Tests in `tests/plugin-data.test.cjs`.
- [x] 6.4 `runtime-section.ts`:
  - the three settings in the order of Decision 6;
  - "Use login shell environment" hidden on win32;
  - "Environment variables" hidden without secret storage, with the note;
  - ignored lines named;
  - the Environment line in Status;
  - the Windows path hint with `copilot.exe`;
  - Browse without `.js`.
  - As built: Reconnect stays directly under Status (runtime-manager); the three settings follow the path field, before "Model catalog". The Environment text is part of the Status description ("… Environment: login shell (zsh, 0.4 s)."), from `describeEnvironment()` in `core/runtime/state.ts`.

  Verify: `tests/settings-tab.test.cjs`, `tests/settings-tab-sections.test.cjs`.
- [x] 6.5 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release` pass.

## 7. Documentation

- [x] 7.1 `docs/architecture.md`:
  - Runtime model: discovery order per OS, the environment sources, the denylist pointer to this design, native binary first;
  - Source files: new core and adapter files and `build-patches/`;
  - Ports: `EnvironmentSource`, `FileProbe`, `SecretStore`;
  - Build: the shim patch form.

  Verify: each named path exists (`git grep`).
- [x] 7.2 `docs/known-gaps.md`: set the rows listed in proposal.md and add the three new rows. Verify: each row named in proposal.md has its new status.
  - 2026-11-29: F6 partly fixed; F10, F11, the PowerShell, WinGet and fallback-error rows fixed; F12 partly fixed (task 8.2 open). New rows: the `.js` path (fixed) and sandboxed Obsidian (open). The firewall row already existed from the Windows probe (open, task 8.5). The row "An override path that does not exist fails with the SDK's text" was moved to 4b by the human.
- [x] 7.3 `docs/adr/0017-cli-environment-policy.md` and its row in `docs/adr/README.md` exist (added with this proposal). Verify: the design.md link resolves.
- [x] 7.4 Group check: `npm test`, `npm run build:release` pass.

## 8. Manual checks

macOS checks run through the Obsidian CLI against the dev vault: `npm run build` → `obsidian plugin:reload id=copilot-agents` → act → verify with `obsidian dev:errors`, `obsidian dev:console level=error`, `ps` and the plugin log. Settings change only through the settings tab's controls (DOM events through `eval`), and each check restores what it changed. Record each result here.

- [x] 8.1 Confirm the dev vault: `obsidian eval code="app.vault.getName()"` returns the dev vault's name. Otherwise stop and ask.
  - 2026-11-29: `data-engineering-wiki-main`, the vault `copy-to-obsidian.sh` copies into.
- [x] 8.2 **Windows argv through a `.cmd` (human, Windows, or a later run of the probe workflow):** with a CLI path set to a `.cmd` shim in a folder with spaces and `(x86)`, and no native binary beside it, the CLI starts and the probe's `argv-echo.cmd` receives `--log-dir "C:\probe\log dir"` intact. Until this has run, F12 stays "partly fixed".
  - Build: `1.5.0-dev.5` pre-release (https://github.com/cstotzer/obsidian-github-copilot-integration/releases/tag/1.5.0-dev.5, run https://github.com/cstotzer/obsidian-github-copilot-integration/actions/runs/46314498853), with the `PATHEXT` fix of 4.5. (`1.5.0-dev.4` was used for the first run of 8.3.) Before 8.2–8.5: install it through BRAT, set "Log level" to debug, reload Obsidian.
  - Steps (BRAT part: a `.cmd` in a folder with spaces and `(x86)`, no native binary beside it):
    1. Create the folder `%USERPROFILE%\copilot check (x86)\` and in it `copilot.cmd` with these three lines. The last line is the WinGet path from the 8.3 run; if `where copilot` prints another path, use that one:
       ```bat
       @echo off
       >>"%~dp0argv.log" echo(%*
       "%LOCALAPPDATA%\Microsoft\WinGet\Packages\GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe\copilot.exe" %*
       ```
    2. In Settings → Copilot Agents → Copilot CLI: turn on "Use custom CLI path" and set the path to that `copilot.cmd`.
    3. Wait for Status "Ready" (the restart runs by itself about 1 s after the change), then send one chat message.
    4. Send the log lines from "Attempting to locate" to "Copilot runtime: starting → ready", and `argv.log`. Then turn "Use custom CLI path" off again and delete the folder.
  - Pass: the log has "No native Copilot CLI binary beside …\copilot check (x86)\copilot.cmd; starting the shim", then "Copilot CLI started (pid N, transport tcp, path …copilot.cmd, via cmd.exe: …)"; Status is Ready and the chat message gets a reply; `argv.log` holds the CLI arguments unchanged (`--headless`, `--no-auto-update`, `--log-level debug`, the port arguments).
  - Not covered by BRAT: an argument that contains a space. The SDK passes none, so only a probe run with the new quoting can check it (`argv-echo.cmd` with `--log-dir "C:\probe\log dir"`). Until then F12 stays "partly fixed".
  - 2026-11-29 (human, Windows, `1.5.0-dev.5`): pass. The log has "No native Copilot CLI binary beside …\copilot check (x86)\copilot.cmd; starting the shim" and "Copilot CLI started (pid …, transport tcp, path …copilot.cmd, via cmd.exe: …)"; Status Ready and the chat reply came back. `argv.log`: `"--headless" "--no-auto-update" "--log-level" "debug"`, each argument in its own quotes as the quoting builds them, which `copilot.exe` strips. Correction to the pass rule above: the SDK adds `--port` only for a fixed port (SDK 2.0.4 `client.js`, `requestedPort > 0`); the plugin uses port 0, so there are no port arguments. A spaced argument is accepted on the unit tests (human, 2026-11-29); F12 stays partly fixed.
- [x] 8.3 **Windows discovery (human, Windows, or the probe):** after `winget install GitHub.Copilot` while Obsidian runs, Reconnect finds `%LOCALAPPDATA%\GitHubCopilotCLI\copilot.exe` (log: "Found Copilot CLI at: … (PATH)" or "(known location)"). With an npm install, the log says "native binary behind npm shim". `Path`, `PATHEXT`, `TEMP` and `USERPROFILE` are in the logged variable names.
  - Steps: with "Use custom CLI path" off, Reconnect, then send the debug lines "Found Copilot CLI at: …", "CLI environment: …" and "CLI environment variables: …" (names only).
  - Optional, for "installed while Obsidian runs": with Obsidian open, `winget uninstall GitHub.Copilot`, Reconnect (Status: Not found), `winget install GitHub.Copilot`, Reconnect again, without restarting Obsidian. Optional, with an npm install of the CLI: the log says "…, native binary behind npm shim".
  - Pass: "CLI environment: Windows environment with registry Path in X ms"; the CLI is found with "(PATH)" or "(known location)"; the variable names include `Path`, `PATHEXT`, `TEMP` and `USERPROFILE`; no "PowerShell" line; no error line when the CLI is found.
  - 2026-11-29, Windows run with `1.5.0-dev.4` (BRAT, level debug), reviewed, not ticked yet:
    - "CLI environment: Windows environment with registry Path in 226 ms" (576 ms at the second start); no PowerShell line and no error line.
    - "Found Copilot CLI at: …\WinGet\Packages\GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe\copilot.exe (PATH)": this WinGet install is a portable package in `WinGet\Packages\…`, on the registry user `Path`; not the `%LOCALAPPDATA%\GitHubCopilotCLI\` layout the probe saw. It is found because the registry `Path` is read; it is not a known location.
    - The variable names include `Path`, `PATHEXT`, `TEMP` and `USERPROFILE`; values are not logged.
    - Finding: this machine's `PATHEXT` also lists `.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC`, so discovery checks 11 files per `PATH` entry (about 250 debug lines per start). Only `.com`, `.exe`, `.bat` and `.cmd` can be started; a `copilot.vbs` or `.msc` would be started directly and fail.
    - Not exercised: installing while Obsidian runs (optional step), and an npm install (native binary behind the shim).
    - At 22:40:32 a new plugin instance started without unload lines from the previous one (pid 27964), as after an Obsidian reload, which does not await `onunload()` (known gap "Obsidian does not await onunload()"). The human confirmed that pid 27964 was still running after the reload: the CLI outlives an Obsidian reload on Windows (known-gaps row "Obsidian does not await onunload()" updated; 4b).
  - Accepted by the human on 2026-11-29 on the `1.5.0-dev.4` run: the core checks pass (registry `Path`, found on `PATH`, `Path`, `PATHEXT`, `TEMP` and `USERPROFILE` among the names, no PowerShell or error line). The optional steps (install while Obsidian runs, an npm install) were not run.
- [x] 8.4 **Windows non-ASCII user folder (human, Windows):** the registry `Path` entries under a user folder with a non-ASCII name are passed intact (log, debug `PATH` entries).
  - Steps (only if you want to test it; your user folder name is ASCII): create `%USERPROFILE%\Jürg Test\`, add it to the user `Path` in Windows Settings → System → About → Advanced system settings → Environment Variables, Reconnect in Obsidian, send the debug line "CLI PATH entries: …", then remove the entry and the folder again.
  - Pass: the entry appears as `…\Jürg Test`, not garbled, and there is no warn "Dropped a registry Path entry that could not be decoded". If the warn appears, the entry was dropped instead (the fallback works, but record it).
  - Not verified (human's decision, 2026-11-29): the test machine's user folder name is ASCII, and faking one means editing the user `Path`. The U+FFFD handling is covered by `tests/windows-registry-path.test.cjs`. Open known-gaps row added.
- [x] 8.5 **Windows Defender Firewall (human, Windows):** the first CLI start on TCP shows a firewall prompt or not; record which (new known-gaps row).
  - Steps: think back to the first CLI start of the plugin on this machine (it always uses TCP on Windows), or watch for a prompt after installing 1.5.0-dev.4: did Windows Defender Firewall ask to allow `copilot.exe`?
  - Record "prompt" or "no prompt". Either way the known-gaps row gets the answer; a prompt is a gap for 4b.
  - 2026-11-29 (human, Windows): no prompt, ever, for `copilot.exe`. The machine is company-managed, so the firewall may be preconfigured; a prompt on an unmanaged machine stays unverified (known-gaps row updated, still open).
- [x] 8.6 **macOS login shell:** at log level debug, the log has "CLI environment: login shell zsh in X ms". The variable names include `HOME`, `LANG` and `TMPDIR` and no `ELECTRON_` name. The `PATH` entries include `/opt/homebrew/bin`. `ps eww -p <cli pid>` shows the same `PATH`.
  - 2026-11-29: at level info the log has "CLI environment: login shell zsh in 895 ms". `ps eww -p 47846` (names only) shows `HOME`, `LANG`, `TMPDIR`, `SHELL` and no `ELECTRON_`, `CHROME_`, `NODE_OPTIONS`, `NODE_DEBUG` or marker name; its `PATH` contains `/opt/homebrew/bin`.
  - 2026-11-29, debug lines (the human set "Log level" to debug and sent the lines, 22:23:39): "CLI environment variables:" lists 36 names, including `HOME`, `LANG` and `TMPDIR`, with no `ELECTRON_`, `CHROME_`, `NODE_OPTIONS`, `NODE_DEBUG` or marker name and no values; "CLI PATH entries:" lists 21 entries, including `/opt/homebrew/bin`, in the same order as the `PATH` from `ps eww`.
- [x] 8.7 **macOS native binary:** the log has "Found Copilot CLI at: /opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot (PATH, native binary behind npm loader)", and `ps -p <cli pid> -o command` shows that binary.
  - 2026-11-29: log "Found Copilot CLI at: /opt/homebrew/lib/node_modules/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot (PATH, native binary behind npm loader)" (as built, `foundBy` keeps where the hit was found: "PATH, native binary behind npm loader"); `ps -p 47846 -o command` shows that binary with `--headless --no-auto-update --log-level info --stdio`. `dev:errors` empty.
- [x] 8.8 **Shell timeout with real processes** (outside Obsidian; the Status text is covered by `tests/settings-tab.test.cjs`):
  - Write a scratch shell script that starts `sleep 15` in the background, then sleeps 15 s itself.
  - Run the real `LoginShellEnvironment` against it with `SHELL=<scratch script>`, from a scratch Node script that uses `tests/helpers/load-source.cjs`.
  - Expected: it resolves after about 10 s with the fallback reason "the login shell took longer than 10 s", and `pgrep -f 'sleep 15'` is empty right after, so the process group was killed.
  - The real rc files are never edited.
  - 2026-11-29: scratch shell `slowshell` (`sleep 15 &` then `sleep 15`), run with the real `LoginShellEnvironment` from a scratch Node script: resolved after 10 005 ms with `ok: false`, reason "the login shell took longer than 10 s", and the warn line; `pgrep -f 'sleep 15'` right after: 0 processes.
- [x] 8.9 **Environment variables setting:** add `COPILOT_AGENTS_CHECK=check-value-1234` through the text area. The CLI restarts within about 1 s, `ps eww -p <new pid>` shows the variable, the log names `COPILOT_AGENTS_CHECK` and does not contain `check-value-1234`, and `grep check-value-1234 <vault>/.obsidian/plugins/copilot-agents/data.json` finds nothing. Remove the line afterwards.
  - 2026-11-29: the human entered the line in "Environment variables". The CLI restarted without Reconnect at 22:26:19 ("Reconnect (settings changed) took 676 ms"). After the human's later Reconnect, the live CLI (pid 72130) has `COPILOT_AGENTS_CHECK=check-value-1234` (`ps eww`). The debug line "CLI environment variables:" names `COPILOT_AGENTS_CHECK`; `check-value-1234` occurs 0 times in the log file and 0 times in `data.json`. The line is removed afterwards by the human.
- [x] 8.10 **Linux and Flatpak (human, Linux):** on a Linux machine with `~/.local/bin/copilot`, it is found. In a Flatpak Obsidian without a CLI, the notice names sandboxed installs. Record "not verified" if no machine is available.
  - Not verified (2026-11-29): no Linux machine with a desktop available. Linux discovery (`~/.local/bin`, Linuxbrew), the login-shell parsing and the Flatpak/Snap detection are covered per OS by `tests/discovery-candidates.test.cjs`, `tests/shell-env.test.cjs`, `tests/login-shell-env.test.cjs` and `tests/cli-launch.test.cjs`. Open known-gaps row added.
- [x] 8.11 Checks left for Windows: 8.2, 8.3, 8.4, 8.5 (human, Windows, or a probe run). Check left for Linux: 8.10.
  - Left: 8.2 (human, Windows, on `1.5.0-dev.5`); a spaced argument through a real `.cmd` is accepted on the unit tests (F12 stays partly fixed). Recorded as not verified: 8.4 (Windows) and 8.10 (Linux). None on macOS (8.6's debug part and 8.9 were run by the human on 2026-11-29).

## Workflow follow-up

- Archive `runtime-manager` first. This change modifies the plugin-settings requirement in the text that runtime-manager's delta gives it.
- Run `openspec-verify-change` before archiving and after every fix; archive only with no critical issues and every warning fixed or accepted by the human. Check `docs/known-gaps.md` and the capability table in `docs/product-spec.md` before archiving.
