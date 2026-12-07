## MODIFIED Requirements

### Requirement: Sandboxed Obsidian is named when no CLI is found
When no CLI is found and Obsidian runs as a Flatpak or Snap, the not-found notice and the "Copilot CLI" section SHALL say that Kinetic does not support sandboxed Obsidian installs in this version.

#### Scenario: Flatpak on Linux
- **GIVEN** Obsidian runs as a Flatpak on Linux and no CLI is found
- **WHEN** the plugin starts
- **THEN** the not-found notice says that Kinetic does not support sandboxed Obsidian installs such as Flatpak and Snap in this version

### Requirement: The update-needed message says what to update
In the "update needed" state, the notice and the "Copilot CLI" section SHALL name the CLI version found, or say that it is unknown, and the version needed. When the CLI is too old, they SHALL say how to update it for the way it was installed. When the CLI is newer than the plugin supports, they SHALL say that Kinetic needs an update.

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
- **THEN** the notice says that Kinetic needs an update to work with this CLI version

