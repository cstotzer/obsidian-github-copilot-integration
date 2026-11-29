# Spec Delta

## ADDED Requirements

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
