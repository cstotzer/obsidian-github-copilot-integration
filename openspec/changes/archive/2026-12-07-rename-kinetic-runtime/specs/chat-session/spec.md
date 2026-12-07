## MODIFIED Requirements

### Requirement: Sessions run in a plugin-owned working directory
The Copilot CLI process and every session the plugin creates SHALL use a dedicated working directory owned by the plugin, outside the vault, and never Obsidian's own process working directory. The location per OS is fixed by ADR 0009.

#### Scenario: Default location on macOS
- **WHEN** the plugin starts the Copilot CLI on macOS
- **THEN** the CLI and its sessions use `~/Library/Application Support/kinetic/workspace` as working directory

#### Scenario: Default location on Windows
- **WHEN** the plugin starts the Copilot CLI on Windows
- **THEN** the CLI and its sessions use `%LOCALAPPDATA%\kinetic\workspace` as working directory

#### Scenario: Default location on Linux
- **WHEN** the plugin starts the Copilot CLI on Linux
- **THEN** the CLI and its sessions use `$XDG_STATE_HOME/kinetic/workspace`, or `~/.local/state/kinetic/workspace` when `XDG_STATE_HOME` is not set

