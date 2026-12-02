# runtime-connection Specification

## Purpose

Finds and starts the user's Copilot CLI as a separate process, keeps the connection and its model catalog, reconnects and stops it, so that chat and editor actions have a running Copilot runtime.

## Requirements

### Requirement: The plugin finds the Copilot CLI
When the CLI path override is off, the plugin SHALL look for `copilot` on the `PATH` of the environment it gives the CLI, then in the operating system's well-known install locations, and use the first file that exists. On Windows that `PATH` SHALL include the user and machine `PATH` stored in the registry at the time of the start, which Obsidian's own process may not see, and the search SHALL try, in the order of `PATHEXT`, those of its file extensions that the plugin can start.

#### Scenario: npm global install on Windows
- **GIVEN** the override is off and the CLI was installed with `npm install -g` into `%APPDATA%\npm`
- **WHEN** the plugin starts on Windows
- **THEN** the CLI in that folder is used

#### Scenario: WinGet install on Windows
- **GIVEN** the override is off and the CLI was installed with WinGet into `%LOCALAPPDATA%\GitHubCopilotCLI\`
- **WHEN** the plugin starts on Windows
- **THEN** `copilot.exe` in that folder is used

#### Scenario: WinGet portable package on Windows
- **GIVEN** the override is off, the CLI was installed with WinGet as a portable package into `%LOCALAPPDATA%\Microsoft\WinGet\Packages\`, and its folder is not on `PATH`
- **WHEN** the plugin starts on Windows
- **THEN** `copilot.exe` in that package folder is used, and with several such folders the most recently changed one

#### Scenario: Installed while Obsidian runs on Windows
- **GIVEN** Obsidian is running and the user then installs the CLI with an installer that adds its folder to the user `PATH` in the registry
- **WHEN** the user triggers Reconnect on Windows
- **THEN** the CLI in that folder is found and started without restarting Obsidian

#### Scenario: Homebrew install on macOS
- **GIVEN** the override is off and the CLI was installed with Homebrew into `/opt/homebrew/bin`
- **WHEN** the plugin starts on macOS
- **THEN** the CLI in that folder is used

#### Scenario: CLI only on the shell PATH on macOS
- **GIVEN** the override is off, the CLI is in a folder that only the user's shell profile adds to `PATH`, and Obsidian was started from the Dock
- **WHEN** the plugin starts on macOS
- **THEN** the CLI in that folder is used

#### Scenario: CLI on the PATH on Linux
- **GIVEN** the override is off and `copilot` is on the `PATH` of the user's login shell
- **WHEN** the plugin starts on Linux
- **THEN** the CLI found on that `PATH` is used

#### Scenario: User-local install on Linux
- **GIVEN** the override is off, the CLI is in `~/.local/bin`, and no shell `PATH` contains it
- **WHEN** the plugin starts on Linux
- **THEN** the CLI in `~/.local/bin` is used

### Requirement: The CLI path override replaces discovery
The plugin SHALL offer two settings: `cliPathOverride` ("Use custom CLI path"; on or off; default off) and `cliPath` ("Path to Copilot executable"; a file path; default empty). When the override is on and the path is not empty after trimming, the plugin SHALL start that file without searching, or the native CLI binary installed beside it when that file is an npm loader or command shim. When the override is on but the path is empty, the plugin SHALL search as if it were off.

#### Scenario: Override with a path
- **GIVEN** `cliPathOverride` is on and `cliPath` holds the path of an existing CLI file with leading and trailing spaces
- **WHEN** the connection starts
- **THEN** the plugin starts the file at the trimmed path and does not search the well-known locations

#### Scenario: Override with an empty path
- **GIVEN** `cliPathOverride` is on and `cliPath` is empty
- **WHEN** the connection starts
- **THEN** the plugin searches for the CLI as when the override is off

#### Scenario: Override pointing at an npm shim
- **GIVEN** `cliPathOverride` is on and `cliPath` is an npm-installed CLI shim whose package has the native CLI binary installed
- **WHEN** the connection starts
- **THEN** the plugin starts the native binary of that installation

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
On Windows, when the CLI path is a `.cmd` or `.bat` shim, the plugin SHALL start the native CLI binary installed beside it if there is one. Otherwise it SHALL start the shim through the Windows command interpreter, and every argument SHALL reach the CLI unchanged, including arguments with spaces.

#### Scenario: npm wrapper as CLI
- **GIVEN** the CLI path on Windows is `C:\Users\me\AppData\Roaming\npm\copilot.cmd` and the npm package's native `copilot.exe` is installed
- **WHEN** the plugin starts the CLI
- **THEN** the native `copilot.exe` of that installation is started and the connection is made

#### Scenario: Shim without a native binary
- **GIVEN** the CLI path on Windows is a `.cmd` shim in a folder whose path contains spaces and parentheses, and no native binary is installed beside it
- **WHEN** the plugin starts the CLI with an argument that contains a space
- **THEN** the CLI starts through `cmd.exe`, receives that argument unchanged, and the connection is made

### Requirement: The plugin uses the Copilot CLI's own login and configuration
The plugin SHALL authenticate as the user signed in to the Copilot CLI and SHALL NOT ask for or store GitHub credentials. Sessions SHALL get the user's Copilot CLI configuration, such as MCP servers added with `copilot mcp add`. After each start the plugin SHALL ask the CLI whether a user is signed in, and how.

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
- **THEN** it shows an example ending in `copilot.exe` and mentions `where copilot`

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
When a chat message, editor action or inline edit cannot run because the CLI was not found, failed to start, needs an update, is not signed in, stopped unexpectedly and will not restart, or is stopped, the plugin SHALL NOT try to create a session. It SHALL report that Copilot isn't running, with the reason, and SHALL point to the fix: Reconnect in the "Copilot CLI" settings section, updating the CLI, or `copilot login` and "Check again".

#### Scenario: Action without a CLI
- **GIVEN** the CLI was not found
- **WHEN** the user runs an editor action
- **THEN** a notice reports that Copilot isn't running because the CLI was not found, and points to Reconnect in the settings
- **AND** the note is not changed

#### Scenario: Action with a CLI that needs an update
- **GIVEN** the runtime state is "update needed"
- **WHEN** the user runs an editor action
- **THEN** a notice says that the Copilot CLI needs an update, with the version found and the version needed, and the note is not changed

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
The "Copilot CLI" settings section SHALL show the current runtime state: stopped, starting, ready (with the CLI path in use, the CLI version, and who is signed in and how), not found, failed (with the error), update needed (with the CLI version found, the version needed and how to update), or signed out (with the `copilot login` hint and "Check again"). It SHALL update while the tab is open when the state changes.

#### Scenario: State changes while the tab is open
- **GIVEN** the settings tab is open and Copilot is starting
- **WHEN** the start ends successfully
- **THEN** the section changes from "starting" to "ready" and shows the CLI path in use, without reopening the tab

#### Scenario: Ready with version and sign-in
- **GIVEN** the CLI started and a user is signed in through `copilot login`
- **WHEN** the user opens the "Copilot CLI" section
- **THEN** it shows the CLI path in use, the CLI version, the login and that `copilot login` is used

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

### Requirement: The CLI gets the user's login-shell environment on macOS and Linux
On macOS and Linux, while "Use login shell environment" is on, the plugin SHALL start the CLI with the environment the user's login shell sets up. It SHALL read that environment in the background at each start and SHALL NOT change Obsidian's own environment.

#### Scenario: Node from a version manager on macOS
- **GIVEN** the user's shell profile puts a Node version manager's folder on `PATH` and sets `COPILOT_HOME`, and Obsidian was started from the Dock
- **WHEN** the plugin starts the CLI on macOS
- **THEN** the CLI's `PATH` contains that folder and the CLI gets the user's `COPILOT_HOME`

#### Scenario: Obsidian's environment stays as it is
- **WHEN** the plugin has read the login-shell environment
- **THEN** Obsidian's own environment variables are unchanged

### Requirement: The CLI gets the current registry PATH on Windows
On Windows, the plugin SHALL start the CLI with Obsidian's environment, with `Path` rebuilt at each start from the machine and user `Path` in the registry, with their variables expanded, followed by entries that only Obsidian's own `Path` has.

#### Scenario: Folder added to the user PATH after Obsidian started
- **GIVEN** a folder was added to the user `Path` in the registry after Obsidian started
- **WHEN** the plugin starts the CLI on Windows
- **THEN** the CLI's `Path` contains that folder, and `PATHEXT`, `TEMP` and `USERPROFILE` are set

### Requirement: Obsidian's own runtime controls are not passed to the CLI
The plugin SHALL pass every variable of the resolved environment to the CLI, except the variables that control Electron, Chromium or Node.js in Obsidian's process and the plugin's own marker variable.

#### Scenario: Electron variable in Obsidian's environment
- **GIVEN** Obsidian's environment holds `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS`, and the user's environment holds `JAVA_HOME`
- **WHEN** the plugin starts the CLI
- **THEN** the CLI's environment has `JAVA_HOME` and has neither `ELECTRON_RUN_AS_NODE` nor `NODE_OPTIONS`

### Requirement: GitHub tokens in the environment reach the CLI
`GH_TOKEN` and `GITHUB_TOKEN` from the resolved environment SHALL reach the CLI as in a terminal. The plugin SHALL NOT store them.

#### Scenario: Token in the shell profile
- **GIVEN** the user's shell profile exports `GH_TOKEN`
- **WHEN** the plugin starts the CLI
- **THEN** the CLI's environment has `GH_TOKEN` with its value, and the value is in neither the plugin's data nor its log

### Requirement: A failed environment lookup falls back and says so
When reading the login-shell environment fails or takes longer than 10 seconds, or reading the Windows registry fails, the plugin SHALL stop that lookup and start the CLI with Obsidian's environment, with the known CLI install folders first on `PATH`. The "Copilot CLI" section SHALL say that this fallback was used and why.

#### Scenario: Slow shell profile
- **GIVEN** the user's shell profile takes longer than 10 seconds
- **WHEN** the plugin starts the CLI
- **THEN** the lookup is stopped after 10 seconds and the CLI starts with the fallback environment
- **AND** the "Copilot CLI" section says that the shell environment could not be read because it took too long

### Requirement: The environment is read again at each start
The plugin SHALL read the environment once for each CLI start, including the start after Reconnect and after a settings restart, and SHALL use it for that start only.

#### Scenario: Shell profile changed
- **GIVEN** the user added a folder to `PATH` in their shell profile after the CLI started
- **WHEN** the user triggers Reconnect
- **THEN** the new CLI's `PATH` contains that folder

### Requirement: The CLI environment can be extended in the settings
The "Copilot CLI" section SHALL offer: "Use login shell environment" (`useLoginShellEnvironment`; on or off; default on; shown on macOS and Linux only); "Extra PATH entries" (`extraPathEntries`; one folder per line; default empty; put first on `PATH`); and "Environment variables" (`KEY=value` lines; default empty; applied last, over the resolved values). A change to any of them SHALL apply like a change to the CLI path, without Reconnect.

#### Scenario: Turn the login shell off
- **GIVEN** no reply or action runs on macOS
- **WHEN** the user turns "Use login shell environment" off
- **THEN** about 1 second later the CLI restarts with Obsidian's environment and the known install folders first on `PATH`

#### Scenario: Add a variable
- **GIVEN** no reply or action runs
- **WHEN** the user adds the line `HTTPS_PROXY=http://proxy.example:8080` to "Environment variables"
- **THEN** the CLI restarts and its `HTTPS_PROXY` is `http://proxy.example:8080`

#### Scenario: Malformed line
- **WHEN** a line of "Environment variables" has no `=` or an invalid name
- **THEN** that line is ignored, and the setting's description names the ignored line by its number

#### Scenario: Setting on Windows
- **GIVEN** Obsidian runs on Windows
- **WHEN** the user opens the "Copilot CLI" section
- **THEN** "Use login shell environment" is not shown, and "Extra PATH entries" and "Environment variables" are

### Requirement: Environment values never reach the log or the plugin data
The plugin SHALL NOT write the value of any variable passed to the CLI to the log, and SHALL NOT store the values of "Environment variables" in the plugin's data file. The log MAY name the variables.

#### Scenario: Variable with a secret value
- **GIVEN** "Environment variables" holds `MY_API_KEY=s3cr3t-value`
- **WHEN** the plugin starts the CLI at log level debug
- **THEN** the log names `MY_API_KEY` and does not contain `s3cr3t-value`
- **AND** the plugin's data file does not contain `s3cr3t-value`

### Requirement: The native CLI binary is preferred over a loader or shim
When the CLI found or configured is the npm package's loader script or a Windows command or PowerShell shim, the plugin SHALL start the native CLI binary of the same installation for this operating system and processor, when it is installed. Otherwise it SHALL use the file found.

#### Scenario: npm install on macOS
- **GIVEN** `copilot` on the `PATH` is a link to the npm package's loader script, and the package's native binary for macOS on this processor is installed
- **WHEN** the plugin starts the CLI on macOS
- **THEN** it starts the native binary and does not need Node.js on `PATH`

### Requirement: A loader script without a native binary is reported
When the CLI path the plugin would start is itself a JavaScript file and no native binary is installed beside it, the plugin SHALL NOT start it. The runtime state SHALL be "failed", with a reason that says to install the CLI's native binary or point the override at it.

#### Scenario: Override at the loader script
- **GIVEN** `cliPath` points at the npm loader script and no native binary is installed beside it
- **WHEN** the connection starts
- **THEN** no process is started, and the "Copilot CLI" section shows that the start failed because a JavaScript loader can't be started from Obsidian

### Requirement: Sandboxed Obsidian is named when no CLI is found
When no CLI is found and Obsidian runs as a Flatpak or Snap, the not-found notice and the "Copilot CLI" section SHALL say that Copilot Agents does not support sandboxed Obsidian installs in this version.

#### Scenario: Flatpak on Linux
- **GIVEN** Obsidian runs as a Flatpak on Linux and no CLI is found
- **WHEN** the plugin starts
- **THEN** the not-found notice says that sandboxed Obsidian installs such as Flatpak and Snap are not supported in this version

### Requirement: A CLI without a signed-in user is reported as signed out
When the CLI reports after a start that nobody is signed in, the runtime state SHALL be "signed out". The CLI SHALL keep running, and the model catalog SHALL NOT be loaded. The notice and the "Copilot CLI" section SHALL tell the user to run `copilot login` in a terminal, and the section SHALL offer "Check again".

#### Scenario: Not signed in
- **GIVEN** nobody is signed in to the Copilot CLI
- **WHEN** the plugin starts
- **THEN** the runtime state is "signed out", no models are loaded, and a notice tells the user to run `copilot login` in a terminal
- **AND** the "Copilot CLI" section shows the same hint with a "Check again" button

#### Scenario: Chat while signed out
- **GIVEN** the runtime state is "signed out"
- **WHEN** the user sends a chat message or runs an editor action
- **THEN** no session is created, and the reply or notice says that Copilot isn't signed in and to run `copilot login`

### Requirement: Check again re-checks the sign-in
"Check again" SHALL ask the CLI again whether a user is signed in, and SHALL restart the CLI once when the running CLI still reports nobody, so that a sign-in made after the CLI started is seen. When a user is signed in, the runtime state SHALL become "ready" and the model catalog SHALL load.

#### Scenario: Check again after signing in
- **GIVEN** the runtime state is "signed out" and the user then ran `copilot login` in a terminal
- **WHEN** the user clicks "Check again"
- **THEN** the runtime state becomes "ready", the section shows who is signed in, and the model catalog loads

#### Scenario: Check again while still signed out
- **GIVEN** the runtime state is "signed out" and nobody has signed in since
- **WHEN** the user clicks "Check again"
- **THEN** the state stays "signed out" and the section says that nobody is signed in yet

### Requirement: The Copilot CLI section shows who is signed in
When the connection is ready, the "Copilot CLI" section SHALL show the signed-in login and the kind of authentication the CLI uses. When that is a token from the environment, it SHALL say that `GH_TOKEN` or `GITHUB_TOKEN` is used instead of `copilot login`.

#### Scenario: Token from the environment
- **GIVEN** the user's environment holds `GH_TOKEN` and the CLI uses it
- **WHEN** the connection is ready
- **THEN** the "Copilot CLI" section names the signed-in login and says that the token from the environment is used instead of `copilot login`

### Requirement: A sign-in lost while running is detected
When creating a chat session or loading the model catalog fails while the runtime state is "ready", the plugin SHALL ask the CLI once whether a user is still signed in, and SHALL set the runtime state to "signed out" when nobody is.

#### Scenario: Signed out while running
- **GIVEN** the runtime state is "ready"
- **WHEN** creating a chat session fails, and the CLI then reports that nobody is signed in
- **THEN** the runtime state becomes "signed out", and the chat reports that Copilot isn't signed in

### Requirement: The CLI version is checked after each start
After each start the plugin SHALL check that the CLI speaks a protocol version the plugin supports and that its version is at least the minimum the plugin needs. A newer CLI that speaks a supported protocol SHALL be accepted. When the check fails, the plugin SHALL stop that CLI and set the runtime state to "update needed".

#### Scenario: CLI older than the minimum
- **GIVEN** the installed CLI is older than the minimum version the plugin needs
- **WHEN** the plugin starts the CLI
- **THEN** the CLI is stopped and the runtime state is "update needed"

#### Scenario: CLI with a protocol the plugin does not speak
- **GIVEN** the installed CLI uses an older protocol than the plugin supports
- **WHEN** the plugin starts the CLI
- **THEN** the runtime state is "update needed"

#### Scenario: Newer compatible CLI
- **GIVEN** the installed CLI is newer than the minimum and speaks a supported protocol
- **WHEN** the plugin starts the CLI
- **THEN** the runtime state is "ready" and the section shows the CLI version

### Requirement: The update-needed message says what to update
In the "update needed" state, the notice and the "Copilot CLI" section SHALL name the CLI version found, or say that it is unknown, and the version needed. When the CLI is too old, they SHALL say how to update it for the way it was installed. When the CLI is newer than the plugin supports, they SHALL say that Copilot Agents needs an update.

#### Scenario: Update hint for an npm install
- **GIVEN** the CLI was installed with npm and is older than the minimum
- **WHEN** the plugin starts the CLI
- **THEN** the notice names the version found, the version needed and the npm command that updates the CLI

#### Scenario: Version unknown
- **GIVEN** the CLI's protocol is not supported and its version can't be read
- **WHEN** the plugin starts the CLI
- **THEN** the notice says that the CLI version is unknown and names the version needed

#### Scenario: CLI newer than the plugin supports
- **GIVEN** the installed CLI uses a newer protocol than the plugin supports
- **WHEN** the plugin starts the CLI
- **THEN** the notice says that Copilot Agents needs an update to work with this CLI version

### Requirement: A failed check of a running CLI does not stop it
When asking a running CLI for its version or its sign-in fails, the plugin SHALL keep the runtime state "ready" and show in the "Copilot CLI" section that the check could not be done, with the error.

#### Scenario: Sign-in check fails
- **GIVEN** the CLI started and its version is fine
- **WHEN** asking it who is signed in fails with an error
- **THEN** the runtime state is "ready" and the section says that the sign-in could not be checked, with the error

### Requirement: An override path that does not exist is reported
When "Use custom CLI path" is on and the path set in "Path to Copilot executable" does not exist, the plugin SHALL NOT start anything. The runtime state SHALL be "not found", and the notice and the "Copilot CLI" section SHALL say in the plugin's own words that this path does not exist, naming it.

#### Scenario: Override path that does not exist
- **GIVEN** `cliPathOverride` is on and `cliPath` names a file that does not exist
- **WHEN** the connection starts
- **THEN** no process is started, and the notice and the "Copilot CLI" section say that the path set in "Path to Copilot executable" does not exist, with the path
- **AND** neither mentions an environment variable the plugin does not read

### Requirement: A start that hangs is ended
A start that has not finished within a bounded time, including the version and sign-in checks, SHALL be ended: the plugin SHALL end the CLI process and set the runtime state to "failed", with a reason that says Copilot did not start in time.

#### Scenario: Start that hangs
- **GIVEN** the CLI process starts but never answers
- **WHEN** the bounded start time has passed
- **THEN** the CLI process is ended, the runtime state is "failed", and the reason says that Copilot did not start in time
- **AND** chat messages that waited for the start report that Copilot isn't running, with that reason

### Requirement: The Copilot CLI section shows a crash
When the CLI stopped unexpectedly, the "Copilot CLI" section SHALL say so, with how the CLI ended and the last lines of its error output. It SHALL say when the next restart runs, or, when no restart follows, point to Reconnect. It SHALL update while the tab is open.

#### Scenario: CLI stopped unexpectedly
- **GIVEN** the settings tab is open and the CLI exits on its own
- **WHEN** the section updates
- **THEN** it says that Copilot stopped unexpectedly, shows the last lines of the CLI's error output, and when the next restart runs

### Requirement: A CLI that exits on its own is detected
When the CLI process exits while the plugin did not ask it to stop, the plugin SHALL notice it, SHALL set the runtime state to "stopped unexpectedly", and SHALL log it as an error with how the CLI ended and its last error output. An exit during a start SHALL count as a failed start, not as a crash.

#### Scenario: CLI killed from outside
- **GIVEN** the runtime state is "ready"
- **WHEN** the CLI process is killed from outside the plugin
- **THEN** the runtime state becomes "stopped unexpectedly" and the log has an error with the exit and the last lines of the CLI's error output

### Requirement: Running replies and actions end when the CLI stops unexpectedly
When the CLI stops unexpectedly, running chat replies and editor actions SHALL end at once with the message "Copilot stopped unexpectedly". The plugin SHALL NOT send them again by itself.

#### Scenario: Reply running during a crash
- **GIVEN** a chat reply is streaming
- **WHEN** the CLI process exits on its own
- **THEN** the reply ends with "Copilot stopped unexpectedly", keeps the text it had, and is not sent again

### Requirement: Copilot restarts after a crash, within limits
After the CLI stops unexpectedly, the plugin SHALL start it again by itself, a limited number of times within a time window and after increasing waits. When the limit is reached, the runtime state SHALL stay "stopped unexpectedly" and the "Copilot CLI" section SHALL point to Reconnect. Reconnect, and a CLI that runs without a crash for the length of the window, SHALL reset the count. A message sent while a restart is waiting SHALL wait for it, as during a start.

#### Scenario: One crash
- **GIVEN** the runtime state is "ready"
- **WHEN** the CLI exits on its own once
- **THEN** the plugin starts it again after a short wait, and the runtime state becomes "ready"

#### Scenario: Repeated crashes
- **GIVEN** the CLI has crashed and been restarted the maximum number of times within the window
- **WHEN** it crashes again
- **THEN** no restart follows, the runtime state stays "stopped unexpectedly", and the section points to Reconnect

### Requirement: The CLI's error output reaches the plugin log
The plugin SHALL write each line the CLI prints on its error output to the plugin log at level debug, with the log's redaction applied. It SHALL keep the most recent lines of each CLI process, and SHALL include them in the error logged when the CLI stops unexpectedly.

#### Scenario: CLI error output at level debug
- **GIVEN** "Log level" is debug
- **WHEN** the CLI prints a line on its error output
- **THEN** the plugin log has that line from `runtime-connection`, with secrets masked

### Requirement: A CLI left behind by an earlier instance is ended
The plugin SHALL keep a record of the CLI processes it starts, outside the vault. Before the first start after the plugin loads, it SHALL end every recorded CLI process that still runs and that it can show to be the one it started, because an earlier instance that Obsidian did not let finish unloading may have left it running.

#### Scenario: CLI left running by a reload
- **GIVEN** a reload of Obsidian left the plugin's previous CLI process running
- **WHEN** the plugin loads and starts its CLI
- **THEN** the previous CLI process is ended before the new one starts, and the log says which process was ended

### Requirement: A process that is not shown to be the plugin's CLI is never ended
The plugin SHALL end a recorded process only when the process with that id has the name of the CLI the plugin started and was started at the recorded time. Otherwise it SHALL leave the process running and only log it.

#### Scenario: Process id reused by another program
- **GIVEN** the record names a process id that now belongs to another program
- **WHEN** the plugin loads and starts its CLI
- **THEN** that process keeps running, and the log has a warning that names the process id and why it was not ended
