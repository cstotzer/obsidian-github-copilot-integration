# Spec Delta

## MODIFIED Requirements

### Requirement: A missing CLI is reported and nothing starts
When no CLI is found, the plugin SHALL show a notice reporting that the Copilot CLI was not found and how to install it, and SHALL NOT start a connection. The plugin itself SHALL still load. The runtime state SHALL be "not found" until a later start finds a CLI.

#### Scenario: No CLI installed
- **GIVEN** the override is off and no CLI exists in any searched location
- **WHEN** the plugin starts
- **THEN** a notice reports that the Copilot CLI was not found and how to install it
- **AND** no CLI process is started, and the plugin's commands and settings tab are available
- **AND** the "Copilot CLI" settings section shows that the CLI was not found

### Requirement: A failed CLI start is reported and the plugin still loads
When the CLI is found but the connection cannot be started, the plugin SHALL show a notice reporting that Copilot could not be started, with the error, SHALL NOT load the model catalog, and SHALL still finish loading. The plugin SHALL NOT keep the connection that failed; the runtime state SHALL be "failed" with the error as its reason until the next start.

#### Scenario: CLI exits during start
- **GIVEN** a CLI path is found or configured
- **WHEN** starting the connection fails with an error
- **THEN** a notice reports that Copilot could not be started, with the error
- **AND** no models are offered, and the plugin's commands and settings tab are available
- **AND** the "Copilot CLI" settings section shows that the start failed, with the error

#### Scenario: Chat after a failed start
- **GIVEN** starting the connection failed with an error
- **WHEN** the user sends a chat message
- **THEN** no session is created, and the chat reports that Copilot isn't running, with the error, and points to Reconnect

### Requirement: Reconnect restarts the connection with the current settings
When the user triggers Reconnect, the plugin SHALL cancel running chat turns and close all chat sessions, then stop the old CLI, clear the model catalog, and start the connection again with the current settings, including loading the catalog. Reconnect SHALL be available in the "Copilot CLI" settings section whether or not "Use custom CLI path" is on, and in every runtime state.

#### Scenario: Reconnect with a new path
- **GIVEN** the CLI path override is on and the user changed `cliPath`
- **WHEN** the user triggers Reconnect
- **THEN** the old CLI is stopped and the CLI at the new path is started

#### Scenario: Chat sessions close before the old CLI stops
- **GIVEN** the CLI path override is on and a chat conversation has an open session
- **WHEN** the user triggers Reconnect
- **THEN** the chat session is closed before the old CLI is stopped
- **AND** the next message in that conversation runs in a new session on the new connection

#### Scenario: Reconnect without the override
- **GIVEN** "Use custom CLI path" is off
- **WHEN** the user opens the settings tab
- **THEN** Reconnect is shown in the "Copilot CLI" section

#### Scenario: Reconnect after the CLI was not found
- **GIVEN** the CLI was not found at startup and the user has since installed it
- **WHEN** the user triggers Reconnect
- **THEN** the plugin searches again, starts the CLI it finds, and loads the model catalog

### Requirement: The CLI is stopped when the plugin unloads
When the plugin is disabled or Obsidian closes, the plugin SHALL cancel running chat turns, close the chat sessions, and then stop the CLI process it started. It SHALL wait for the stop at most a bounded time and then end the process.

#### Scenario: Disable the plugin
- **GIVEN** the plugin is connected to a CLI it started
- **WHEN** the user disables the plugin
- **THEN** the plugin tells the CLI to stop and the CLI process ends

#### Scenario: Sessions close before the CLI stops
- **GIVEN** a chat conversation has an open session
- **WHEN** the user disables the plugin
- **THEN** the session is closed before the CLI is told to stop

#### Scenario: CLI does not stop in time
- **GIVEN** the CLI does not answer the stop request
- **WHEN** the user disables the plugin
- **THEN** after the bounded wait the plugin ends the CLI process and logs a warning

## ADDED Requirements

### Requirement: Plugin load does not wait for the CLI
The plugin SHALL register its commands, views, ribbon icon and settings tab before it looks for or starts the Copilot CLI. It SHALL look for and start the CLI in the background after that.

#### Scenario: Slow CLI start
- **GIVEN** the CLI takes several seconds to start
- **WHEN** Obsidian loads the plugin
- **THEN** the plugin's commands and settings tab are available before the CLI has started
- **AND** the "Copilot CLI" settings section shows that Copilot is starting

### Requirement: Chat and actions wait while Copilot is starting
A chat message, editor action or inline edit sent while the CLI is starting SHALL wait until the start has ended, and SHALL show that Copilot is starting while it waits. Stop or Escape SHALL cancel the wait like a running turn. After a successful start the message or action SHALL run as usual.

#### Scenario: Message during startup
- **GIVEN** the CLI is still starting
- **WHEN** the user sends a chat message
- **THEN** the reply shows that Copilot is starting
- **AND** once the CLI is ready, the message is sent and the reply streams

#### Scenario: Stop while waiting
- **GIVEN** a chat message waits for the CLI to start
- **WHEN** the user clicks Stop
- **THEN** the message is not sent and the chat is ready for the next message

### Requirement: Chat and actions report a runtime that isn't running
When a chat message, editor action or inline edit cannot run because the CLI was not found, failed to start or is stopped, the plugin SHALL NOT try to create a session. It SHALL report that Copilot isn't running, with the reason, and SHALL point to Reconnect in the "Copilot CLI" settings section.

#### Scenario: Action without a CLI
- **GIVEN** the CLI was not found
- **WHEN** the user runs an editor action
- **THEN** a notice reports that Copilot isn't running because the CLI was not found, and points to Reconnect in the settings
- **AND** the note is not changed

### Requirement: Start, stop and Reconnect run one at a time
The plugin SHALL run starting, stopping and restarting the connection one after the other. A start, stop or Reconnect requested while another runs SHALL wait for it to finish. At no time SHALL the plugin run more than one CLI process it started.

#### Scenario: Reconnect during startup
- **GIVEN** the CLI is still starting after Obsidian loaded the plugin
- **WHEN** the user triggers Reconnect
- **THEN** the Reconnect waits until the start has ended, then stops that CLI and starts a new one
- **AND** at most one CLI process started by the plugin runs at any time

### Requirement: A second Reconnect joins the one already waiting
A Reconnect requested while another Reconnect has not yet begun starting the new CLI SHALL join it and SHALL end when it ends, without starting another CLI.

#### Scenario: Double click on Reconnect
- **WHEN** the user clicks Reconnect twice in quick succession
- **THEN** the old CLI is stopped once and one new CLI is started
- **AND** both clicks end when that one restart has ended

### Requirement: The Copilot CLI section shows the runtime state
The "Copilot CLI" settings section SHALL show the current runtime state: stopped, starting, ready (with the CLI path in use), not found, or failed (with the error). It SHALL update while the tab is open when the state changes.

#### Scenario: State changes while the tab is open
- **GIVEN** the settings tab is open and Copilot is starting
- **WHEN** the start ends successfully
- **THEN** the section changes from "starting" to "ready" and shows the CLI path in use, without reopening the tab

### Requirement: CLI settings apply without Reconnect
A change to "Use custom CLI path" or "Path to Copilot executable" SHALL restart the connection with the new settings 1 second after the last such change, when no chat reply and no editor action or inline edit runs. A change that leaves the CLI the plugin would start unchanged SHALL NOT restart it.

#### Scenario: New path while idle
- **GIVEN** no reply or action runs and "Use custom CLI path" is on
- **WHEN** the user types a new path into "Path to Copilot executable" and stops typing
- **THEN** about 1 second after the last keystroke the old CLI is stopped and the CLI at the new path is started, once

#### Scenario: Fix a wrong path
- **GIVEN** the CLI failed to start from a wrong override path
- **WHEN** the user corrects the path
- **THEN** the CLI at the corrected path starts without Reconnect

### Requirement: A pending restart waits for running replies and actions
When a CLI setting changes while a chat reply, editor action or inline edit runs, the plugin SHALL NOT interrupt it. The "Copilot CLI" section SHALL show that a restart is pending and offer Reconnect. The restart SHALL run as soon as no reply or action runs. Reconnect SHALL apply at once and replace the pending restart.

#### Scenario: Path change during a reply
- **GIVEN** a chat reply is streaming
- **WHEN** the user changes "Path to Copilot executable"
- **THEN** the reply keeps streaming to its end
- **AND** the "Copilot CLI" section shows that a restart is pending
- **AND** when the reply has ended, the CLI restarts with the new path

#### Scenario: Reconnect while a restart is pending
- **GIVEN** a restart is pending because a reply is streaming
- **WHEN** the user clicks Reconnect
- **THEN** the reply is stopped and the CLI restarts at once, and no second restart follows
