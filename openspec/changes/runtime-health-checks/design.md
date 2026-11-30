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

### 2. New states

```ts
export type RuntimeState =
  | …                                   // stopped, starting, missing, failed: unchanged
  | { status: 'ready'; cliPath; foundBy; since; environment?;
      version: string | null;            // null only when getStatus() failed
      auth: AuthStatus | null;           // null only when getAuthStatus() failed
      checkError?: string }              // why version or auth could not be read
  | { status: 'incompatible'; cliPath: string; foundBy: string; environment?;
      version: string | null;            // null: unknown
      required: string;                  // the minimum version
      direction: 'cli-too-old' | 'plugin-too-old';
      updateHint: string;                // from core, Decision 6
      reason: string }
  | { status: 'signed-out'; cliPath; foundBy; since; environment?;
      version: string | null; message?: string };
```

- The `ready` additions are new fields; existing readers of `ready` keep working.
- `isReady()` stays `status === 'ready'`. In `signed-out` the manager keeps the runtime: the CLI runs, but `createSession` and `listModels` throw `RuntimeNotRunning(signed-out)`.

**Texts** (`describeRuntimeState`, exhaustive):

| State | Label | Detail (Status) | Not running (chat and actions) |
|---|---|---|---|
| `ready` | Ready | "Running <path> (<foundBy>), CLI <version>. Signed in as <login> through <kind>." With `environment-token`, add: "GH_TOKEN or GITHUB_TOKEN from the environment is used instead of copilot login." With `checkError`: "Sign-in could not be checked: <error>." | — |
| `incompatible`, `cli-too-old` | Update needed | "Copilot CLI <version or 'of unknown version'> is too old: <required> or newer is needed. <updateHint>" | "Copilot isn't running: the Copilot CLI <version> is too old (<required> or newer is needed). <updateHint> Then use Reconnect in Settings → Copilot Agents → Copilot CLI." |
| `incompatible`, `plugin-too-old` | Update needed | "Copilot CLI <version> is newer than this version of Copilot Agents supports. Update Copilot Agents, or install Copilot CLI <required>." | "Copilot isn't running: this Copilot CLI is newer than Copilot Agents supports. Update Copilot Agents." |
| `signed-out` | Signed out | "The Copilot CLI is not signed in<: message>. Run copilot login in a terminal, then click Check again." | "Copilot isn't signed in. Run copilot login in a terminal, then use Check again in Settings → Copilot Agents → Copilot CLI." |

### 3. The start step, with the checks and the timeout

Inside the queue, as today. New steps are marked ●.

1. `setState(starting)`.
2. `launcher.prepare()` → `missing` or `unusable`, as today. ● The override existence check (Decision 8) gives `missing`.
3. `runtime = factory.create(); await runtime.start(launch)`.
   - It rejects → ● `classifyStartError(error)` (Decision 4). On `protocol-mismatch`: `forceStop()`, probe the version with `--version` (Decision 5), then `incompatible`. Otherwise → `failed`, as today.
4. ● `status = await runtime.getStatus()`. Then `compareVersions(status.version, MIN_CLI_VERSION) < 0` → `stop()` (bounded, then `forceStop()`) and `incompatible / cli-too-old`. When `getStatus()` throws: warn, `version: null`, `checkError`, and go on.
5. ● `auth = await runtime.getAuthStatus()`. Then `signedIn` → `ready` with `version` and `auth`; otherwise → `signed-out` with the runtime kept. When it throws: warn, `ready` with `auth: null` and `checkError`.
6. ● **Timeout.** Steps 2–5 run under one timer of `START_TIMEOUT_MS = 30_000`, from the manager's injected timers. When it fires first, the manager:
   - marks the step as timed out, so later results of that start are ignored;
   - calls `forceStop()` on the runtime if one was created;
   - logs warn "Copilot did not start within 30 s; ended the CLI (pid N)", with the pid from `processId`;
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
  - The SDK adapter exports `MIN_CLI_VERSION` from it. Tests set the global from the same file.
  - Why not an import: the `exports` map blocks `dist/cliVersion.js` and `package.json` (Context). Why not a copy in core: the minimum would drift from the SDK on an update.
- **`compareVersions(a, b)`** (`src/core/runtime/versions.ts`): `major.minor.patch[-pre]`, numeric per part. A pre-release sorts below its release, and pre-release identifiers compare per dot-separated part, numerically when both parts are digits. Unparsable input → `null`; the caller then treats the version as unknown and lets the protocol check decide.
- **`--version` probe** (`src/adapters/node/cli-version.ts`): only after a protocol mismatch. It runs `execFile(cliPath, ['--no-auto-update', '--version'], { env, timeout: 5000, windowsHide: true })` with the launch environment. A `.cmd`/`.bat` path runs through `cmd.exe /d /e:on /v:off /s /c` with `quoteCmdLine` (4a's `build-patches/windows-cmd-line.cjs`, imported directly) and `windowsVerbatimArguments`. The output is parsed with `/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/`. A failure, timeout or no match → `null` ("unknown version"), logged at debug.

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

  The open question is whether a running CLI sees a `copilot login` done after it started. A human measures that on this Mac (tasks 1.3). If it does, step 1 succeeds and step 2 is rarely reached. If it doesn't, step 2 is the path that works. The design is the same either way, and the result is recorded in tasks.md.
- **UI** (ADR 0014, one call-to-action per section): in `signed-out`, "Check again" is the call-to-action, and Reconnect switches to the default style. In every other state Reconnect stays the call-to-action, and "Check again" is not shown.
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
| warn | manager | "Copilot did not start within 30 s; ended the CLI (pid N)" | none |
| warn | manager | "Could not read the Copilot CLI version" / "Could not check the sign-in", with the error as a detail | structural |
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

Planned locations; `:line` is filled in when built.

| Requirement (spec) | Code (to be) | Test (to be) |
| --- | --- | --- |
| RC: The plugin finds the Copilot CLI (WinGet package) | `src/core/runtime/discovery.ts` (`pickWingetPackage`, `discoveryCandidates`), `src/adapters/node/cli-launch.ts` (listing) | `tests/discovery-candidates.test.cjs` (newest of several, order after `GitHubCopilotCLI`), `tests/cli-launch.test.cjs` |
| RC: The plugin uses the Copilot CLI's own login and configuration | `src/core/runtime/manager.ts` (start step 5) | `tests/runtime-manager.test.cjs` "auth after start" |
| RC: The Copilot CLI section shows the runtime state | `src/core/runtime/state.ts` (`describeRuntimeState`), `src/ui/settings/runtime-section.ts` | `tests/runtime-state.test.cjs`, `tests/settings-tab.test.cjs` |
| RC: Chat and actions report a runtime that isn't running | `state.ts` (texts), `manager.ts` (`createSession`) | `tests/chat-turns.test.cjs` (incompatible, signed-out) |
| RC: A CLI without a signed-in user is reported as signed out | `manager.ts`, `src/main.ts` (notice, no catalog) | `tests/runtime-manager.test.cjs`, `tests/model-catalog.test.cjs` |
| RC: Check again re-checks the sign-in | `manager.ts` (`checkSignIn`), `runtime-section.ts` | `tests/runtime-manager.test.cjs`, `tests/settings-tab.test.cjs`; human check |
| RC: The Copilot CLI section shows who is signed in | `src/core/runtime/auth.ts`, `state.ts`, adapter mapping | `tests/runtime-state.test.cjs`, `tests/sdk-copilot-runtime.test.cjs` (mapping) |
| RC: A sign-in lost while running is detected | `manager.ts` (`createSession`, `listModels`) | `tests/runtime-manager.test.cjs` |
| RC: The CLI version is checked after each start | `src/core/runtime/versions.ts` (`compareVersions`), `manager.ts`, adapter (`classifyStartError`, `MIN_CLI_VERSION`), `build.js` | `tests/versions.test.cjs`, `tests/runtime-manager.test.cjs`, `tests/sdk-protocol-guard.test.cjs`, `tests/build-patches.test.cjs` (constant found) |
| RC: The update-needed message says what to update | `versions.ts` (`installKind`, `updateHint`), `src/adapters/node/cli-version.ts` | `tests/versions.test.cjs`, `tests/cli-version.test.cjs` |
| RC: A failed check of a running CLI does not stop it | `manager.ts` (steps 4–5) | `tests/runtime-manager.test.cjs` |
| RC: An override path that does not exist is reported | `cli-launch.ts` (override check) | `tests/cli-launch.test.cjs`, `tests/cli-discovery.test.cjs` |
| RC: A start that hangs is ended | `manager.ts` (`START_TIMEOUT_MS`) | `tests/runtime-manager.test.cjs` (fake timers) |
| DL: Messages the plugin already reports are logged | `manager.ts`, `cli-version.ts`, `cli-launch.ts` | recording-log tests in the files above |

### Test plan

- **Baseline first** (tasks group 1). Confirm or add tests for "A missing CLI is reported and nothing starts", "A failed CLI start is reported and the plugin still loads", "The plugin uses the Copilot CLI's own login and configuration" (no token in the data), "The CLI path override replaces discovery", "The plugin finds the Copilot CLI" (Windows known locations), "Reconnect restarts the connection with the current settings", "The CLI is stopped when the plugin unloads" and "Chat and actions report a runtime that isn't running".
- **Fakes:** `tests/helpers/fake-runtime.cjs` gains `getStatus`/`getAuthStatus` with configurable results, a held-open start for the timeout test, and a start that rejects with the SDK's mismatch text.
- **Integration** (`tests-integration/runtime-health.test.cjs`, opt-in): start the real CLI through the real launcher and SDK adapter. `getStatus()` returns a version that `compareVersions` accepts as at least `MIN_CLI_VERSION`, with the supported protocol. `getAuthStatus()` returns a `signedIn` boolean and, when signed in, a known kind. It asserts nothing about the login or the account (ADR 0010).

## Risks / Trade-offs

- [The SDK changes its mismatch text] → the guard test fails at the update; an unknown text stays `failed`, never a wrong `incompatible`.
- [`getStatus()`/`getAuthStatus()` start the client lazily] → called only after `start()` resolved, and never on a runtime the manager dropped.
- [The install kind is guessed from the path] → a wrong guess gives a wrong update command, but the version numbers are still right; the docs link is the fallback.
- [`signed-out` keeps a CLI running that can't serve requests] → it costs one idle process, and "Check again" can use it right away (ADR 0007's retry action). Unload and Reconnect stop it as usual.
- [The 30 s timeout cuts a slow but healthy start] → 4a measured starts of 0.4–2.3 s, and the login shell is bounded at 10 s inside it.

## Migration Plan

No data migration and no setting. Rollback: revert.

## Open Questions

- **Does a running CLI see a `copilot login` done after it started?** Measured by a human on this Mac before "Check again" is built (tasks 1.3). The design works either way (Decision 7). The result decides only how often the one Reconnect happens.
- **Homebrew formula name.** `brew upgrade copilot-cli` is the formula the docs name. It isn't verified here, because this Mac's CLI is an npm install.
