# Proposal

## Why

After a start, the plugin knows only that the Copilot CLI process answered. It does not check the CLI's version or protocol (known gaps F7), and it does not know whether anybody is signed in (F8). A CLI that is too old fails later with an SDK error, and a signed-out CLI makes every chat fail with "Failed to create session". A start that hangs is never ended. An override path that does not exist is reported with the SDK's text, which names an environment variable the plugin does not read. On Windows, WinGet's portable package folder is found only through the registry `Path`.

This is runtime-connection 4b, first half (product spec, build order step 6, FR-1 "missing, outdated or signed out"). The second half, `runtime-crash-recovery`, depends on it. Together they close M0.

## What Changes

- **The CLI is checked after each start** (ADR 0006).
  - The SDK's own protocol check during the start is authoritative. A start that fails with the SDK's protocol mismatch becomes the new state `incompatible`, not `failed`. This covers both directions: a CLI that is too old, and a CLI that is newer than this plugin supports.
  - After a successful start, the plugin asks the CLI for its version. A version below the minimum the bundled SDK was built for is also `incompatible`, and the CLI is stopped. A newer CLI that speaks a supported protocol is accepted.
  - The message names the version found (read with `copilot --version` when the start failed), the version needed, and how to update for the way the CLI was installed: npm, Homebrew, WinGet, or the install docs.
- **Sign-in is checked after each start** (ADR 0007). Nobody signed in gives the new state `signed-out`. The CLI keeps running, the model catalog is not loaded, and the notice and the "Copilot CLI" section say to run `copilot login`, with a "Check again" button. "Check again" asks the running CLI again, and restarts it once when it still reports nobody.
  - When signed in, the section shows the login and the kind of authentication. With a token from the environment, it says that `GH_TOKEN` or `GITHUB_TOKEN` is used instead of `copilot login` (ADR 0017).
  - When creating a session or loading the catalog fails while `ready`, the manager asks once whether the user is still signed in.
- **`ready` gains the CLI version and the sign-in.** A failed check on a running CLI keeps `ready` and shows the failure.
- **A start that hangs is ended** after 30 s, with the CLI ended and `failed`.
- **An override path that does not exist** is reported in the plugin's own words, as `missing`.
- **WinGet's portable package folder** (`%LOCALAPPDATA%\Microsoft\WinGet\Packages\GitHub.Copilot_…\copilot.exe`) becomes a known location on Windows.
- **Port additions:** `CopilotRuntime.getStatus()` and `getAuthStatus()`, with `AuthStatus` defined in core.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-connection`:
  - MODIFIED "The plugin finds the Copilot CLI": WinGet's portable package folder.
  - MODIFIED "The plugin uses the Copilot CLI's own login and configuration": the sign-in is checked after each start.
  - MODIFIED "The Copilot CLI section shows the runtime state": the states "update needed" and "signed out", and the version and sign-in in "ready".
  - MODIFIED "Chat and actions report a runtime that isn't running": the new states and their fixes.
  - ADDED: a CLI without a signed-in user is reported as signed out; Check again re-checks the sign-in; the section shows who is signed in; a sign-in lost while running is detected; the CLI version is checked after each start; the update-needed message says what to update; a failed check of a running CLI does not stop it; an override path that does not exist is reported; a start that hangs is ended.
- `diagnostics-logging`: MODIFIED "Messages the plugin already reports are logged". The startup lines include the CLI version and the sign-in, and the new states are not logged as errors.

**Settings and log output:**
- *plugin-settings:* no new or changed settings. "Check again" is a button, not a setting.
- *diagnostics-logging:* new `runtime-connection` lines at info (version and protocol, sign-in result, the new states, "Check again"), debug (`--version` probe, WinGet package folders) and warn (start timeout with the pid; a failed check on a running CLI). No new error lines. See design.md, Log points.

**Known gaps (`docs/known-gaps.md`).** Set when applied:
- F7 → fixed.
- F8 → partly fixed: sign-in detection (runtime-connection) fixed. Passing session errors through to the chat stays open (chat-session).
- "An override path that does not exist fails with the SDK's text … `COPILOT_CLI_PATH`" → fixed.
- "A WinGet portable package is found only through the registry `Path`" → fixed.
- No new rows planned. Rows are added for anything the work finds and leaves open.

## Out of scope

- Crash detection and restart, CLI stderr in the plugin log, CLIs left behind by an earlier instance: `runtime-crash-recovery`, which depends on this change.
- Passing session errors through to the chat (F8's chat-session part): chat-session.
- In-plugin sign-in (device flow): rejected for now in ADR 0007.
- A setting for the start timeout: not planned.
- MCP server status: mcp-servers.
- The double catalog load after Reconnect from the settings tab: a later runtime-connection change.

## Impact

- **Code:**
  - core: `src/core/runtime/state.ts` (new states, texts), `src/core/runtime/versions.ts` (new: `compareVersions`, install kind and update hint), `src/core/runtime/auth.ts` (new: `AuthStatus` texts), `src/core/runtime/manager.ts` (checks in the start step, timeout, "Check again", lost sign-in), `src/core/runtime/discovery.ts` (WinGet package folder), `src/core/ports/copilot-runtime.ts` (`getStatus`, `getAuthStatus`), `src/core/ports/environment.ts` (`FileProbe.listDir`).
  - adapters: `src/adapters/sdk/copilot-runtime.ts` (the two calls, start-error classification, the minimum version), `src/adapters/node/cli-version.ts` (new: `--version` probe), `src/adapters/node/cli-launch.ts` (override check, WinGet listing), `src/adapters/node/file-probe.ts` (`listDir`).
  - UI: `src/ui/settings/runtime-section.ts` (Status texts, "Check again").
  - wiring: `src/main.ts` (notices), `build.js` (the SDK's minimum CLI version as a build-time constant).
- **Dependencies:** none added (design.md, Libraries considered).
- **Tests:** baseline tests first; core tests for versions, texts and the WinGet candidate; adapter tests with a stubbed SDK; a guard test against the SDK's protocol-mismatch text; one opt-in integration test reading `getStatus()` and `getAuthStatus()` on the real CLI.
- **Docs:** `docs/architecture.md` (states, port methods, start step), `docs/known-gaps.md`, AGENTS.md (the build-time constant next to the SDK patches pitfall).
