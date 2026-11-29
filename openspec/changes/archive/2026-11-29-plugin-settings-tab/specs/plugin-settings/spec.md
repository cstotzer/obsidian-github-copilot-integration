# Spec Delta

## ADDED Requirements

### Requirement: The settings tab has one section per capability, in a fixed order
The settings tab SHALL group the settings into one section per capability. Each section has a heading. The sections appear in this order: "Copilot CLI" (runtime-connection), "Chat" (chat-session), "Editor actions" (editor-actions). Each setting SHALL appear in the section of the capability that owns it.

#### Scenario: Open the settings tab
- **WHEN** the user opens the plugin's settings tab
- **THEN** it shows the headings "Copilot CLI", "Chat" and "Editor actions" in this order
- **AND** "Use custom CLI path", the path field, Reconnect and "Model catalog" are under "Copilot CLI"
- **AND** "Default chat model" is under "Chat"
- **AND** "Default action model" and the action list are under "Editor actions"

### Requirement: Buttons in the settings tab follow one style rule
In the settings tab, at most one button per section SHALL use the call-to-action style, and only for the button that applies changes. Buttons that delete or discard something SHALL use the warning style and SHALL ask for confirmation in a dialog whose confirm button also uses the warning style. Every other button SHALL use the default style.

#### Scenario: Button styles with the path override on
- **GIVEN** "Use custom CLI path" is on
- **WHEN** the user opens the settings tab
- **THEN** Reconnect is the only button in the call-to-action style
- **AND** each action's Delete button and "Restore default actions" use the warning style
- **AND** Browse, Retry and "Add action" use the default style

## MODIFIED Requirements

### Requirement: Saved data carries a settings version
The plugin SHALL store `settingsVersion` (a whole number; this plugin writes version 2) with every save. Saved data without `settingsVersion`, or with a value that is not a whole number of 0 or more, SHALL count as version 0.

#### Scenario: The next save adds the version
- **GIVEN** the saved data has no `settingsVersion`
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data holds `settingsVersion` 2, the changed option, and every other option and conversation as before

### Requirement: Older saved data is migrated when it loads
When the plugin loads saved data of an older version, it SHALL migrate it step by step to the current version, without writing the data file; the migrated data is written with the next save. The migration from version 0 to version 1 SHALL only add the version and keep every option and conversation as it was. The migration from version 1 to version 2 SHALL move the chat default model from the chat data to the plugin options, keeping its value.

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

### Requirement: An invalid saved chat option falls back on its own
When the plugin loads the saved chat data, a chat option of the wrong type SHALL be replaced by its default, while the other chat options and the conversations keep their saved values. Chat data that is not an object SHALL load as no conversations with default chat options. The chat options are:
- automatic note context: on or off; default on
- current conversation: a conversation id or none; default none

#### Scenario: Chat option with the wrong type
- **GIVEN** the saved chat data has automatic note context set to the text `"yes"` and two valid conversations
- **WHEN** the plugin loads
- **THEN** automatic note context is on and both conversations are loaded

#### Scenario: Chat data that is not an object
- **GIVEN** the saved chat data is the text `"broken"`, the plugin options are valid, and "Default chat model" is `auto`
- **WHEN** the plugin loads and the user opens the chat
- **THEN** the chat starts a new conversation with the default chat model, `auto`
- **AND** the plugin options keep their saved values
