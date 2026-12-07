## MODIFIED Requirements

### Requirement: Each action is also a command
The plugin SHALL register one command per action, named with the action's icon and name, available while a note is being edited, that runs the action on that note's editor. An action's command SHALL NOT replace another command of the plugin or another action's command, also when two actions have the same name.

#### Scenario: Run an action by its command
- **GIVEN** the user selected text in a note
- **WHEN** the user runs the command of a built-in action from the command palette
- **THEN** that action runs on the selection, as when chosen in the action palette


#### Scenario: An action with the same name as a built-in command
- **GIVEN** the user added an action named "Palette"
- **WHEN** the plugin loads
- **THEN** the command palette offers both "Action palette" and the action "Palette", and each runs what it names
- **AND** the log has a warning from "editor-actions" naming the action "Palette" and the command id it got

#### Scenario: Two actions with the same name
- **GIVEN** the user has two actions both named "Summarize", with different prompts
- **WHEN** the plugin loads
- **THEN** the command palette offers two "Summarize" commands, and each runs its own action
