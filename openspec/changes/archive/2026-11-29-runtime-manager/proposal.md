# Proposal

## Why

The Copilot CLI's lifecycle lives in `src/main.ts`, and chat, actions and the settings tab reach into `copilotClient` directly. Plugin load waits for discovery, the CLI start and the model list before any command exists (F6). Nothing serializes start and stop, so a double Reconnect can start two CLIs (F13). A client that failed to start is kept, so chat and actions fail later with a session error. Reconnect is hidden unless "Use custom CLI path" is on (F9), and a changed CLI path applies only after Reconnect (plugin-settings row). This is step 6 of the build order: runtime-connection 4a, first half. It extracts the runtime manager that 4b (version, sign-in, crash) and the second half of 4a (`cli-environment-and-discovery`) build on.

## What Changes

- **A `CopilotRuntime` port and a runtime manager in core.**
  - The SDK client moves behind a port in `src/core/ports/`, with an adapter in `src/adapters/sdk/`.
  - A runtime manager in `src/core/runtime/` owns the lifecycle and one visible state: `stopped`, `starting`, `ready`, `missing` (no CLI found) or `failed` (start error, with the reason). 4b adds `incompatible`, `signed-out` and `crashed` without changing these.
  - `main.ts`, chat, editor actions and the settings tab use the manager and no longer touch `CopilotClient`.
- **Start, stop and Reconnect run one at a time.** A Reconnect while another is still waiting or stopping joins it instead of starting a second CLI. Unload closes chat sessions first, then stops the CLI and waits for it a bounded time.
- **Plugin load does not wait for the CLI.** Commands, views and the settings tab register first. The CLI starts in the background.
- **Chat and actions wait while Copilot is starting.** A message or action sent during the start waits for it and shows that Copilot is starting. Stop and Escape cancel the wait. When the start ends without a running CLI, chat and actions say that Copilot isn't running, give the reason and point to Reconnect.
- **A failed start keeps no client.** The `failed` state holds the error.
- **The "Copilot CLI" settings section shows the runtime state and its reason.** Reconnect is always visible, not only while "Use custom CLI path" is on. The section updates when the state changes.
- **CLI settings apply without Reconnect.** A change to "Use custom CLI path" or "Path to Copilot executable" restarts the CLI 1 s after the last change, but only while no chat reply or editor action runs. Otherwise the section shows that a restart is pending, and the restart runs as soon as nothing runs. A running reply is never interrupted. Reconnect still applies at once, and still stops running replies as today.
- **New log points** under source `runtime-connection` (design.md, Log points): state changes with reason and duration, deferred restarts, lock waits and joined Reconnects, the bounded stop on unload.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-connection`:
  - MODIFIED "A missing CLI is reported and nothing starts": the plugin loads first, and the state is shown.
  - MODIFIED "A failed CLI start is reported and the plugin still loads": no client is kept, and the state holds the reason.
  - MODIFIED "Reconnect restarts the connection with the current settings": Reconnect is always available.
  - MODIFIED "The CLI is stopped when the plugin unloads": sessions close first, and the wait is bounded.
  - ADDED: plugin load does not wait for the CLI; chat and actions wait while it starts; chat and actions report a runtime that isn't running; start, stop and Reconnect run one at a time; a second Reconnect joins the first; the section shows the runtime state; CLI settings apply without Reconnect; a pending restart waits for running replies and actions.
- `plugin-settings`:
  - MODIFIED "The settings tab has one section per capability, in a fixed order": "Copilot CLI" also holds the runtime status.
  - MODIFIED "Buttons in the settings tab follow one style rule": Reconnect is the call to action whether or not the override is on.

**Settings and log output:**
- *plugin-settings:* no new or renamed settings. `cliPathOverride` and `cliPath` keep their names and defaults, and now apply without Reconnect. `settingsVersion` stays 2.
- *diagnostics-logging:* new `runtime-connection` lines at info (state changes, deferred restarts), debug (lock waits, joined Reconnects, the stop wait on unload), warn (stop timed out on unload) and error (failed start). Existing lines keep their text and level. The discovery lines change in `cli-environment-and-discovery`.

**Known gaps (`docs/known-gaps.md`).** This change sets the rows below to `in progress (runtime-manager)` now, and to the status shown when it is applied:
- F6 → partly fixed: plugin load no longer waits. Still open: the 8 s PowerShell lookup (removed by `cli-environment-and-discovery`) and a runtime status inside the chat view (chat-session).
- F9 → partly fixed: Reconnect is always visible. Still open: crash detection and restart (4b).
- F13 → fixed.
- "After a failed CLI start the plugin keeps the client" → fixed.
- plugin-settings row "open: CLI path applied without Reconnect" → fixed for the CLI path settings. `cli-environment-and-discovery` adds the environment settings to the same rule.
- New row: Obsidian does not await `onunload()`. When Obsidian quits, the bounded stop can be cut off before the CLI has ended (design.md, Unload). Open; it needs 4b's crash and orphan handling.

## Out of scope

- The CLI environment, discovery order, native binary first, and quoting of `.cmd` shims: `cli-environment-and-discovery`, which depends on this change.
- Version and protocol check, sign-in state, which authentication is active, crash detection and restart, CLI stderr in the log: runtime-connection 4b.
- A runtime status inside the chat view (beyond the message when a send can't run): chat-session.
- Reconnect cancelling running editor actions: editor-actions (its own known-gaps row).
- Moving `turnRunner.ts` and the session port (`CopilotSession`, `TurnEvent`): chat-session. This change keeps the SDK session type as a type parameter (design.md).

## Impact

- **Code:** new `src/core/ports/copilot-runtime.ts`, `src/core/runtime/` (state, manager, queue, restart policy), `src/adapters/sdk/copilot-runtime.ts`, and `src/adapters/node/cli-launch.ts`, which takes today's discovery and environment unchanged. Changed: `src/main.ts`, `src/chatSession.ts`, `src/chatView.ts`, `src/ui/settings/runtime-section.ts`, `src/ui/settings/context.ts`.
- **Lint:** `src/adapters/sdk/` is the first SDK adapter. `eslint.config.mjs` already covers `src/adapters/**`.
- **Tests:** baseline tests first, then manager, queue and restart tests against fakes.
- **Docs:** `docs/architecture.md` (runtime model, ports table: `CopilotRuntime` built, the module row), `docs/known-gaps.md`.
- **Dependencies:** none added. The lock is a small queue in core (design.md).
