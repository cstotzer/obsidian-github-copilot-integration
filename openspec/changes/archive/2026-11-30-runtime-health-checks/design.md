# Design

Builds on runtime-connection 4a (`runtime-manager`, `cli-environment-and-discovery`, both archived): the `RuntimeManager` and its serialized start step, the `CopilotRuntime` port, the launcher with its file probe, and the Status setting. `runtime-crash-recovery` builds on this change.

## Context

**State type (runtime-manager, Decision 3).** `RuntimeState` is a union on `status` with `stopped`, `starting`, `ready`, `missing` and `failed`. `describeRuntimeState()` is the one exhaustive switch, so a new member without texts fails the type check. 4b only adds members.

**SDK 2.0.4, measured on 2026-11-29 (this Mac, CLI 1.0.117):**
- `verifyProtocolVersion()` (`dist/client.js:3168`) runs inside `start()`. It throws a plain `Error` with two texts:
  - `SDK protocol version mismatch: SDK supports versions 4-<max>, but server reports version <n>. Please update your SDK or server …`;
  - `… but server does not report a protocol version. …`.

  `MIN_PROTOCOL_VERSION` is 4 (`:52`), and `<max>` comes from `getSdkProtocolVersion()`. A CLI that is newer than `<max>` fails with the same error, so a mismatch has two directions.
- `getStatus()` (`:3029`) sends `status.get` and returns `{ version: "1.0.117", protocolVersion: 4 }` in 1 ms. `getAuthStatus()` (`:3037`) sends `auth.getStatus` and returns `{ isAuthenticated: true, authType: "gh-cli", host: "https://github.com", login, statusMessage }` in 48 ms. Here `statusMessage` contains the login ("<login> (via gh)").
- Both go through `getStartedConnection()`, which **starts the client lazily** when it is not started. The adapter must only call them on a runtime whose `start()` resolved.
- `authType` (`dist/types.d.ts:2910`): `user`, `env`, `gh-cli`, `hmac`, `api-key`, `token`, `account`, `token-provider`, `copilot-api-token`.
- `COPILOT_CLI_VERSION = "1.0.117"` is in `dist/cliVersion.js`, and also `copilotRuntime.version` in the SDK's `package.json`. Neither is exported: the package's `exports` map has only `.` and `./extension`, and the index does not re-export it.
- `copilot --version` prints `GitHub Copilot CLI 1.0.117.` and a second line, `Run 'copilot update' to check for updates.`
- Without `--no-auto-update`, the native binary hands off to the newest version cached in `~/.copilot/pkg` and reports that one: `@github/copilot@1.0.100` prints 1.0.117 on this Mac, and 1.0.100 with the flag (measured 2026-11-30). The plugin always starts the CLI with `--no-auto-update`, so the probe passes it too.
- The 30 s "Timeout waiting for CLI server to start" (`:3695`) applies to TCP only; it waits for the "listening on port" line. A stdio start resolves at spawn, and a hang shows up in `verifyProtocolVersion()`.

**Install layouts seen:**
- This Mac: `/opt/homebrew/bin/copilot` → `…/lib/node_modules/@github/copilot/npm-loader.js`, an npm install into Homebrew's prefix.
- The Windows test machine: `%LOCALAPPDATA%\Microsoft\WinGet\Packages\GitHub.Copilot_Microsoft.Winget.Source_8wekyb3d8bbwe\copilot.exe`.
- The Windows probe: `%LOCALAPPDATA%\GitHubCopilotCLI\copilot.exe`.

## Goals / Non-Goals

**Goals:**
- Every start ends in a state that says what is wrong and what to do: `ready`, `missing`, `failed`, `incompatible` or `signed-out`.
- The version policy, the auth texts and the WinGet candidate are pure core code; SDK calls stay in the SDK adapter, and processes and files in the Node adapters.
- No new runtime dependency; no new setting.

**Non-Goals:**
- Crash detection, restart, stderr, left-behind CLIs: `runtime-crash-recovery`.
- Passing session errors to the chat: chat-session.
- In-plugin sign-in: ADR 0007.

## Decisions

### 1. Ports and core types

```ts
// src/core/ports/copilot-runtime.ts (additions)
export interface CliStatus { version: string; protocolVersion: number }
export interface CopilotRuntime<S> {
  …
  /** The CLI's version and protocol. Only on a started runtime. */
  getStatus(): Promise<CliStatus>;
  /** Who is signed in. Only on a started runtime. */
  getAuthStatus(): Promise<AuthStatus>;
}

// src/core/runtime/auth.ts (new)
export type AuthKind = 'environment-token' | 'copilot-login' | 'github-cli' | string;
export interface AuthStatus {
  signedIn: boolean;
  kind: AuthKind | null;
  login?: string;
  host?: string;
  /** The CLI's own status text, e.g. "<login> (via gh)". */
  message?: string;
}
export function describeAuthKind(kind: AuthKind | null): string; // texts below
```

- **Mapping in the SDK adapter:** `env` and `token` → `environment-token`; `user` → `copilot-login`; `gh-cli` → `github-cli`; any other `authType` passes through as its name; a missing one → `null`.
- **Texts in core** (`describeAuthKind`): `environment-token` → "a token from the environment"; `copilot-login` → "`copilot login`"; `github-cli` → "the GitHub CLI"; other kinds → their name; `null` → "an unknown method".
- **`FileProbe`** gains `listDir(path): Promise<{ name: string; mtimeMs: number; isDirectory: boolean }[]>` (an empty list when the folder can't be read).
- `CliLaunch` is unchanged.
- **Added while building** (`src/core/ports/copilot-runtime.ts`), because core can't import the SDK or Node and lint keeps the SDK adapter out of `src/adapters/node/`:
  - `CopilotRuntimeFactory.minCliVersion?: string | null`: how the manager gets the minimum version (Decision 5). The SDK adapter's factory sets it from `MIN_CLI_VERSION`; `null` or absent skips the minimum check.
  - `CliLauncher.probeVersion?(launch): Promise<string | null>`: the `--version` probe (Decision 5), on the launcher because it runs a process with the launch environment.
  - `class CliProtocolMismatch(direction, serverProtocol, message)` and `isCliProtocolMismatch()` (checked by name, like `RuntimeNotRunning`): the SDK adapter turns a classified mismatch (Decision 4) into this error, so the manager never reads SDK texts.

### 2. New states

```ts
export type RuntimeState =
  | …                                   // stopped, starting, missing, failed: unchanged
  | { status: 'ready'; cliPath; foundBy; since; environment?;
      version?: string | null;           // null when getStatus() failed
      auth?: AuthStatus | null;          // null when getAuthStatus() failed
      versionError?: string;             // why getStatus() failed
      authError?: string }               // why getAuthStatus() failed
  | { status: 'incompatible'; cliPath: string; foundBy: string; environment?;
      version: string | null;            // null: unknown
      required: string;                  // the minimum version; "a newer version" when the factory names none
      direction: 'cli-too-old' | 'plugin-too-old';
      updateHint: string;                // from core, Decision 6
      reason: string }
  | { status: 'signed-out'; cliPath; foundBy; since; environment?;
      version: string | null; message?: string };
```

- The `ready` additions are optional fields, so existing readers and fixtures of `ready` keep working; a `ready` without them reads "Running <path> (<foundBy>)." as before.
- The two check errors are separate fields (verify, 2026-11-30): one `checkError` showed a failed version check as "Sign-in could not be checked", and a second failure overwrote the first.
- `isReady()` stays `status === 'ready'`. In `signed-out` the manager keeps the runtime: the CLI runs, but `createSession` and `listModels` throw `RuntimeNotRunning(signed-out)`.

**Texts** (`describeRuntimeState`, exhaustive):

| State | Label | Detail (Status) | Not running (chat and actions) |
|---|---|---|---|
| `ready` | Ready | "Running <path> (<foundBy>), CLI <version>. Signed in as <login> through <kind>." With `environment-token`, add: "GH_TOKEN or GITHUB_TOKEN from the environment is used instead of copilot login." With `versionError`: "The CLI version could not be read: <error>." With `authError`: "Sign-in could not be checked: <error>." | — |
| `incompatible`, `cli-too-old` | Update needed | "Copilot CLI <version or 'of unknown version'> is too old: <required> or newer is needed. <updateHint>" | "Copilot isn't running: the Copilot CLI <version> is too old (<required> or newer is needed). <updateHint> Then use Reconnect in Settings → Copilot Agents → Copilot CLI." |
| `incompatible`, `plugin-too-old` | Update needed | "Copilot CLI <version> is newer than this version of Copilot Agents supports. Update Copilot Agents, or install Copilot CLI <required>." | "Copilot isn't running: this Copilot CLI is newer than Copilot Agents supports. Update Copilot Agents." |
| `signed-out` | Signed out | "The Copilot CLI is not signed in<: message>. Run copilot login in a terminal, then click Check again." | "Copilot isn't signed in. Run copilot login in a terminal, then use Check again in Settings → Copilot Agents → Copilot CLI." |

### 3. The start step, with the checks and the timeout

Inside the queue, as today. New steps are marked ●.

1. `setState(starting)`.
2. `launcher.prepare()` → `missing` or `unusable`, as today. ● The override existence check (Decision 8) gives `missing`.
3. `runtime = factory.create(); await runtime.start(launch)`.
   - It rejects → ● `classifyStartError(error)` (Decision 4). On `protocol-mismatch`: `forceStop()`, probe the version with `--version` (Decision 5), then `incompatible`. Otherwise → `failed`, as today.
4. ● `status = await runtime.getStatus()`. Then `compareVersions(status.version, MIN_CLI_VERSION) < 0` → `stop()` (bounded, then `forceStop()`) and `incompatible / cli-too-old`. When `getStatus()` throws: warn, `version: null`, `versionError`, and go on.
5. ● `auth = await runtime.getAuthStatus()`. Then `signedIn` → `ready` with `version` and `auth`; otherwise → `signed-out` with the runtime kept. When it throws: warn, `ready` with `auth: null` and `authError`.
6. ● **Timeout.** Steps 2–5 run under one timer of `START_TIMEOUT_MS = 30_000`, from the manager's injected timers. When it fires first, the manager:
   - marks the step as timed out, so later results of that start are ignored;
   - calls `forceStop()` on the runtime if one was created;
   - logs warn "Copilot did not start within 30 s; ended the CLI (pid N)", with the pid from `processId`. The SDK adapter reads it from the SDK's `cliProcess` field as soon as the child is spawned, so a start that hangs after the spawn names its pid (verify, 2026-11-30: before, the pid was known only after `start()` returned). Without a runtime or a spawned child (a hung `prepare()`), the line has no pid;
   - sets `failed`, reason "Copilot did not start within 30 s".

   The step then returns, so the queue moves on. The 10 s login-shell limit (4a) and the SDK's own 30 s TCP limit sit inside this one.

Why the minimum check comes after the protocol check: the protocol is what decides whether the SDK can talk to the CLI. The version is the user-facing number that names the fix. A newer CLI with a supported protocol passes both; there is no upper bound on the version.

### 4. Classifying the protocol mismatch (adapter) and the guard

`classifyStartError(error) → { kind: 'protocol-mismatch'; direction; serverProtocol: number | null } | { kind: 'other' }` in `src/adapters/sdk/copilot-runtime.ts`, the one place that reads the SDK's texts:
- `/SDK protocol version mismatch: SDK supports versions (\d+)-(\d+), but server reports version (\d+)/` → `direction` = `cli-too-old` when the server's version is below the minimum, `plugin-too-old` when it is above the maximum.
- `/SDK protocol version mismatch: .* server does not report a protocol version/` → `cli-too-old`, protocol unknown.
- Anything else → `other`, so it stays `failed`. That is the safe default: an unknown text is never mistaken for a mismatch.

**Guard against an SDK update** (`tests/sdk-protocol-guard.test.cjs`, in the spirit of the `cliProcess` guard in `tests/build-patches.test.cjs`):
1. **Behaviour.** Build a real `CopilotClient` and give it a fake `connection` and `internalRpc.connect` that report protocol 3, then 99, then nothing. Call the SDK's own `verifyProtocolVersion()`, pass the thrown error to `classifyStartError`, and expect `cli-too-old`, `plugin-too-old` and `cli-too-old`.
2. **Text.** `dist/client.js` (bundled) and `dist/cjs/client.js` (tests) contain both message templates.

A changed text fails the test at the SDK update, which already re-checks the build patches (AGENTS.md).

### 5. Minimum version, version probe and `compareVersions`

- **`MIN_CLI_VERSION`** is the SDK's `COPILOT_CLI_VERSION`.
  - `build.js` reads it from `node_modules/@microsoft/copilot-sdk/dist/cliVersion.js` with `/COPILOT_CLI_VERSION = "([^"]+)"/` and passes it as `define: { __COPILOT_SDK_CLI_VERSION__ }`. The build fails when the constant is not found, like a source patch.
  - The SDK adapter exports `MIN_CLI_VERSION` from it, and its factory passes it to the manager as `minCliVersion` (Decision 1). Tests set the global from the same file.
  - Why not an import: the `exports` map blocks `dist/cliVersion.js` and `package.json` (Context). Why not a copy in core: the minimum would drift from the SDK on an update.
- **`compareVersions(a, b)`** (`src/core/runtime/versions.ts`): `major.minor.patch[-pre]`, numeric per part. A pre-release sorts below its release, and pre-release identifiers compare per dot-separated part, numerically when both parts are digits. Unparsable input → `null`; the caller then treats the version as unknown and lets the protocol check decide.
- **`--version` probe** (`src/adapters/node/cli-version.ts`): only after a protocol mismatch. It is `CliLauncher.probeVersion` (Decision 1), run by the manager. It runs `execFile(cliPath, VERSION_PROBE_ARGS, { env, timeout: 5000, windowsHide: true })` with `VERSION_PROBE_ARGS = ['--no-auto-update', '--version']` and the launch environment. A `.cmd`/`.bat` path runs through `cmd.exe /d /e:on /v:off /s /c` with `quoteCmdLine(cliPath, VERSION_PROBE_ARGS)` and `windowsVerbatimArguments`. `quoteCmdLine` is imported from 4a's `build-patches/windows-cmd-line.cjs` (typed by `windows-cmd-line.d.cts`), the function `build.js` injects into the SDK, so there is one cmd.exe quoting; the test loader requires that `.cjs` file as it is. The output is parsed with `/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/`. A failure, timeout or no match → `null` ("unknown version"), logged at debug.

### 6. Install kind and the update hint (core)

`installKind(cliPath, platform)` reads the path, because `foundBy` says *where* the CLI was found, not *how* it was installed:

| Kind | Path contains | Hint |
|---|---|---|
| npm | `node_modules/@github/copilot` (or `\`), or a Windows shim beside such a folder | "Update it with: npm install -g @github/copilot" |
| Homebrew | `/Cellar/copilot-cli/` or `/Caskroom/copilot-cli/` | "Update it with: brew upgrade copilot-cli" |
| WinGet | `\Microsoft\WinGet\` or `\GitHubCopilotCLI\` | "Update it with: winget upgrade GitHub.Copilot" |
| other | — | "Update it as described in https://docs.github.com/copilot/how-tos/set-up/install-copilot-cli" |

This Mac's install (npm into Homebrew's prefix) is npm. Its path is the native binary under `node_modules/@github/copilot/node_modules/…`, so "npm" is right.

### 7. Sign-in, "Check again" and a lost sign-in

- **After the start** (Decision 3, step 5): `signed-out` keeps the runtime. The main.ts state listener shows the notice from the state's texts and does not load the catalog, which loads only on `ready`, as today.
- **"Check again"** (`RuntimeManager.checkSignIn()`, in the queue):
  1. In `signed-out`, ask the running CLI `getAuthStatus()`. Signed in → `ready`; the listener then loads the catalog.
  2. Still signed out → log info "Check again: still signed out; restarting the CLI once", and run `reconnect('Check again')`. The new CLI reads the credentials at its start. The result is whatever that start gives: `ready`, or `signed-out` again.
  3. It never loops: one Reconnect per click.

  Measured by the human on this Mac on 2026-11-30 (tasks 1.3, 7.5): a running CLI sees a sign-in made after it started (here through the GitHub CLI), so step 1 succeeds and the one Reconnect of step 2 is rarely needed. It stays for the case where a CLI does not pick up the new sign-in.
- **UI** (ADR 0014, one call-to-action per section): "Check again" is a second button on the Status setting, not a setting of its own, so the section's list of settings stays as the plugin-settings spec has it. In `signed-out` it is shown and is the call-to-action, and Reconnect switches to the default style. In every other state Reconnect stays the call-to-action, and "Check again" is hidden. Status updates in place on each state event.
- **Lost sign-in while `ready`:** when `createSession()` or `listModels()` throws something other than `RuntimeNotRunning` or an abort, the manager calls `getAuthStatus()` once, shared by concurrent callers. Not signed in → `signed-out`, and the call rethrows `RuntimeNotRunning(signed-out)`. Otherwise the original error passes on unchanged. Error texts are never parsed for this.

### 8. Override path that does not exist (launcher)

Before the native lookup, `FileProbe.checkExecutable(override)`:
- `missing` → plan `missing` with reason "The CLI path set in 'Path to Copilot executable' does not exist: <path>". It is logged at error, like the not-found message, because the user has to act.
- `not-executable` → plan `unusable`: "The CLI path set in 'Path to Copilot executable' is not an executable file: <path>". This goes slightly beyond the task: the same check gives the answer, and it otherwise reaches the SDK as `EACCES`.
- `found` → on as today. The SDK's "Set COPILOT_CLI_PATH…" text can then no longer reach the user, because the SDK never sees a path that doesn't exist.

### 9. WinGet's portable package folder (core candidate, adapter listing)

- **Core** (`discovery.ts`): `WINGET_PACKAGE_PREFIX = 'GitHub.Copilot_'` and `pickWingetPackage(entries) → { chosen: string | null; others: string[] }`. It keeps directory entries starting with the prefix, takes the newest by `mtimeMs`, and lists the rest. `discoveryCandidates()` gains `wingetPackage?: string | null` and puts `<LOCALAPPDATA>\Microsoft\WinGet\Packages\<chosen>\copilot.exe` right after `%LOCALAPPDATA%\GitHubCopilotCLI\copilot.exe`, as a known location.
- **Adapter** (`cli-launch.ts`, Windows only): one `probe.listDir(<LOCALAPPDATA>\Microsoft\WinGet\Packages)` per `prepare()`, then `pickWingetPackage`. It logs debug "WinGet package folders: <chosen> (chosen), <others>". A folder that can't be read → no candidate.

### 10. Log points

Source `runtime-connection` for all.

| Level | Where | What | Redaction |
|---|---|---|---|
| info | manager | "Copilot CLI <version>, protocol <n>" after the start | none |
| info | manager | "Signed in as <login> through <kind>" or "Copilot CLI is not signed in" (with the CLI's message as a detail) | none; the login is not a secret (task). The CLI's message goes through text redaction |
| info | manager (state change, existing line) | "Copilot runtime: starting → incompatible / signed-out" with `reason`, `version`, `required` as details | none |
| info | manager | "Check again: signed in as …" / "Check again: still signed out; restarting the CLI once" | none |
| debug | `cli-version.ts` | "Copilot CLI --version: <first line>" or "… failed: <error>" | text redaction |
| debug | `cli-launch.ts` | "WinGet package folders: …" | none |
| warn | manager | "Copilot did not start within 30 s; ended the CLI (pid N)"; without "(pid N)" when no child was spawned | none |
| warn | manager | "Could not read the Copilot CLI version" / "Could not check the sign-in", with the error as a detail (also kept as `versionError` / `authError`) | structural |
| error | launcher | the override-does-not-exist reason (as the not-found message today) | none |

No new error lines for `incompatible` or `signed-out`: they are expected states (ADR 0015 levels).

### 11. Platform differences

| | macOS | Linux | Windows |
|---|---|---|---|
| `--version` probe | `execFile` | `execFile` | `execFile`; `.cmd` through `cmd.exe /d /e:on /v:off /s /c` |
| Update hint seen | npm (Homebrew prefix) | npm, other | WinGet, npm |
| WinGet package folder | — | — | known location after `GitHubCopilotCLI` |
| Start timeout | 30 s (stdio: spawn resolves at once, a hang shows in the protocol check) | same | 30 s (TCP: the SDK's own 30 s wait for the port line is inside it) |

### 12. Libraries considered

| Package | Version | Decision |
|---|---|---|
| `semver` | 7.8.6 | Rejected. Core can't import packages (ADR 0011), and splitting a single "≥ minimum" comparison between core and an adapter isn't worth it. `compareVersions` in core, with tests |
| `compare-versions` | 6.1.1 | Rejected for the same reason |
| `fast-glob`, `tinyglobby` | — | Rejected. One `readdir` of WinGet's `Packages` folder is enough |
| `execa` | — | Not needed. `execFile` with `timeout`, as in 4a |

### Evidence table

Filled in after verify on 2026-11-30.

| Requirement (spec) | Code | Test |
| --- | --- | --- |
| RC: The plugin finds the Copilot CLI (WinGet package) | `src/core/runtime/discovery.ts:95` (`pickWingetPackage`), `:81` (candidate after `GitHubCopilotCLI`); `src/adapters/node/cli-launch.ts:235` (`wingetPackageFor`, listing and debug line), `:142` | `tests/discovery-candidates.test.cjs:116`, `:131`; `tests/cli-launch.test.cjs:255`; Windows dev.6 (tasks 7.7, not verified end to end) |
| RC: The plugin uses the Copilot CLI's own login and configuration | `src/core/runtime/manager.ts:459` (`getAuthStatus()` after the start); `src/adapters/sdk/copilot-runtime.ts:61` (`AUTH_KINDS`) | `tests/runtime-manager.test.cjs:596`; `tests/sdk-copilot-runtime.test.cjs:280`; `tests/model-catalog.test.cjs` baseline 1.2; `tests-integration/runtime-health.test.cjs:20` |
| RC: The Copilot CLI section shows the runtime state | `src/core/runtime/state.ts:89` (`describeRuntimeState`), `:144` (`readyDetail`); `src/ui/settings/runtime-section.ts:97` | `tests/runtime-state.test.cjs:56`, `:75`, `:84`, `:90`; `tests/settings-tab.test.cjs:409`, `:619` |
| RC: Chat and actions report a runtime that isn't running | `src/core/runtime/state.ts:117`, `:133` (not-running texts); `src/core/runtime/manager.ts:233` (`createSession`) | `tests/chat-turns.test.cjs:677`, `:688`; `tests/runtime-state.test.cjs:44` |
| RC: A CLI without a signed-in user is reported as signed out | `src/core/runtime/manager.ts:459`; `src/main.ts:317` (notice, no catalog) | `tests/runtime-manager.test.cjs:646`; `tests/model-catalog.test.cjs:449`; human, tasks 7.5 |
| RC: Check again re-checks the sign-in | `src/core/runtime/manager.ts:263` (`checkSignIn`); `src/ui/settings/runtime-section.ts:117`; `src/main.ts:756` | `tests/runtime-manager.test.cjs:736`; `tests/settings-tab.test.cjs:580`, `:593`, `:610`; human, tasks 7.5 |
| RC: The Copilot CLI section shows who is signed in | `src/core/runtime/auth.ts:20` (`describeAuthKind`); `src/core/runtime/state.ts:144`; `src/adapters/sdk/copilot-runtime.ts:61` | `tests/auth-status.test.cjs:9`, `:17`; `tests/runtime-state.test.cjs:56`; `tests/sdk-copilot-runtime.test.cjs:280` |
| RC: A sign-in lost while running is detected | `src/core/runtime/manager.ts:288` (`afterRequestFailed`), called at `:233`, `:253` | `tests/runtime-manager.test.cjs:754`, `:775`; `tests/model-catalog.test.cjs:478` |
| RC: The CLI version is checked after each start | `src/core/runtime/versions.ts:6` (`compareVersions`); `src/core/runtime/manager.ts:441`, `:481`; `src/adapters/sdk/copilot-runtime.ts:48` (`classifyStartError`), `:37` (`MIN_CLI_VERSION`), `:351`; `src/core/ports/copilot-runtime.ts:97` (`CliProtocolMismatch`); `build.js:47`, `:118` | `tests/versions.test.cjs:10`, `:18`, `:27`; `tests/runtime-manager.test.cjs:606`, `:622`, `:630`; `tests/sdk-protocol-guard.test.cjs:31`, `:38`; `tests/sdk-copilot-runtime.test.cjs:303`, `:314`, `:329`; `tests/build-patches.test.cjs:74`; human, tasks 7.6 |
| RC: The update-needed message says what to update | `src/core/runtime/versions.ts:42` (`installKind`), `:63` (`updateHint`); `src/adapters/node/cli-version.ts:32` (`VERSION_PROBE_ARGS`), `:35`, `:46` (`quoteCmdLine`); `src/adapters/node/cli-launch.ts:89` | `tests/versions.test.cjs:33`, `:44`; `tests/cli-version.test.cjs:23`, `:29`, `:37`, `:43`, `:52`; `tests/runtime-state.test.cjs:75`, `:84`; `tests/settings-tab.test.cjs:619` |
| RC: A failed check of a running CLI does not stop it | `src/core/runtime/manager.ts:441`, `:459` (`versionError`, `authError`); `src/core/runtime/state.ts:24`, `:144` | `tests/runtime-manager.test.cjs:659`; `tests/runtime-state.test.cjs:56` |
| RC: An override path that does not exist is reported | `src/adapters/node/cli-launch.ts:52` (`OVERRIDE_MISSING_MESSAGE`), `:132` | `tests/cli-launch.test.cjs:240`, `:249`; human, tasks 7.3 |
| RC: A start that hangs is ended | `src/core/runtime/manager.ts:69` (`START_TIMEOUT_MS`), `:359` (`startStep`), `:387` (warn); `src/adapters/sdk/copilot-runtime.ts:151` (`processId` from `cliProcess`) | `tests/runtime-manager.test.cjs:680`, `:701`, `:723`; `tests/sdk-copilot-runtime.test.cjs:344`, `:362`; human, tasks 7.4 |
| DL: Messages the plugin already reports are logged | `src/core/runtime/manager.ts:441`, `:459`, `:387`; `src/adapters/node/cli-version.ts:35`; `src/adapters/node/cli-launch.ts:235` | `tests/runtime-manager.test.cjs:596`, `:786`, `:802`; `tests/cli-version.test.cjs:29`, `:37`; `tests/cli-launch.test.cjs:255` |

### Test plan

- **Baseline first** (tasks group 1). Confirm or add tests for "A missing CLI is reported and nothing starts", "A failed CLI start is reported and the plugin still loads", "The plugin uses the Copilot CLI's own login and configuration" (no token in the data), "The CLI path override replaces discovery", "The plugin finds the Copilot CLI" (Windows known locations), "Reconnect restarts the connection with the current settings", "The CLI is stopped when the plugin unloads" and "Chat and actions report a runtime that isn't running".
- **Fakes:** `tests/helpers/fake-runtime.cjs` gains `getStatus`/`getAuthStatus` with configurable results, a held-open start for the timeout test, and a start that rejects with the SDK's mismatch text.
- **Integration** (`tests-integration/runtime-health.test.cjs`, opt-in): start the real CLI through the real launcher and SDK adapter. `getStatus()` returns a version that `compareVersions` accepts as at least `MIN_CLI_VERSION`, with the supported protocol. `getAuthStatus()` returns a `signedIn` boolean and, when signed in, a known kind. It asserts nothing about the login or the account (ADR 0010).

## Risks / Trade-offs

- [The SDK changes its mismatch text] → the guard test fails at the update; an unknown text stays `failed`, never a wrong `incompatible`.
- [`getStatus()`/`getAuthStatus()` start the client lazily] → called only after `start()` resolved, and never on a runtime the manager dropped.
- [The install kind is guessed from the path] → a wrong guess gives a wrong update command, but the version numbers are still right; the docs link is the fallback.
- [`signed-out` keeps a CLI running that can't serve requests] → it costs one idle process, and "Check again" can use it right away (ADR 0007's retry action). Unload and Reconnect stop it as usual.
- [The 30 s timeout cuts a slow but healthy start] → 4a measured starts of 0.4–2.3 s, and the login shell is bounded at 10 s inside it. But on the Windows test machine (company-managed) on 2026-11-30, with 1.5.0-dev.6, the WinGet `copilot.exe` took 12–16 s inside the SDK's start (2 s the day before), and a start through a `.cmd` shim hit the limit. That leaves only about twice the time in hand. If Windows starts stay this slow, raise the limit before 1.5.0; it is one constant (`START_TIMEOUT_MS`).

## Migration Plan

No data migration and no setting. Rollback: revert.

## Open Questions

- ~~Does a running CLI see a `copilot login` done after it started?~~ Answered on 2026-11-30 (Decision 7): yes, as seen with a GitHub CLI sign-in; accepted by the human for tasks 1.3.
- **Homebrew formula name.** `brew upgrade copilot-cli` is the formula the docs name. It isn't verified here, because this Mac's CLI is an npm install.
