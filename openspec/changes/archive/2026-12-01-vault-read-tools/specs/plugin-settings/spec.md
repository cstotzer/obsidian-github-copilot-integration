# Spec Delta

## MODIFIED Requirements

### Requirement: Saved data carries a settings version
The plugin SHALL store `settingsVersion` (a whole number; this plugin writes version 3) with every save. Saved data without `settingsVersion`, or with a value that is not a whole number of 0 or more, SHALL count as version 0.

#### Scenario: The next save adds the version
- **GIVEN** the saved data has no `settingsVersion`
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data holds `settingsVersion` 3, the changed option, and every other option and conversation as before

#### Scenario: A new setting with a default keeps the version
- **GIVEN** the saved data has `settingsVersion` 3 and no vault tools settings
- **WHEN** the plugin loads and the user changes "Vault tools in chat"
- **THEN** the saved data holds `settingsVersion` 3 and the new setting, and every other option and conversation as before

### Requirement: Older saved data is migrated when it loads
When the plugin loads saved data of an older version, it SHALL migrate it step by step to the current version without writing the data file; the next save writes it. Step 0 → 1 SHALL only add the version. Step 1 → 2 SHALL move the chat default model from the chat data to the plugin options, keeping its value. Step 2 → 3 SHALL turn each saved reply into a timeline of its text, with the note an older version appended (cancelled, error, stopped unexpectedly) as a notice.

#### Scenario: Data from a version before settings versions
- **GIVEN** the saved data has no `settingsVersion` and holds `cliPathOverride` on, a custom action and two conversations
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on, the custom action is listed and both conversations are there
- **AND** the data file has not been written

#### Scenario: The chat default model is carried over
- **GIVEN** the saved data has `settingsVersion` 1 and its chat data holds the chat default model `gpt-x`
- **WHEN** the plugin loads and the user starts a new conversation
- **THEN** "Default chat model" shows `gpt-x` and the new conversation uses `gpt-x`
- **AND** after the next save the saved data holds `defaultChatModel` `gpt-x` among the plugin options and no longer in the chat data

#### Scenario: Version 1 data without a chat default model
- **GIVEN** the saved data has `settingsVersion` 1 and its chat data has no chat default model
- **WHEN** the plugin loads
- **THEN** "Default chat model" is `auto`, and every other option and conversation is as saved

#### Scenario: A cancelled reply from version 2
- **GIVEN** the saved data has `settingsVersion` 2 and a reply whose text ends with the note "_Cancelled_"
- **WHEN** the plugin loads and the user opens that conversation
- **THEN** the reply shows its text without the note, and a cancelled notice below it

### Requirement: The settings tab has one section per capability, in a fixed order
The settings tab SHALL group the settings into one section per capability. Each section has a heading. The sections appear in this order: "Copilot CLI" (runtime-connection), "Chat" (chat-session), "Vault tools" (vault-tools), "Editor actions" (editor-actions), "Diagnostics" (diagnostics-logging). Each setting SHALL appear in the section of the capability that owns it.

#### Scenario: Open the settings tab
- **WHEN** the user opens the plugin's settings tab
- **THEN** it shows the headings "Copilot CLI", "Chat", "Vault tools", "Editor actions" and "Diagnostics" in this order
- **AND** the runtime status, "Use custom CLI path", the path field, "Use login shell environment" (macOS and Linux), "Extra PATH entries", "Environment variables", Reconnect and "Model catalog" are under "Copilot CLI"
- **AND** "Default chat model" is under "Chat"
- **AND** "Vault tools in chat" and "Allowed folders" are under "Vault tools"
- **AND** "Default action model" and the action list are under "Editor actions"
- **AND** "Log level", "Log-file path" and "Open log folder" are under "Diagnostics"
