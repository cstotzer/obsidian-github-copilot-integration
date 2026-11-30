# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
