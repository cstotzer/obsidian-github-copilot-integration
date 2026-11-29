# Spec Delta

## MODIFIED Requirements

### Requirement: The settings tab has one section per capability, in a fixed order
The settings tab SHALL group the settings into one section per capability. Each section has a heading. The sections appear in this order: "Copilot CLI" (runtime-connection), "Chat" (chat-session), "Editor actions" (editor-actions), "Diagnostics" (diagnostics-logging). Each setting SHALL appear in the section of the capability that owns it.

#### Scenario: Open the settings tab
- **WHEN** the user opens the plugin's settings tab
- **THEN** it shows the headings "Copilot CLI", "Chat", "Editor actions" and "Diagnostics" in this order
- **AND** the runtime status, "Use custom CLI path", the path field, Reconnect and "Model catalog" are under "Copilot CLI"
- **AND** "Default chat model" is under "Chat"
- **AND** "Default action model" and the action list are under "Editor actions"
- **AND** "Log level", "Log-file path" and "Open log folder" are under "Diagnostics"

### Requirement: Buttons in the settings tab follow one style rule
In the settings tab, at most one button per section SHALL use the call-to-action style, and only for the button that applies changes. Buttons that delete or discard something SHALL use the warning style and SHALL ask for confirmation in a dialog whose confirm button also uses the warning style. Every other button SHALL use the default style.

#### Scenario: Button styles with the path override on
- **GIVEN** "Use custom CLI path" is on
- **WHEN** the user opens the settings tab
- **THEN** Reconnect is the only button in the call-to-action style
- **AND** each action's Delete button and "Restore default actions" use the warning style
- **AND** Browse, Retry, "Add action" and "Open log folder" use the default style

#### Scenario: Button styles with the path override off
- **GIVEN** "Use custom CLI path" is off
- **WHEN** the user opens the settings tab
- **THEN** Reconnect is shown and is the only button in the call-to-action style
