# Design

Depends on `runtime-manager` (its `CliLauncher` port, `RuntimeManager`, `RESTART_FIELDS`/`launchKey`, Status setting). Policy: [ADR 0017](../../../docs/adr/0017-cli-environment-policy.md).

## Context

**Code after `runtime-manager`.** `src/adapters/node/cli-launch.ts` holds today's discovery and environment, moved unchanged from `main.ts`:
- **Known paths first.** Windows checks `%APPDATA%\npm\copilot.cmd` and `copilot`, `WinGet\Links\copilot.cmd` and `copilot`, and scoop. macOS and Linux check `/opt/homebrew/bin` and `/usr/local/bin`.
- **Then PowerShell on Windows.** It always fails (known gaps).
- **Then `where`/`which`.** It runs with Obsidian's `PATH`.
- **The environment is fixed:** a `PATH` on macOS and Linux; `Path`, `SystemRoot`, `ComSpec`, `APPDATA` and `LOCALAPPDATA` on Windows.

**SDK 2.0.4 `dist/client.js`:**
- `:850` `const effectiveEnv = spawnedConnection?.env ?? process.env;`. `build.js` patches the fallback to `{}`, and that patch stays: the plugin always passes `env`.
- `:3462` `normalizeEnvironment` upper-cases every key on win32.
- `:3471` `buildRuntimeEnv()` deletes `NODE_DEBUG` and adds SDK keys. For this plugin that is `COPILOT_RUNTIME_PROCESS_FILE_LOGGING=1`; no `gitHubToken` is set.
- `:3586` `isJsFile = resolvedCliPath.endsWith(".js")` → `spawn(process.execPath, [cli, …args])`. Inside Obsidian, `process.execPath` is Obsidian's own binary, not Node.
- `:3603` `spawn(this.resolvedCliPath, args, { stdio, cwd, env, windowsHide: true })` serves both stdio and TCP. `build.js` patches this line for `.cmd`/`.bat` → `cmd.exe /c <path> <args>`.

**Measured on 2026-11-29 (this Mac, dev vault):**
- `obsidian eval code="JSON.stringify(process.versions)"`: **Node 22.22.0, Electron 39.7.0**, Chrome 142. Obsidian 1.15.1, installer 1.12.4. Obsidian's `process.env.PATH` is `/usr/bin:/bin:/usr/sbin:/sbin`, launchd's minimal one. No `ELECTRON_*`, `NODE_*` or `CHROME_*` variables were set.
- `/usr/bin/env -0 true` → exit 125, "env: cannot specify command with -0". **`env -0` without a command works** on macOS and prints NUL-separated `KEY=value`. GNU `env -0` behaves the same. So the check has to run `env -0` itself, not `env -0 true` (Decision 3).
- **The npm layout here:** `/opt/homebrew/bin/copilot` is a symlink to `../lib/node_modules/@github/copilot/npm-loader.js`. The native binary is `…/@github/copilot/node_modules/@github/copilot-darwin-arm64/copilot`, in the nested layout. The package's `optionalDependencies` list `copilot-{linux,darwin,win32}-{x64,arm64}`, and no `linuxmusl` package.
- `$SHELL` is `/bin/zsh`.

**Windows probe** (`ci/windows-probe`, run 46272783567; the facts behind known gaps F10, F12 and the two rows after it):
- WinGet installs `copilot.exe` into `%LOCALAPPDATA%\GitHubCopilotCLI\` and adds that folder to the registry user `Path` only. `WinGet\Links` stays empty.
- The npm prefix was `C:\npm\prefix`; `%APPDATA%\npm` did not exist. The native binary was nested at `<prefix>\node_modules\@github\copilot\node_modules\@github\copilot-win32-x64\copilot.exe`; the hoisted path did not exist.
- `cmd.exe /c <spaced path> <spaced arg>` broke ("'C:\probe\dir' is not recognized…"). `cmd.exe /d /s /c` with verbatim arguments, cross-spawn 7.0.6 and the native `copilot.exe` all started. Whether the argument arrived intact was not measured.
- The registry user `Path` is stored with `%USERPROFILE%` unexpanded (`REG_EXPAND_SZ`).
- The TCP transport started with the plugin's current environment and with the full one.

## Goals / Non-Goals

**Goals:**
- The CLI and its MCP servers see what a terminal sees (ADR 0017), without changing Obsidian's own `process.env`.
- Pure, per-OS-testable core for the merge, the denylist, the candidates and the native paths. The adapters only spawn, read the registry and check files.
- No new runtime dependency.

**Non-Goals:**
- Which authentication is active, and the version check: 4b.
- Flatpak and Snap host access: later.
- A proxy from Electron's system settings (`network.resolveProxy` in SDK `CopilotClientOptions`). This is a possible later step: it would let the CLI use a PAC or system proxy that is in no environment variable. Not now, because it is a second proxy source next to `HTTPS_PROXY`, and its precedence needs its own decision.

## Decisions

### 1. Folders and ports

| Where | What |
|---|---|
| `src/core/ports/environment.ts` (new) | `EnvironmentSource` (`resolve() → EnvironmentResolution`: the variables, or why the lookup failed; the launcher builds the fallback), `FileProbe` (`checkExecutable` → `found` / `missing` / `not-executable`, `realpath`, `readText`, `exists`, `isMusl`), `SecretStore` (`available`, `get(id)`, `set(id, value)`, `onChange(id, listener)`) |
| `src/core/runtime/environment.ts` (new) | `DENYLIST`, `applyDenylist()`, `stripGuards()`, `mergeEnvironment()`, `parseEnvironmentLines()`, `parsePathEntries()`, `logNames()`, `envGet()` (case-insensitive on win32) |
| `src/core/runtime/shell-env.ts` (new) | `shellInvocation(shellPath, platform)` → `{ file, args }`, `newMarker(random)`, `parseShellOutput(stdout, marker)`; pure |
| `src/core/runtime/discovery.ts` (new) | `discoveryCandidates()`, `knownInstallFolders()`, `npmPrefix()`, `nativeBinaryCandidates()`, `classifyHit()`, `sandboxFrom()` |
| `src/core/runtime/settings.ts` | adds `useLoginShellEnvironment`, `extraPathEntries`; the tab info is unchanged |
| `src/core/runtime/restart-policy.ts` | `RESTART_FIELDS` += `useLoginShellEnvironment`, `extraPathEntries`; `launchKey` += both, plus the environment-variable text (in memory only) |
| `src/adapters/node/login-shell-env.ts` (new) | `LoginShellEnvironment` implements `EnvironmentSource` on macOS and Linux (`child_process.spawn`) |
| `src/adapters/node/windows-registry-path.ts` (new) | `WindowsRegistryEnvironment` implements `EnvironmentSource` on win32 (`execFile` of `reg.exe`) |
| `src/adapters/node/file-probe.ts` (new) | `NodeFileProbe` (`fs.promises`) and `isMusl()` |
| `src/adapters/node/cli-launch.ts` | `NodeCliLauncher.prepare()` now composes: environment source → core merge → core candidates → probe → native lookup → `LaunchPlan`. The moved PowerShell and `where`/`which` code is deleted |
| `src/adapters/obsidian/secret-store.ts` (new) | `ObsidianSecretStore` on `app.secretStorage` (Obsidian ≥ 1.11.4) |
| `src/ui/settings/runtime-section.ts` | three settings, the Environment line in Status, the Windows path hint |
| `build-patches/windows-cmd-line.cjs` (new) | `quoteCmdLine(file, args)`; injected into the SDK patch and unit-tested |
| `build.js` | the `.cmd` patch rewritten (Decision 9); banner line for the ported cross-spawn code |

`LaunchPlan` (runtime-manager Decision 2) gains `environment: { source: 'login-shell' | 'windows-registry' | 'process'; shell?: string; durationMs: number; fallbackReason?: string }`. `missing` gains an optional `sandbox: 'flatpak' | 'snap'`. These are additions, so the port's existing fields don't change.

### 2. Environment pipeline (core, pure)

`mergeEnvironment({ platform, base, extraPath, userVars, home })`:

1. **base:** the source's variables, which are the shell's, the registry-patched process environment, or the fallback.
2. **Denylist** (below), then **`stripGuards`**: a guard variable is dropped when its value equals the guard value the plugin set and `process.env` did not already have that value.
3. **Extra PATH entries** go first on `PATH` (`Path` on win32), in their order. `~/` is expanded with `home`. Duplicates are removed after the first occurrence, case-insensitively on win32.
4. **User variables** are applied last and override. On win32 a user `Path` replaces the merged one (spelled as the existing key); on POSIX a user `PATH` does the same.
5. Keys keep their first spelling. Lookups are case-insensitive on win32 (`envGet`); the SDK upper-cases afterwards anyway.

**Denylist (exact):**

| Rule | Why |
|---|---|
| prefix `ELECTRON_` | `ELECTRON_RUN_AS_NODE`, `ELECTRON_NO_ATTACH_CONSOLE` and others change how Electron or Node child processes behave |
| prefix `CHROME_` | Chromium's own controls (`CHROME_DESKTOP`, crash-pad variables) |
| `NODE_OPTIONS` | would inject flags or `--require` into every Node tool the CLI runs |
| `NODE_DEBUG` | debug output on stderr; the SDK deletes it too |
| `NODE_CHANNEL_FD`, `NODE_CHANNEL_SERIALIZATION_MODE`, `NODE_UNIQUE_ID` | Node's IPC and cluster handshake; a child that inherits them expects an IPC channel that isn't there. **Added beyond the task's list**: same class as `NODE_OPTIONS`, and absent in a terminal |
| `COPILOT_AGENTS_RESOLVING_ENVIRONMENT` | the plugin's marker |

Matching is case-insensitive on win32 and exact elsewhere. Everything else passes, including `GH_TOKEN`, `GITHUB_TOKEN`, proxies, CA variables, `COPILOT_HOME`, `TMPDIR`, `LANG` and `SSH_AUTH_SOCK`.

**`logNames(env)`** returns the sorted keys only. The `PATH` entries are logged as a list, because they are paths, not secrets. If a user ever puts a secret into `PATH`, the logger's text redaction still applies.

### 3. Login-shell environment (adapter, macOS and Linux)

Modelled on VS Code's `src/vs/platform/shell/node/shellEnv.ts`.

- **Shell:** `$SHELL` from `process.env`, falling back to `/bin/zsh` on macOS and `/bin/bash` on Linux. If `$SHELL` is not an absolute path to an existing file, the fallback is used.
- **Flags** (`shellInvocation`, by the basename without `.exe`):

  | Shell | Arguments |
  |---|---|
  | `tcsh`, `csh` | `-ic <command>` |
  | `bash`, `zsh`, `sh`, `dash`, `ksh`, `mksh`, `fish` and any other | `-i -l -c <command>` |
  | `pwsh`, `nu`, `xonsh` | not supported (their command syntax differs); fallback with reason "shell <name> is not supported" |

- **Command** (one shell run, no availability probe):
  ```sh
  printf '%s' '<M>'; env -0 || env; printf '%s' '<M>'
  ```
  - `<M>` is `__COPILOT_AGENTS_ENV_<16 random hex>__`, new per run.
  - `||` works in sh-family shells, csh and tcsh, and fish ≥ 3.0.
  - `printf` is a builtin or `/usr/bin/printf` everywhere.
  - This replaces the check with `/usr/bin/env -0 true`, which fails on macOS (Context).
- **Parse** (`parseShellOutput`):
  1. Take the text between the first and the last marker. When there are no markers, the run failed ("the shell printed no environment").
  2. If it contains a NUL, split on NUL. Each non-empty item is `KEY=value`, split at the first `=`. This keeps multi-line values intact.
  3. Otherwise (`env` without `-0`, e.g. busybox), split on `\n`. A line that does not start with `NAME=` (`^[A-Za-z_][A-Za-z0-9_]*=`) is appended to the previous value with `\n`, best effort.
  4. The shell's exit code is ignored when both markers are present, because rc files often make the shell exit non-zero.
- **Environment of the shell process:** `process.env`, minus the denylist except the marker, plus the guard variables:
  - `DISABLE_AUTO_UPDATE=true` (oh-my-zsh)
  - `ZSH_TMUX_AUTOSTARTED=true`
  - `ZSH_TMUX_AUTOSTART=false`
  - `COPILOT_AGENTS_RESOLVING_ENVIRONMENT=1` (rc files can test it to skip slow work)
- **Spawn:** `spawn(file, args, { cwd: home, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })`. Here `detached` makes the shell a process-group leader, so the kill reaches what the rc files started. stdout is capped at 4 MB (an error beyond that).
- **Timeout:** 10 s (`SHELL_ENV_TIMEOUT_MS`, fixed, no setting). On timeout: `process.kill(-pid, 'SIGKILL')`, and the plain pid if the group kill throws, then fallback with reason "the login shell took longer than 10 s". `execFile` with `timeout` and `killSignal` would kill only the shell, not its process group, so `spawn` with `detached` is used.
- **Failure:** spawn error, missing markers or a too-large output → fallback with the reason and the first 200 characters of stderr. The logger redacts the stderr text.
- **Cache:** one resolution per `prepare()` call, which is one per start. Reconnect and settings restarts call `prepare()` again. Nothing is cached across starts.
- **Off switch:** `useLoginShellEnvironment = false` → source `process` with the known folders prepended (the same as the fallback, without a fallback reason; Status says "Obsidian's environment (login shell off)").

### 4. Windows: registry `Path` (adapter)

- **Reads:** `execFile(<SystemRoot>\System32\reg.exe, ['query', 'HKCU\\Environment', '/v', 'Path'])` and `['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', '/v', 'Path']`, with `{ windowsHide: true, timeout: 10000 }`. No shell is involved, so the quoting bug of the PowerShell lookup can't recur.
- **Parse:** each output line matches `/^\s+Path\s+REG_(EXPAND_)?SZ\s+(.*)$/i`. A missing value (exit 1, "unable to find") counts as empty.
- **Expand:** `%NAME%` is replaced case-insensitively from `process.env`; an unknown `%NAME%` is left as is. This is what the probe's `%USERPROFILE%\…` user entries need.
- **Order:** machine entries, then user entries (Windows' own order), then the entries of Obsidian's `Path` that neither has. Entries are compared lower-cased, without a trailing `\`, after expansion. Empty entries are dropped.
- **Result:** `process.env` with `Path` replaced (keeping its spelling, usually `Path`). `PATHEXT`, `TEMP`, `USERPROFILE` and the rest come from `process.env`; the probe's `env-before` shows them present in a GUI process.
- **Failure:** either query errors or times out → source `process` with the known folders prepended, and the reason. One failing hive alone (the other succeeds) → use what was read, log warn.
- **Encoding:** `reg.exe` prints in the console's OEM code page. A non-ASCII entry can come back garbled. Mitigation: an expanded entry that contains U+FFFD is replaced by the matching process entry if there is one, and dropped otherwise, with a warn. Check (human, Windows) with a non-ASCII user folder.

### 5. Fallback environment and known folders

`knownInstallFolders({ platform, env, home, npmPrefix })` (core):

| OS | Folders, in order |
|---|---|
| macOS | `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` |
| Linux | `~/.local/bin`, `/usr/local/bin`, `/home/linuxbrew/.linuxbrew/bin`, `~/.linuxbrew/bin`, `/usr/bin` |
| Windows | `%LOCALAPPDATA%\GitHubCopilotCLI`, `%LOCALAPPDATA%\Microsoft\WinGet\Links`, `<npm prefix>`, `%USERPROFILE%\scoop\shims` |

- **npm prefix (Windows):** `npm_config_prefix` from the environment (case-insensitive), then `prefix=` from `%USERPROFILE%\.npmrc` (the adapter reads the file, core parses it), then `%APPDATA%\npm`. This fixes F10's note.
- **Fallback environment** = `process.env` + the folders of this table that exist (adapter check), prepended to `PATH`, then denylist and user additions as in Decision 2.

### 6. Settings

| Key | Name | Values | Default | Stored |
|---|---|---|---|---|
| `useLoginShellEnvironment` | "Use login shell environment" | on/off | on | `data.json`, `runtime` section |
| `extraPathEntries` | "Extra PATH entries" | text, one folder per line | `''` | `data.json`, `runtime` section |
| — | "Environment variables" | text, `KEY=value` per line | `''` | `app.secretStorage`, id `copilot-agents-cli-environment` |

- **Why secret storage.** `openspec/config.yaml` says tokens and MCP credentials never appear in plain-text plugin data, and this field exists to hold such values (`HTTPS_PROXY` with credentials, API keys). Obsidian's `SecretStorage` (`setSecret`, `getSecret`, since 1.11.4) keeps them out of `data.json`.
  - A `SecretStore` port in core and `ObsidianSecretStore` in `adapters/obsidian` keep the UI and core free of the API.
  - When `app.secretStorage` is missing (Obsidian before 1.11.4; `minAppVersion` stays 0.16.3), the setting is not shown, and the description of "Extra PATH entries" says that variables need Obsidian 1.11.4 or newer. No manifest change.
- **Parsing** (`parseEnvironmentLines`, core): lines are split on `\r?\n`. Empty lines and lines starting with `#` are skipped. A name must match `^[A-Za-z_][A-Za-z0-9_]*$`, and on win32 also `(`, `)` and `.` (`ProgramFiles(x86)`). The value is everything after the first `=`, untrimmed. `KEY=` sets an empty value. Invalid lines are returned by number and shown in the description ("Line 3 ignored: no '='").
- **Secrets in the log:** on load and on every change, each value of length ≥ 4 is passed to `logger.addSecret()`. A shorter value is kept out of the log anyway, because only names are logged (Decision 11).
- **Version:** these are new settings with defaults, so ADR 0013 and AGENTS.md need no migration, and `settingsVersion` stays 2. A test reads version-2 data without the keys and gets the defaults.
- **Restart:** `useLoginShellEnvironment` and `extraPathEntries` join `RESTART_FIELDS`. A `SecretStore.onChange` for the id calls the same debounced handler in the manager (`notifyLaunchInputChanged()`, a small addition to runtime-manager's API). `launchKey` includes all three; the variables text is held in memory only.
- **UI:**
  - **Order:** "Use login shell environment" (shown on darwin and linux), "Extra PATH entries" and "Environment variables" (text areas) come after the path field and before "Model catalog". Reconnect stays directly under Status, where runtime-manager put it.
  - **Status:** the Status description gains a sentence after the state, "Environment: login shell (zsh, 0.4 s).", "Environment: Windows environment with the registry Path.", "Environment: Obsidian's environment (fallback: <reason>)." or "… (login shell off)." (`describeEnvironment()` in `core/runtime/state.ts`). Ready, Not found and Failed carry it; the runtime state holds the plan's `environment`.
  - **Path hint:** the Windows path hint becomes "Full path to copilot.exe or copilot.cmd, for example C:\Users\you\AppData\Local\GitHubCopilotCLI\copilot.exe. Run "where copilot" in a terminal to find it.", and the Browse filter keeps `.exe,.cmd,.bat`. `.js` is dropped from the filter, because a `.js` can't be started (Decision 8).

### 7. Discovery candidates (core) and checks (adapter)

`discoveryCandidates({ platform, env, home, npmPrefix })` → an ordered `{ path, foundBy }[]`, deduplicated (case-insensitive on win32):

1. **Override:** handled before discovery (runtime-connection spec). The candidate list is not used, but the native lookup is (Decision 8).
2. **PATH:** each entry of the *resolved* environment's `PATH`, in order.
   - POSIX: `<dir>/copilot`.
   - win32: `<dir>\copilot<ext>` for each `ext` of `PATHEXT` (from the resolved env; default `.COM;.EXE;.BAT;.CMD`) that the plugin can start, `.com`, `.exe`, `.bat` and `.cmd`, in `PATHEXT`'s order, directory by directory, as `cmd.exe` searches. Other `PATHEXT` entries (`.vbs`, `.vbe`, `.js`, `.jse`, `.wsf`, `.wsh`, `.msc`, `.ps1`) are never candidates: the SDK would start such a file directly and fail. The extensionless `copilot` sh script is never a candidate either. (Revised 2026-11-29 after the Windows run with `1.5.0-dev.4`, whose `PATHEXT` listed 11 extensions; approved by the human.)
   - `foundBy: 'PATH'`.
3. **Known locations:** POSIX: `<folder>/copilot` for each folder of Decision 5. Windows: `%LOCALAPPDATA%\GitHubCopilotCLI\copilot.exe`, `%LOCALAPPDATA%\Microsoft\WinGet\Links\copilot.exe`, `<npm prefix>\copilot.cmd`, `%USERPROFILE%\scoop\shims\copilot.exe`. `foundBy: 'known location'`.
4. **Not found:** `missing`, with a reason per OS. With a sandbox (Decision 10) the reason adds "Copilot Agents does not support sandboxed Obsidian installs (Flatpak, Snap) in this version."

The adapter walks the list with `FileProbe.checkExecutable`: `stat` is a file (`missing` otherwise, a directory too), plus `access(X_OK)` on POSIX (`not-executable` otherwise). It logs each candidate at debug, and stops at the first hit.

Why `PATH` before the known locations: the resolved `PATH` is what the user's terminal runs (`which copilot`), so a user with two installs gets the one their terminal uses. The known locations remain for a fallback environment or a shell that doesn't set `PATH`. This changes the baseline test "macOS: a CLI in /opt/homebrew/bin is used without asking the PATH". It becomes "used when it is first on `PATH` or `PATH` has none" (tasks 1.2).

### 8. Native binary first

`classifyHit({ hit, real, platform })` (core) → `loader` | `shim` | `native`:
- `real`, the `realpath` from the adapter, ends with `.js` → `loader`. The package directory is `dirname(real)`; for npm that is `…/node_modules/@github/copilot`.
- win32 and the hit's extension is `.cmd`, `.bat` or `.ps1` → `shim`. The package directory is `<dirname(hit)>\node_modules\@github\copilot` (npm's global layout, as in the probe).
- Otherwise → `native`, used as is. pnpm and Volta shell shims land here; they run with Node from the resolved `PATH`.

`nativeBinaryCandidates({ packageDir, platform, arch, musl })` (core), in order:
1. nested: `<packageDir>/node_modules/@github/copilot-<os>-<arch>/<exe>`;
2. hoisted: `<dirname(packageDir)>/copilot-<os>-<arch>/<exe>`, i.e. `node_modules/@github/copilot-<os>-<arch>`.

- `<os>` is `darwin`, `win32` or `linux`. On Linux with musl, every candidate is tried with `linuxmusl` first, then `linux`. `<arch>` is `process.arch` (`x64`, `arm64`). `<exe>` is `copilot.exe` on win32, `copilot` elsewhere.
- **musl:** the adapter decides with `process.report.getReport().header.glibcVersionRuntime === undefined` on Linux, and falls back to "`/lib/ld-musl-*` exists" if `process.report` is missing in Electron.
- **Not verified:** the package has no `linuxmusl` build today (Context). The candidate is cheap and harmless.

Outcome:
- **A native candidate is an executable file** → use it. `foundBy` keeps where the hit was found and adds the reason: "PATH, native binary behind npm loader", "override, native binary behind npm shim". Logged at info.
- **None, and the hit is a `shim`** → use the shim and log warn "No native Copilot CLI binary beside <shim>; starting the shim". `.ps1` is the exception: it becomes `unusable` ("PowerShell scripts can't be started; choose copilot.exe or copilot.cmd").
- **None, and the hit is a `loader`:**
  - **The path to start itself ends in `.js`** (an override at `npm-loader.js`, or a Windows hit that resolves to one) → `unusable`: "<path> is the npm loader script, which Obsidian can't start (it needs Node.js). Install the CLI's native binary (`npm install -g @github/copilot` installs it for this platform) or point "Path to Copilot executable" at it." The SDK would otherwise spawn `process.execPath`, which is Obsidian.
  - **A POSIX symlink to the loader** (`/opt/homebrew/bin/copilot` today) → start the symlink, as the plugin does today. Its `#!/usr/bin/env node` shebang finds Node on the resolved `PATH`. Log warn "No native Copilot CLI binary beside the npm loader <path>; starting the loader, which needs Node.js on PATH".
- The override path goes through the same classification and lookup.

### 9. F12: `.cmd` shims, own quoting (chosen over `cross-spawn` as a package)

**Choice: change the `build.js` patch to `cmd.exe /d /e:on /v:off /s /c "<quoted line>"` with `windowsVerbatimArguments: true`, with the batch-file quoting ported from cross-spawn 7.1.1 (`lib/util/escape.js`, `escapeBatchCommand` and `escapeBatchArgument`, MIT).**

Revised 2026-11-29 while applying. The first version of this decision ported cross-spawn 7.0.6, which escapes meta characters with `^` twice for cmd-shims. cross-spawn 7.1.0 (published 2026-11-28) replaced that for batch files with the approach Rust took after BatBadBut (CVE-2024-24576): `%*` and `%~1` make `cmd.exe` parse the line a second time, after the `^` escapes are already consumed, so `^` escaping can't keep arguments literal. The human chose the 7.1.x port.

How the line is built:
- **The command** (the `.cmd` or `.bat` path) is put in double quotes. Windows file names can't contain `"`, and meta characters are literal inside quotes.
- **Each argument** is quoted by the Microsoft C runtime rules: backslashes are doubled only before a `"` or the closing quote. A `"` inside the argument becomes `""`, which keeps `cmd.exe`'s quoting balanced in both parses. There are no `^` escapes.
- **`%`** becomes `%%cd:~,%`, an empty substring of the dynamic `%cd%`, because `%VAR%` expands even inside quotes. `/e:on` enables the command extensions this needs. `/v:off` keeps `!VAR!` from expanding when delayed expansion is on in the registry.
- **A CR or LF** in the command or an argument throws: `cmd.exe` treats them as command separators and can't escape them.
- `/d` skips AutoRun, and `/s` strips the outer quotes exactly once.

Why not `cross-spawn` as a package inside the patch:
- **Duplicate work.** The rest of cross-spawn (PATHEXT lookup through `which` 2.x, shebang reading) repeats discovery, which has already resolved an absolute `.cmd` path.
- **Resolution.** `require('cross-spawn')` from inside the patched SDK file resolves relative to the SDK's folder, and it adds four packages (`which`, `isexe`, `path-key`, `shebang-command`) for a fallback path.
- **Freshness.** 7.1.x is a day old. Porting the two functions keeps them reviewable in this repository and pinned by its tests.

**`build-patches/windows-cmd-line.cjs`:**
```js
// Ported from cross-spawn 7.1.1 lib/util/escape.js (escapeBatchCommand, escapeBatchArgument;
// MIT, © 2018 Made With MOXY Lda). Self-contained: build.js injects it with toString().
function quoteCmdLine(file, args) {
  const noLineBreaks = (s) => {
    if (/[\r\n]/.test(s)) throw new TypeError('The command and its arguments cannot contain line breaks when executed through cmd.exe');
    return s;
  };
  const percent = (s) => s.replace(/%/g, '%%cd:~,%');
  const quote = (s) => { /* C runtime rules; a " inside becomes "" */ };
  const command = '"' + percent(noLineBreaks(file)) + '"';
  return '"' + [command, ...args.map((a) => percent(quote(noLineBreaks(String(a)))))].join(' ') + '"';
}
module.exports = { quoteCmdLine };
```

**Patch diff, in outline** (`SOURCE_PATCHES`, the entry "sdk: spawn Windows .cmd/.bat shims via cmd.exe"; the `find` string is unchanged, so the build still fails when it no longer matches):
```diff
   find: 'this.cliProcess = spawn(this.resolvedCliPath, args, {',
   replace:
     'const _isWinCmd = process.platform === "win32" && /[.](cmd|bat)$/i.test(this.resolvedCliPath);\n' +
-    'const _spawnCmd = _isWinCmd ? (process.env.ComSpec || "cmd.exe") : this.resolvedCliPath;\n' +
-    'const _spawnArgs = _isWinCmd ? ["/c", this.resolvedCliPath, ...args] : args;\n' +
-    'this.cliProcess = spawn(_spawnCmd, _spawnArgs, {',
+    `const _quoteCmdLine = ${quoteCmdLine.toString()};\n` +
+    'const _spawnCmd = _isWinCmd ? (process.env.ComSpec || "C:\\\\Windows\\\\System32\\\\cmd.exe") : this.resolvedCliPath;\n' +
+    'const _spawnArgs = _isWinCmd ? ["/d", "/e:on", "/v:off", "/s", "/c", _quoteCmdLine(this.resolvedCliPath, args)] : args;\n' +
+    'this.cliProcess = spawn(_spawnCmd, _spawnArgs, { windowsVerbatimArguments: _isWinCmd,',
```
- This is the form cross-spawn 7.1.1 uses for batch files. Node's `shell: true` uses `/d /s /c`.
- The `.js` branch above it (`isJsFile`) is not patched, because the plugin never passes a `.js` path (Decision 8).
- `build.js` adds a second banner line: "Windows command-line quoting from cross-spawn 7.1.1 — MIT License — Copyright (c) 2018 Made With MOXY Lda". This follows the rotating-file-stream precedent: MIT code copied into `main.js` carries its notice.
- **Tests:** `tests/windows-cmd-line.test.cjs` checks the quoted line for a spaced path, a path with `(x86)`, arguments with spaces, `&`, `%`, `^`, `"`, a trailing `\` and backslashes before a quote, and that a line break throws. When cross-spawn is installed (today through eslint), the test also compares the port with its own `batchCommand` and `batchArgument`; it skips that comparison when the package is missing. `tests/build-patches.test.cjs` applies `SOURCE_PATCHES` to SDK 2.0.4's `client.js` and checks one match per patch, then evaluates the injected function from the patched text and compares it with the module.
- **The real argv check is Windows-only:** the probe's `argv-echo.cmd` shim with `--log-dir "C:\probe\log dir"` (tasks 8.2).

### 10. Flatpak and Snap

`sandboxFrom({ platform, env, flatpakInfoExists })` (core): on Linux, `FLATPAK_ID` set or `/.flatpak-info` present → `flatpak`; `SNAP` or `SNAP_NAME` set → `snap`; otherwise none.
- The adapter checks `/.flatpak-info`. With a sandbox it logs warn "Obsidian runs as <kind>; the Copilot CLI on the host is not reachable from it" once per start.
- When nothing is found, the not-found reason and notice carry the unsupported sentence (Decision 7). Inside the sandbox the login shell is the sandbox's own shell, so the lookup is still tried, and a CLI inside the sandbox would be used.

### 11. Log points

Source `runtime-connection` for all.

| Level | Where | What | Redaction |
|---|---|---|---|
| info | `cli-launch.ts` | "CLI environment: login shell <name> in X ms" / "…: Windows environment with registry Path in X ms" / "…: Obsidian's environment (<reason or 'login shell off'>)" | none (no values) |
| info | `cli-launch.ts` | "Found Copilot CLI at: <path> (<foundBy>)", foundBy ∈ override, PATH, known location, each optionally followed by ", native binary behind npm shim" or ", native binary behind npm loader". This replaces "Found Copilot CLI at:" and "…via PATH:" with the same leading text | path only |
| debug | `cli-launch.ts` | "Checking <path>: <missing / not executable / found>" per candidate, including native candidates | none |
| debug | `cli-launch.ts` | "CLI environment variables: <sorted names>" (never values); "CLI PATH entries:" with the list | names only; values never logged |
| debug | `login-shell-env.ts` | "Resolving login shell environment: <shell> <args without the command>" | none |
| warn | `login-shell-env.ts` / `windows-registry-path.ts` | "Login shell environment failed (<reason>); using Obsidian's environment with the known install folders" with stderr (≤ 200 chars) as a detail; registry: "Registry Path could not be read (<hive>): …" | stderr through text redaction |
| warn | `cli-launch.ts` | "No native Copilot CLI binary beside <shim>; starting the shim" | none |
| warn | `cli-launch.ts` | "Obsidian runs as <flatpak/snap>; …" | none |
| warn | `windows-registry-path.ts` | "Dropped a registry Path entry that could not be decoded" | none |
| error | `cli-launch.ts` | the not-found message, as today (plus the sandbox sentence) | none |
| — | removed | "PowerShell Copilot CLI lookup failed" (error), "Copilot CLI not found in PATH" (error) | — |

The `unusable` reasons (loader, `.ps1`) are logged by runtime-manager's error line for `failed`. The adapter does not log them a second time.

Values of "Environment variables" are registered with `logger.addSecret()` (Decision 6). Tests check that a value doesn't appear in any line at debug.

### 12. Platform differences

| | macOS | Linux | Windows |
|---|---|---|---|
| Environment source | login shell (`$SHELL`, default zsh) | login shell (`$SHELL`, default bash) | `process.env` + registry `Path` via `reg.exe` |
| Setting "Use login shell environment" | shown | shown | hidden |
| `PATH` key | `PATH` | `PATH` | `Path` (case-insensitive) + `PATHEXT` |
| Known folders | Decision 5 | Decision 5 | Decision 5 |
| Native binary | `copilot-darwin-<arch>/copilot` | `copilot-linux[musl]-<arch>/copilot` | `copilot-win32-<arch>\copilot.exe` |
| Shim fallback | loader symlink started (needs Node); a `.js` path → `unusable` | same | `.cmd`/`.bat` via `cmd.exe /d /e:on /v:off /s /c`, `.ps1` → `unusable` |
| Sandbox | — | Flatpak, Snap detected | — |
| Transport | stdio | stdio | TCP (unchanged) |

### 13. Libraries considered

| Package | Version | Decision |
|---|---|---|
| `shell-env` | 4.0.3 | Rejected. It has no timeout or kill, its parse breaks on multi-line values, and it does nothing on Windows |
| `fix-path` / `shell-path` | 5.0.0 / — | Rejected. `fix-path` writes into Obsidian's `process.env`, which every other plugin shares |
| `which` | 6.0.1 / 7.0.0 | **Not used.** 7.0.0 needs Node ≥ 22.22.2, and Obsidian runs **22.22.0** (measured). 6.0.1 needs `^20.17.0 \|\| >=22.9.0`; it would run, but older Obsidian installers ship older Electron, and the lookup is 20 lines over a `PATH` that is already resolved and testable as a pure candidate list (Decision 7) |
| `execa` | — | Not needed. `spawn` with `detached` covers the shell, and `execFile` with `timeout` covers `reg.exe` |
| `cross-spawn` | 7.1.1 | Not used as a package. Its batch-file quoting is ported (Decision 9). The first choice, 7.0.6's double `^` escaping, is replaced (BatBadBut). 8.0.0 is rejected for now: published 2026-11-29, Node ≥ 22.13 |
| `async-mutex` | — | Not applicable here (runtime-manager: the lock is in core) |

### Evidence table

As built (2026-11-29). Test names are quoted from the test files.

| Requirement (spec) | Code | Test |
| --- | --- | --- |
| RC: The plugin finds the Copilot CLI | `src/core/runtime/discovery.ts:91` (`discoveryCandidates`), `:49` (`knownInstallFolders`), `:122` (`npmPrefix`), `:88` (`STARTABLE_EXTENSIONS`); `src/adapters/node/cli-launch.ts:114` (candidate walk) | `tests/discovery-candidates.test.cjs` (per OS, `PATHEXT`, WinGet, npm prefix, Linuxbrew, `~/.local/bin`, "Windows: only the PATHEXT extensions the plugin can start, in PATHEXT order"); `tests/cli-discovery.test.cjs` (baseline retargeted); `tests/cli-launch.test.cjs` "the resolved PATH comes first…", "Windows: WinGet's GitHubCopilotCLI copilot.exe found through the registry Path"; Windows checks 8.3 |
| RC: The CLI path override replaces discovery | `cli-launch.ts:110` (override), `:219` (`resolveNative`) | `tests/cli-discovery.test.cjs` "override: a path with spaces around it is started trimmed…", "override: on with an empty path searches…"; `tests/cli-launch.test.cjs` "override at an npm shim on Windows starts the native copilot.exe of that installation" |
| RC: Windows command shims can be used as the CLI | `discovery.ts:142` (`classifyHit`), `:153` (`nativeBinaryCandidates`); `build.js:28` (shim patch); `build-patches/windows-cmd-line.cjs:14` (`quoteCmdLine`) | `tests/native-binary.test.cjs`, `tests/windows-cmd-line.test.cjs`, `tests/build-patches.test.cjs`, `tests/cli-launch.test.cjs` "a .cmd shim without a native binary is started, with a warn"; Windows check 8.2 |
| RC: The path field says where to find the CLI on this platform | `src/ui/settings/runtime-section.ts:31` (`pathDescription`) | `tests/settings-tab.test.cjs` "the path field explains where to find the CLI on …" (per platform) |
| RC: The CLI gets the user's login-shell environment on macOS and Linux | `src/core/runtime/shell-env.ts:36` (`shellInvocation`), `:56` (`parseShellOutput`); `src/adapters/node/login-shell-env.ts:55` (`resolve`) | `tests/shell-env.test.cjs`, `tests/login-shell-env.test.cjs`, `tests-integration/cli-environment.test.cjs`; macOS check 8.6 |
| RC: The CLI gets the current registry PATH on Windows | `src/adapters/node/windows-registry-path.ts:41` (`resolve`) | `tests/windows-registry-path.test.cjs`; Windows check 8.3 |
| RC: Obsidian's own runtime controls are not passed to the CLI | `src/core/runtime/environment.ts:19` (`DENYLIST`), `:39` (`applyDenylist`), `:48` (`stripGuards`) | `tests/cli-environment.test.cjs` "denylist: …" (two tests), "guards: …"; integration test "no denylisted key reaches the CLI" |
| RC: GitHub tokens in the environment reach the CLI | `environment.ts:19` (not on the denylist) | `tests/cli-environment.test.cjs` "GH_TOKEN and GITHUB_TOKEN pass through"; `tests/cli-launch.test.cjs` "log: … values never" (a token's value is not logged) |
| RC: A failed environment lookup falls back and says so | `login-shell-env.ts:126` (10 s timer), `:111` (group kill), `:69` (warn); `windows-registry-path.ts:69` (hive warn); `cli-launch.ts:183` (fallback); `src/core/runtime/state.ts:99` (`describeEnvironment`), `runtime-section.ts:60` (Status) | `tests/login-shell-env.test.cjs` "timeout: after 10 s the process group is killed…"; `tests/cli-launch.test.cjs` "a failed lookup falls back…"; `tests/settings-tab.test.cjs` "Status says where the CLI environment came from, including a fallback and why"; check 8.8 |
| RC: The environment is read again at each start | `cli-launch.ts:171` (`source.resolve()` in every `prepare`) | `tests/cli-launch.test.cjs` "the environment is read again at each prepare (each start, Reconnect and settings restart)" |
| RC: The CLI environment can be extended in the settings | `src/core/runtime/settings.ts:9`, `:21` (secret id); `environment.ts:125` (`mergeEnvironment`), `:145` (`parseEnvironmentLines`), `:166` (`parsePathEntries`); `src/core/runtime/restart-policy.ts:9` (`RESTART_FIELDS`), `:23` (`launchKey`); `src/core/runtime/manager.ts:384` (`notifyLaunchInputChanged`); `src/adapters/obsidian/secret-store.ts:10`; `runtime-section.ts:182`, `:194`, `:209` | `tests/settings-sections.test.cjs`, `tests/cli-environment.test.cjs` (merge, parse), `tests/runtime-manager.test.cjs` (restart per field and on a variables change), `tests/settings-tab.test.cjs` (shown per platform; secret storage missing; ignored lines), `tests/obsidian-secret-store.test.cjs`; check 8.9 |
| RC: Environment values never reach the log or the plugin data | `src/main.ts:280` (`useSecretStore`), `:295` (`registerVariableSecrets`); `cli-launch.ts:98` (names only); `environment.ts:171` (`logNames`) | `tests/plugin-data.test.cjs` "environment variables are kept in secret storage…"; `tests/cli-launch.test.cjs` "log: … values never"; check 8.9 |
| RC: The native CLI binary is preferred over a loader or shim | `discovery.ts:142`, `:153`; `cli-launch.ts:219` (`resolveNative`); `src/adapters/node/file-probe.ts:65` (`isMusl`) | `tests/native-binary.test.cjs`, `tests/file-probe.test.cjs`, `tests/cli-launch.test.cjs` "macOS npm install: the loader symlink on PATH starts the native binary beside it"; check 8.7 |
| RC: A loader script without a native binary is reported | `cli-launch.ts:241` (the `unusable` reason) | `tests/cli-launch.test.cjs` "the override at the loader script without a native binary is unusable: nothing is started", "a .ps1 without a native binary is unusable" |
| RC: Sandboxed Obsidian is named when no CLI is found | `discovery.ts:167` (`sandboxFrom`), `:175` (`notFoundReason`); `cli-launch.ts:107` (warn), `:124` (`missing`); `main.ts:318` (notice) | `tests/discovery-candidates.test.cjs` "sandbox: …", "not-found reason: …"; `tests/cli-launch.test.cjs` "not found: … in Flatpak with the sandbox sentence and a warn" |
| PS: The settings tab has one section per capability, in a fixed order | `runtime-section.ts:182`–`:209` | `tests/settings-tab.test.cjs` "the tab shows the sections Copilot CLI, Chat, Editor actions and Diagnostics…" |
| DL: Messages the plugin already reports are logged | `cli-launch.ts:131` (found, with how), `:98` (names), `:114` (candidates); `login-shell-env.ts:84` (debug), `:69` (warn); `windows-registry-path.ts:69`, `:80` | `tests/cli-discovery.test.cjs` "log: …" (three tests); `tests/cli-launch.test.cjs` "log: …" (two tests); `tests/login-shell-env.test.cjs` "log: the shell and its flags at debug, without the command" |

### Test plan

- **Baseline first** (tasks group 1). runtime-manager's group 1 already added tests for the override, Windows npm and Reconnect. This change adds a Windows test for today's `where copilot` fallback and records the two baseline tests whose expectation changes on purpose, with the reason: the Homebrew one (`PATH` now comes first) and the two "logged at error" ones.
- **Core** tests run per OS by passing `platform`, `env` and `home`; no real file system.
- **Adapters** use stubbed `child_process` and `fs` through `loadSource` mocks.
- **Integration** (`tests-integration/cli-environment.test.cjs`, opt-in):
  - It resolves the environment with the real `LoginShellEnvironment` (or the registry source on Windows), runs real discovery, starts the CLI through `SdkCopilotRuntime` and checks four things: it connects; `listModels()` returns at least one model; `HOME` (or `USERPROFILE`) and `PATH` are set; no denylisted key is present.
  - It sends no model request and asserts nothing about MCP servers, models by name or other user configuration (ADR 0010). It skips when the CLI is missing or signed out, like `cli-log-level.test.cjs`.

## Risks / Trade-offs

- [An interactive rc file prompts or hangs] → stdin is ignored, the guard variables are set, there is a 10 s limit with a group kill, and the fallback is named in Status.
- [rc files print to stdout] → only the text between the markers is parsed.
- [More of the user's environment, including secrets, reaches the CLI and its MCP servers] → this is ADR 0017's decision; names only in the log.
- [`reg.exe` code page garbles non-ASCII paths] → the U+FFFD rule plus a human Windows check (8.4).
- [The ported quoting is a day old upstream (cross-spawn 7.1.0, 2026-11-28)] → unit tests compare it with cross-spawn's own functions, and the argv-echo check on Windows (8.2) decides. Native first makes `.cmd` rare.
- [`PATH` before the known folders changes which CLI is picked for users with two installs] → it matches their terminal. The found path and `foundBy` are in Status and the log.
- [A user without secret storage (Obsidian < 1.11.4) can't set variables] → they can still use their shell profile, which the login shell reads.

## Migration Plan

No data migration (Decision 6). Rollback: revert. `useLoginShellEnvironment` and `extraPathEntries` stay in `data.json` as unknown keys, which ADR 0013 keeps, and the secret stays in secret storage unused.

## Open Questions

- **Settings version.** The task asked for "a version and migration per ADR 0013". ADR 0013 and AGENTS.md say a new setting with a default needs neither, and diagnostics-logging set this precedent. This design follows the ADR and keeps `settingsVersion` at 2. If you want a bump anyway, it is one migration step that only stamps the version; the specs don't change.
- **Secret storage for "Environment variables".** Chosen because of the config rule on credentials in plain-text data. The alternative is `data.json` plus a warning in the description, which needs an explicit exception to that rule. This changes only design.md and the storage line in proposal.md, not the specs.
- **A POSIX loader symlink without a native binary** is started as today (Decision 8). If Node isn't on the resolved `PATH`, the start fails with the CLI's own error. A clearer message for that case can come with 4b's version check, which runs the CLI first anyway.
