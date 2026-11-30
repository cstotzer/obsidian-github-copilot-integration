# diagnostics-logging Specification

## Purpose

Gives the whole plugin one diagnostic log: lines with time, level and source, filtered by a level the user sets, with tokens and credentials removed, written to a rotating file outside the vault and mirrored to the developer console for errors and warnings.

## Requirements

### Requirement: Every log line has a time, a level and a source
Every line the plugin logs SHALL show the local time with its UTC offset, the level (error, warn, info or debug), and the source that logged it. The source is the capability or module that logged it, for example `runtime-connection`. A message that spans several lines SHALL stay within one log entry.

#### Scenario: The CLI is found
- **GIVEN** the log level is info
- **WHEN** the plugin finds the Copilot CLI at a well-known location
- **THEN** the log file gets one line with the current time, the level info, the source `runtime-connection` and the found path

#### Scenario: A message with an error
- **WHEN** creating a chat session fails with an error whose message has two lines
- **THEN** the log has one entry at level error with the source `chat-session`, the message and both lines of the error

### Requirement: The log level filters what is logged
The plugin SHALL offer the setting "Log level" (`logLevel`; error, warn, info or debug; default info). It SHALL log a message only when its level is at or above the setting, in the order error > warn > info > debug. A stored value that is not one of the four SHALL fall back to info.

#### Scenario: Default level
- **GIVEN** "Log level" has never been changed
- **WHEN** the plugin logs one message at each level
- **THEN** the log has the error, warn and info messages and not the debug message

#### Scenario: Level error
- **GIVEN** "Log level" is error
- **WHEN** the model catalog loads and the plugin logs the number of models at level info
- **THEN** that message is not in the log

#### Scenario: Invalid stored level
- **GIVEN** the saved data has `logLevel` set to `"verbose"`
- **WHEN** the plugin loads
- **THEN** "Log level" is info

### Requirement: A level change applies at once
When the user changes "Log level", the plugin SHALL filter by the new level from the next message on, without restarting Obsidian or the plugin.

#### Scenario: Raise the level to debug
- **GIVEN** "Log level" is info
- **WHEN** the user picks debug in the settings tab and the plugin then logs a debug message
- **THEN** that debug message is in the log, and Obsidian was not restarted

### Requirement: A level change reaches the Copilot CLI at its next start
A change of "Log level" SHALL NOT restart a running Copilot CLI. The CLI SHALL use the new level from its next start, after Reconnect or the next start of Obsidian. The setting's description SHALL say so.

#### Scenario: Change the level while the CLI runs
- **GIVEN** the Copilot CLI runs with level info and a chat reply is streaming
- **WHEN** the user sets "Log level" to debug
- **THEN** the reply keeps streaming and the CLI keeps running with level info
- **AND** after the next Reconnect or start of Obsidian the CLI runs with level debug

#### Scenario: Description of the setting
- **WHEN** the user reads the description of "Log level"
- **THEN** it says that the plugin uses the new level at once and the Copilot CLI from its next start

### Requirement: Tokens and credentials never reach the log
Before any line reaches the log file or the developer console, the plugin SHALL replace with a placeholder: GitHub tokens, `Authorization` header and Bearer values, the values of keys and environment variables whose names mark them as secrets (such as token, secret, password or API key), the values of MCP server headers, and passwords in URLs. The rest of the line SHALL stay readable.

#### Scenario: A GitHub token in a message
- **WHEN** the plugin logs an error whose text contains a GitHub personal access token
- **THEN** neither the log file nor the developer console contains the token
- **AND** the line shows a placeholder in its place and the rest of the error text

#### Scenario: An environment with a secret
- **WHEN** the plugin logs details that hold an environment with `GITHUB_TOKEN` and `PATH`
- **THEN** the log shows the value of `PATH` and a placeholder instead of the value of `GITHUB_TOKEN`

#### Scenario: MCP server headers
- **WHEN** the plugin logs details of an MCP server whose headers hold `X-Custom-Auth: abc123`
- **THEN** the log shows the header name and a placeholder instead of `abc123`

#### Scenario: A Bearer value
- **WHEN** the plugin logs a message that contains `Authorization: Bearer eyJhbGciOi…`
- **THEN** the log shows `Authorization:` followed by a placeholder

### Requirement: The log file is outside the vault by default, one per vault
While "Log-file path" is empty, the plugin SHALL write the log to a file in the operating system's log folder, outside the vault. The file name SHALL start with the vault's name, followed by a short id derived from the vault's location, so two vaults with the same name in different folders get different files. The same vault SHALL keep its file across restarts. Characters the file system does not allow in a file name SHALL be replaced. The plugin SHALL create the folder when it does not exist.

#### Scenario: Default path on macOS
- **GIVEN** the vault is named `Notes` and "Log-file path" is empty
- **WHEN** the plugin starts on macOS
- **THEN** it writes the log to `~/Library/Logs/copilot-agents/Notes-<id>.log`, where `<id>` is the vault's short id

#### Scenario: Default path on Windows
- **GIVEN** the vault is named `Notes` and "Log-file path" is empty
- **WHEN** the plugin starts on Windows
- **THEN** it writes the log to `%LOCALAPPDATA%\copilot-agents\logs\Notes-<id>.log`, where `<id>` is the vault's short id

#### Scenario: Default path on Linux
- **GIVEN** the vault is named `Notes`, "Log-file path" is empty and `XDG_STATE_HOME` is not set
- **WHEN** the plugin starts on Linux
- **THEN** it writes the log to `~/.local/state/copilot-agents/logs/Notes-<id>.log`, where `<id>` is the vault's short id

#### Scenario: Two vaults with the same name
- **GIVEN** two vaults are both named `Notes`, in different folders, and both have "Log-file path" empty
- **WHEN** both are open in Obsidian at the same time
- **THEN** each writes to its own log file, both names start with `Notes`, and no line of one vault is in the other's file

#### Scenario: The same vault after a restart
- **GIVEN** a vault wrote its log to the default file
- **WHEN** Obsidian restarts and opens the same vault from the same folder
- **THEN** the plugin continues in the same file

#### Scenario: The vault folder was moved
- **GIVEN** a vault wrote its log to the default file
- **WHEN** the vault folder is moved or renamed and Obsidian opens it there
- **THEN** the plugin writes to a new default file, and the old file stays where it was

#### Scenario: Vault name with characters a file name cannot hold
- **GIVEN** the vault is named `Work: 2026/Q4`
- **WHEN** the plugin starts with "Log-file path" empty
- **THEN** the log file is in the default folder, its name contains no `:` or `/`, and nothing is written into the vault

### Requirement: The user can set the log-file path
The plugin SHALL offer the setting "Log-file path" (`logFilePath`; an absolute file path, or empty; default empty). Empty means the default path, which the field SHALL show as its placeholder. When the path changes, the plugin SHALL write new lines to the new file without a restart once the user has stopped typing, and the old file SHALL keep every line logged before the change.

#### Scenario: Placeholder shows the default
- **GIVEN** "Log-file path" is empty
- **WHEN** the user opens the Diagnostics section of the settings tab
- **THEN** the field's placeholder shows the full default path for this vault

#### Scenario: Switch to a custom path
- **GIVEN** the folder `/tmp/copilot` exists on macOS
- **WHEN** the user enters `/tmp/copilot/agents.log` into "Log-file path" and the plugin then logs a message
- **THEN** the message is in `/tmp/copilot/agents.log`, without restarting Obsidian
- **AND** the default file still holds the lines logged before the change

#### Scenario: Back to the default
- **GIVEN** "Log-file path" holds a custom path
- **WHEN** the user clears the field
- **THEN** the next lines go to the default file again

### Requirement: The log file rotates by size
When the log file reaches 5 MB, the plugin SHALL move it aside as an old log file, next to the log file, and continue in a new, empty file. It SHALL keep the three most recent old files and delete older ones. A file that is already 5 MB or larger when the plugin opens it SHALL be rotated first. This SHALL apply to the default and to a custom path. A single line SHALL never be split between two files.

#### Scenario: The file reaches 5 MB
- **GIVEN** the log file is just under 5 MB and three old log files exist
- **WHEN** the plugin logs a line that takes the file to 5 MB or more, and then another line
- **THEN** the file holding the first line is now the most recent old file, and the oldest of the earlier three is gone, so three old files remain
- **AND** the second line is the first line of the new log file

#### Scenario: A large file at start
- **GIVEN** the log file is larger than 5 MB
- **WHEN** the plugin starts
- **THEN** that file is now the most recent old file and the plugin writes to a new, empty file

#### Scenario: Rotation with a custom path
- **GIVEN** "Log-file path" is a custom path and that file reaches 5 MB
- **WHEN** the plugin logs the next line
- **THEN** the old file is in the same folder as the custom file, and the line starts a new file at the custom path

### Requirement: An unwritable log file is reported once and logging goes on in the developer console
When the log file's folder cannot be created or the file cannot be written, the plugin SHALL show one notice that names the path and the reason. It SHALL then write every line at the current level to the developer console instead, and keep working. It SHALL try a file again when "Log-file path" changes or the plugin next starts. A custom path's folder SHALL NOT be created; it must already exist.

#### Scenario: Folder does not exist
- **WHEN** the user sets "Log-file path" to a file in a folder that does not exist
- **THEN** one notice says that the log file cannot be written, names the path and the reason
- **AND** the next info line shows in the developer console
- **AND** chat and editor actions keep working

#### Scenario: Write fails later
- **GIVEN** the log is written to a file
- **WHEN** a later write to it fails, for example because the disk is full
- **THEN** one notice names the path and the reason, and later lines go to the developer console without another notice

#### Scenario: Fix the path
- **GIVEN** a notice reported an unwritable log file
- **WHEN** the user changes "Log-file path" to a writable file
- **THEN** new lines are written to that file and no longer to the developer console

### Requirement: Errors and warnings also show in the developer console
While the log file can be written, the plugin SHALL also write each error and warning line to the developer console, redacted like the file. Info and debug lines SHALL go only to the file.

#### Scenario: A failed reply
- **WHEN** a chat reply fails and the plugin logs the error
- **THEN** the error line is in the log file and in the developer console

#### Scenario: An info line
- **WHEN** the plugin logs the number of loaded models at level info
- **THEN** the line is in the log file and not in the developer console

### Requirement: Logging never breaks or blocks the plugin
Logging SHALL NOT throw an error into the code that logs, and SHALL NOT make the user wait for the disk. When more than 1 MB of lines waits for the disk, the plugin SHALL drop new lines and record how many it dropped. When a detail of a message cannot be turned into text, the plugin SHALL log the message with a replacement for that detail. When a line cannot be redacted, the plugin SHALL log a short replacement line and SHALL NOT write the unredacted text.

#### Scenario: Value that cannot be formatted
- **WHEN** the plugin logs details that refer to themselves or cannot be turned into text
- **THEN** the code that logged keeps running, and the log has the message with a replacement for the details

#### Scenario: Slow disk
- **WHEN** the disk is slow while the plugin logs many lines during a streaming reply
- **THEN** the reply keeps streaming at its normal pace and the lines reach the file later, in order

#### Scenario: Disk far behind
- **GIVEN** more than 1 MB of log lines is still waiting to be written
- **WHEN** the plugin logs more lines
- **THEN** those lines are dropped, and once the waiting lines are written the file gets one line that says how many were dropped

### Requirement: Pending lines are written when the plugin unloads
When the plugin is disabled or Obsidian closes, the plugin SHALL write the lines logged so far to the log file.

#### Scenario: Disable the plugin
- **WHEN** the plugin logs a message and the user disables the plugin right afterwards
- **THEN** the message is in the log file

### Requirement: Messages the plugin already reports are logged
The diagnostic messages the plugin reports SHALL go to the log at these levels: errors at error, warnings at warn, and progress and results (such as the found CLI path, the client start and the number of loaded models) at info or debug. Each message SHALL keep its text, except for redaction. A discovery step that falls back to the next one SHALL NOT be logged as an error; only a CLI that is not found at all is.

#### Scenario: Startup at level info
- **GIVEN** "Log level" is info and the CLI is installed
- **WHEN** the plugin starts and loads the model catalog
- **THEN** the log has, from `runtime-connection`, where the CLI's environment came from and how long reading it took, the found CLI path and how it was found, the path the client starts with, that the client started, the CLI version and protocol, who is signed in and how, and the number of loaded models

#### Scenario: Startup at level debug
- **GIVEN** "Log level" is debug
- **WHEN** the plugin starts
- **THEN** the log also has the debug lines from `runtime-connection` that the CLI is being located, each place that was checked, the names of the variables passed to the CLI, its `PATH` entries, which transport is used, and that the client is starting

#### Scenario: CLI found after a fallback
- **GIVEN** the CLI is not on the `PATH` but in a well-known install folder
- **WHEN** the plugin starts
- **THEN** the log has no error line from `runtime-connection`, and says at info that the CLI was found in a known location

#### Scenario: Signed out at start
- **GIVEN** "Log level" is info and nobody is signed in to the Copilot CLI
- **WHEN** the plugin starts
- **THEN** the log has, at info from `runtime-connection`, that nobody is signed in and the state change to "signed out"
- **AND** it has no error line from `runtime-connection`, because a signed-out CLI and a CLI that needs an update are expected states

### Requirement: The Diagnostics section offers the log settings and opens the log folder
The settings tab SHALL have a section "Diagnostics" with "Log level", "Log-file path" and an "Open log folder" button. The button SHALL open the folder of the current log file in the system file manager, and SHALL show a notice naming the folder when it does not exist.

#### Scenario: Open the folder
- **GIVEN** the log is written to the default path
- **WHEN** the user clicks "Open log folder"
- **THEN** the system file manager shows the folder that holds the log file

#### Scenario: Folder missing
- **GIVEN** "Log-file path" points into a folder that does not exist
- **WHEN** the user clicks "Open log folder"
- **THEN** a notice says the folder does not exist and names it
