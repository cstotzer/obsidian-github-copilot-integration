# Spec Delta

## MODIFIED Requirements

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason. When the plugin refuses a call, the message SHALL start with "Not a user decision: the plugin refused this call because", and the block SHALL show "refused: <reason>" on its row. Any other failure SHALL show as failed with its short reason. The turn SHALL go on, and a failure inside the plugin SHALL NOT break the chat.

#### Scenario: A refusal is not the user's
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the message the agent gets starts with "Not a user decision: the plugin refused this call because" and names the config folder
- **AND** the block's row reads "refused: config"

#### Scenario: Turned off
- **GIVEN** "Vault tools in chat" was turned off while the conversation was open
- **WHEN** the agent reads a note
- **THEN** the block's row reads "refused: vault tools off"

#### Scenario: A note that does not exist
- **WHEN** the agent reads `Projects/Missing.md`, which does not exist
- **THEN** the call fails with "Note not found: Projects/Missing.md", the block shows as failed with "not found", and the reply continues

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: A write runs only if the note is still as shown
After Allow once, the plugin SHALL write only if the note still holds the text the diff was made from, or, for a new note, if no note exists at the path. Otherwise nothing SHALL be written, and the agent SHALL be told that the note changed and to read it again. The plugin SHALL also check the scope and the "Vault tools in chat" setting again before it writes.

#### Scenario: The user edits the note while the card is open
- **GIVEN** a card for an edit of `Projects/Plan.md` is open
- **WHEN** the user types in `Projects/Plan.md` and then clicks Allow once
- **THEN** the note keeps the user's typing and nothing else, the call's block shows "refused: note changed" on its row, and the agent is told to read the note again
- **AND** the agent's message starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Turned off while the card is open
- **GIVEN** a card for a vault write is open
- **WHEN** the user turns "Vault tools in chat" off and then clicks Allow once
- **THEN** nothing is written, the block shows "refused: vault tools off", and the agent is told that vault tools are turned off
