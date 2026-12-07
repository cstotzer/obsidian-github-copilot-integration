## MODIFIED Requirements

### Requirement: The log file is outside the vault by default, one per vault
While "Log-file path" is empty, the plugin SHALL write the log to a file in the operating system's log folder, outside the vault. The file name SHALL start with the vault's name, followed by a short id derived from the vault's location, so two vaults with the same name in different folders get different files. The same vault SHALL keep its file across restarts. Characters the file system does not allow in a file name SHALL be replaced. The plugin SHALL create the folder when it does not exist.

#### Scenario: Default path on macOS
- **GIVEN** the vault is named `Notes` and "Log-file path" is empty
- **WHEN** the plugin starts on macOS
- **THEN** it writes the log to `~/Library/Logs/kinetic/Notes-<id>.log`, where `<id>` is the vault's short id

#### Scenario: Default path on Windows
- **GIVEN** the vault is named `Notes` and "Log-file path" is empty
- **WHEN** the plugin starts on Windows
- **THEN** it writes the log to `%LOCALAPPDATA%\kinetic\logs\Notes-<id>.log`, where `<id>` is the vault's short id

#### Scenario: Default path on Linux
- **GIVEN** the vault is named `Notes`, "Log-file path" is empty and `XDG_STATE_HOME` is not set
- **WHEN** the plugin starts on Linux
- **THEN** it writes the log to `~/.local/state/kinetic/logs/Notes-<id>.log`, where `<id>` is the vault's short id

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

