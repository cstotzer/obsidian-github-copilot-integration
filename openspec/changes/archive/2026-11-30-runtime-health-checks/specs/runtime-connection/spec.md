# Spec Delta

## MODIFIED Requirements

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

### Requirement: Chat and actions report a runtime that isn't running
When a chat message, editor action or inline edit cannot run because the CLI was not found, failed to start, needs an update, is not signed in, or is stopped, the plugin SHALL NOT try to create a session. It SHALL report that Copilot isn't running, with the reason, and SHALL point to the fix: Reconnect in the "Copilot CLI" settings section, updating the CLI, or `copilot login` and "Check again".

#### Scenario: Action without a CLI
- **GIVEN** the CLI was not found
- **WHEN** the user runs an editor action
- **THEN** a notice reports that Copilot isn't running because the CLI was not found, and points to Reconnect in the settings
- **AND** the note is not changed

#### Scenario: Action with a CLI that needs an update
- **GIVEN** the runtime state is "update needed"
- **WHEN** the user runs an editor action
- **THEN** a notice says that the Copilot CLI needs an update, with the version found and the version needed, and the note is not changed

## ADDED Requirements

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
