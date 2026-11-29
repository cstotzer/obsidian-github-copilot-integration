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

## ADDED Requirements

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
