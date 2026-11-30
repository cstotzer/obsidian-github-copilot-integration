# Spec Delta

## MODIFIED Requirements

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
