# runtime-connection Specification

## Purpose

Finds and starts the user's Copilot CLI as a separate process, keeps the connection and its model catalog, reconnects and stops it, so that chat and editor actions have a running Copilot runtime.

## Requirements

### Requirement: The plugin finds the Copilot CLI
When the CLI path override is off, the plugin SHALL search the operating system's well-known install locations for the Copilot CLI, then the `PATH`, and use the first file that exists. On Windows the `PATH` search SHALL include the user and machine `PATH` stored in the registry, which Obsidian's own process may not see.

#### Scenario: npm global install on Windows
- **GIVEN** the override is off and the CLI was installed with `npm install -g` into `%APPDATA%\npm`
- **WHEN** the plugin starts on Windows
- **THEN** the CLI in that folder is used

#### Scenario: Homebrew install on macOS
- **GIVEN** the override is off and the CLI was installed with Homebrew into `/opt/homebrew/bin`
- **WHEN** the plugin starts on macOS
- **THEN** the CLI in that folder is used

#### Scenario: CLI on the PATH on Linux
- **GIVEN** the override is off, the CLI is in none of the well-known locations, and `copilot` is on the `PATH` Obsidian was started with
- **WHEN** the plugin starts on Linux
- **THEN** the CLI found on that `PATH` is used

### Requirement: The CLI path override replaces discovery
The plugin SHALL offer two settings: `cliPathOverride` ("Use custom CLI path"; on or off; default off) and `cliPath` ("Path to Copilot executable"; a file path; default empty). When the override is on and the path is not empty after trimming, the plugin SHALL start that file without searching. When the override is on but the path is empty, the plugin SHALL search as if it were off.

#### Scenario: Override with a path
- **GIVEN** `cliPathOverride` is on and `cliPath` holds the path of an existing CLI file with leading and trailing spaces
- **WHEN** the connection starts
- **THEN** the plugin starts the file at the trimmed path and does not search the well-known locations

#### Scenario: Override with an empty path
- **GIVEN** `cliPathOverride` is on and `cliPath` is empty
- **WHEN** the connection starts
- **THEN** the plugin searches for the CLI as when the override is off

#### Scenario: Path field only while the override is on
- **WHEN** the user turns `cliPathOverride` off in the settings tab
- **THEN** the path field is hidden, and it is shown again when the override is turned on

#### Scenario: Choose the file with Browse
- **WHEN** the user picks a file with the Browse button next to the path field
- **THEN** its full path is put into `cliPath` and saved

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

### Requirement: The CLI runs as a separate process with the per-OS transport
The plugin SHALL run the Copilot CLI at the found or configured path as a separate process that it starts itself, and SHALL NOT use a runtime bundled with or downloaded by the SDK. It SHALL connect over TCP on Windows and over stdio on macOS and Linux.

#### Scenario: Windows
- **WHEN** the plugin starts the CLI on Windows
- **THEN** the CLI runs as a child process at the chosen path and the plugin connects to it over TCP

#### Scenario: macOS and Linux
- **WHEN** the plugin starts the CLI on macOS or Linux
- **THEN** the CLI runs as a child process at the chosen path and the plugin connects to it over its standard input and output

### Requirement: Windows command shims can be used as the CLI
On Windows, a CLI path ending in `.cmd` or `.bat` SHALL be started through the Windows command interpreter, so npm-installed CLI wrappers work.

#### Scenario: npm wrapper as CLI
- **GIVEN** the CLI path on Windows is `C:\Users\me\AppData\Roaming\npm\copilot.cmd`
- **WHEN** the plugin starts the CLI
- **THEN** the CLI starts through `cmd.exe` and the connection is made

### Requirement: The plugin uses the Copilot CLI's own login and configuration
The plugin SHALL authenticate as the user signed in to the Copilot CLI and SHALL NOT ask for or store GitHub credentials. Sessions SHALL get the user's Copilot CLI configuration, such as MCP servers added with `copilot mcp add`.

#### Scenario: Signed in through the terminal
- **GIVEN** the user ran `copilot login` in a terminal
- **WHEN** the plugin starts and the user sends a chat message
- **THEN** the reply comes from the signed-in user's Copilot account, and no token is stored in the plugin's data

#### Scenario: User-level MCP server
- **GIVEN** the user added an MCP server to the Copilot CLI with `copilot mcp add`
- **WHEN** a plugin session starts
- **THEN** the CLI also starts that MCP server for the plugin's session

### Requirement: The connection loads a model catalog
After the connection starts, the plugin SHALL load the list of models the user can use, leaving out models disabled by policy, and offer it to the model choices in chat and settings.

#### Scenario: Catalog loaded at start
- **GIVEN** the CLI offers the models Auto and GPT, and a third model disabled by policy
- **WHEN** the connection has started
- **THEN** the model choices list Auto and GPT only

#### Scenario: Catalog fails to load at start
- **WHEN** the connection starts but loading the models fails
- **THEN** the connection stays up, and a notice reports that the models could not be loaded, with the error, and that they can be retried in the plugin settings

#### Scenario: Empty catalog
- **WHEN** the CLI returns no usable models
- **THEN** loading the catalog counts as failed and models listed before stay as they were

### Requirement: The model catalog can be retried from the settings tab
The settings tab SHALL offer a Retry action that loads the model catalog again from the current connection. While the catalog loads, Retry SHALL show that it is loading and SHALL NOT start a second load. When loading ends, the "Model catalog" description SHALL report the result: the number of models, or that loading failed. When the tab opens with an empty catalog and a connection exists, it SHALL load the catalog in the background the same way and redraw once the models arrive.

#### Scenario: Retry after a network failure
- **GIVEN** the catalog failed to load at start
- **WHEN** the user clicks Retry in the settings tab and loading succeeds
- **THEN** the settings tab and every open chat view list the models
- **AND** the "Model catalog" description reports how many models were loaded

#### Scenario: Retry while loading
- **GIVEN** the user clicked Retry and the catalog is still loading
- **WHEN** the user looks at Retry and clicks it again
- **THEN** the button shows that the catalog is loading and is disabled
- **AND** no second load starts

#### Scenario: Retry fails
- **WHEN** the user clicks Retry and loading fails
- **THEN** a notice reports that the models could not be loaded, with the error
- **AND** the "Model catalog" description says that loading failed, and Retry can be clicked again

#### Scenario: Open the tab without models
- **GIVEN** a connection exists and the catalog is empty
- **WHEN** the user opens the settings tab
- **THEN** the catalog loads in the background and the tab redraws with the models

### Requirement: A catalog only applies to the connection it came from
A model list that arrives after the connection was replaced SHALL be discarded, and the models of the current connection SHALL stay.

#### Scenario: Reconnect while models load
- **GIVEN** loading the catalog is in progress
- **WHEN** the connection is replaced before the list arrives
- **THEN** the late list is not shown and the loading reports that the connection changed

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

### Requirement: The path field says where to find the CLI on this platform
The description of "Path to Copilot executable" SHALL give an example path and a command to find the CLI for the platform Obsidian runs on: `where copilot` on Windows, `which copilot` on macOS and Linux. On macOS it SHALL also say how to reach hidden folders such as `/opt` in the Browse dialog (⌘⇧G).

#### Scenario: Path hint on macOS
- **GIVEN** Obsidian runs on macOS and "Use custom CLI path" is on
- **WHEN** the user reads the description of "Path to Copilot executable"
- **THEN** it shows an example such as `/opt/homebrew/bin/copilot`, mentions `which copilot`, and says that ⌘⇧G in the file dialog opens a folder such as `/opt/homebrew/bin`

#### Scenario: Path hint on Windows
- **GIVEN** Obsidian runs on Windows and "Use custom CLI path" is on
- **WHEN** the user reads the description of "Path to Copilot executable"
- **THEN** it shows an example ending in `copilot.cmd` and mentions `where copilot`

#### Scenario: Path hint on Linux
- **GIVEN** Obsidian runs on Linux and "Use custom CLI path" is on
- **WHEN** the user reads the description of "Path to Copilot executable"
- **THEN** it shows an example path such as `/home/you/.local/bin/copilot` and mentions `which copilot`
- **AND** it does not mention ⌘⇧G

### Requirement: The CLI starts with the plugin's log level
The plugin SHALL start the Copilot CLI with the log level that matches "Log level" (diagnostics-logging): error as error, warn as warning, info as info, debug as debug. It SHALL read the level each time it starts the CLI, at plugin start and on Reconnect.

#### Scenario: Default level
- **GIVEN** "Log level" has never been changed
- **WHEN** the plugin starts the CLI
- **THEN** the CLI runs with log level info

#### Scenario: Warn maps to warning
- **GIVEN** "Log level" is warn
- **WHEN** the plugin starts the CLI
- **THEN** the CLI runs with log level warning

#### Scenario: Reconnect after a level change
- **GIVEN** the CLI runs with log level info and the user then set "Log level" to debug
- **WHEN** the user triggers Reconnect
- **THEN** the new CLI runs with log level debug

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
