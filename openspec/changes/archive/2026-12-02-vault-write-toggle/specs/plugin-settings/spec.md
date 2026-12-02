## MODIFIED Requirements

### Requirement: Saved data carries a settings version
The plugin SHALL store `settingsVersion` (a whole number; this plugin writes version 4) with every save. Saved data without `settingsVersion`, or with a value that is not a whole number of 0 or more, SHALL count as version 0.

#### Scenario: The next save adds the version
- **GIVEN** the saved data has no `settingsVersion`
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data holds `settingsVersion` 4, the changed option, and every other option and conversation as before

#### Scenario: A new setting with a default keeps the version
- **GIVEN** the saved data has `settingsVersion` 4 and no "Allowed folders" setting
- **WHEN** the plugin loads and the user changes "Allowed folders"
- **THEN** the saved data holds `settingsVersion` 4 and the new setting, and every other option and conversation as before

### Requirement: The settings tab has one section per capability, in a fixed order
The settings tab SHALL group the settings into one section per capability. Each section has a heading. The sections appear in this order: "Copilot CLI" (runtime-connection), "Chat" (chat-session), "Vault tools" (vault-tools), "Editor actions" (editor-actions), "Diagnostics" (diagnostics-logging). Each setting SHALL appear in the section of the capability that owns it.

#### Scenario: Open the settings tab
- **WHEN** the user opens the plugin's settings tab
- **THEN** it shows the headings "Copilot CLI", "Chat", "Vault tools", "Editor actions" and "Diagnostics" in this order
- **AND** the runtime status, "Use custom CLI path", the path field, "Use login shell environment" (macOS and Linux), "Extra PATH entries", "Environment variables", Reconnect and "Model catalog" are under "Copilot CLI"
- **AND** "Default chat model" is under "Chat"
- **AND** "Agents can change notes" and "Allowed folders" are under "Vault tools"
- **AND** "Default action model" and the action list are under "Editor actions"
- **AND** "Log level", "Log-file path" and "Open log folder" are under "Diagnostics"

## ADDED Requirements

### Requirement: Migration step 3 → 4 keeps the vault tools setting as the note-changes setting
When the plugin migrates saved data of version 3, the step to version 4 SHALL rename the vault tools setting to "Agents can change notes", keeping its value when it is on or off. Any other stored value SHALL be dropped, so the setting's default (off) applies. Like every step, it SHALL NOT write the data file; the next save writes it.

#### Scenario: Vault tools off in version 3
- **GIVEN** the saved data has `settingsVersion` 3 and the vault tools setting off
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is off, a new chat session can read notes, and the data file has not been written
- **AND** after the next save the saved data holds `settingsVersion` 4, the note-changes setting off and no vault tools setting, and every other option and conversation as before

#### Scenario: Vault tools on in version 3
- **GIVEN** the saved data has `settingsVersion` 3 and the vault tools setting on
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is on

#### Scenario: Version 3 data without a vault tools setting
- **GIVEN** the saved data has `settingsVersion` 3 and no vault tools setting, or one that is not on or off
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is off, and every other option and conversation is as saved
