# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
