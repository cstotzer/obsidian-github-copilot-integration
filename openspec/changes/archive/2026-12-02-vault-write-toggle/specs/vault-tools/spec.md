## RENAMED Requirements

- FROM: `### Requirement: The user turns vault tools on and off`
- TO: `### Requirement: The user turns note changes on and off`

- FROM: `### Requirement: Undo does not depend on the scope or the vault tools setting`
- TO: `### Requirement: Undo does not depend on the scope or the note-changes setting`

## REMOVED Requirements

### Requirement: Note research in sub-agents uses the vault tools
**Reason**: Its scenarios offer the Notes Explorer only while "Vault tools in chat" is on; it is now offered in every chat session.
**Migration**: Replaced by "Every chat session offers the Notes Explorer for note research" (ADDED below), which keeps the scenarios "The Notes Explorer cannot write", "`explore` is not offered" and "A sub-agent asked about notes reads them through the vault tools".

## MODIFIED Requirements

### Requirement: The user turns note changes on and off
The "Vault tools" section SHALL offer "Agents can change notes" (on or off; default off). Every new chat session SHALL get the vault tools that read, list and search notes. Only while the setting is on SHALL a new chat session also get the vault tools that create and edit notes. While it is off, a write call in an open session SHALL be refused, telling the agent that changing notes is turned off. The change SHALL apply without a restart.

#### Scenario: Off by default
- **GIVEN** the plugin was just installed
- **WHEN** the user opens the "Vault tools" section
- **THEN** "Agents can change notes" is off

#### Scenario: Turned off
- **GIVEN** "Agents can change notes" is off
- **WHEN** the user starts a new conversation and asks the agent about a note
- **THEN** the session offers the vault tools that read a note, list a folder and search notes, and the Notes Explorer sub-agent, but no vault tool that creates or edits a note
- **AND** the agent reads the note without a card

#### Scenario: Turned on
- **GIVEN** "Agents can change notes" is on
- **WHEN** the user starts a new conversation
- **THEN** the session offers the three vault read tools and the vault tools that create and edit a note

#### Scenario: Turned off during a conversation
- **GIVEN** a conversation whose session has the vault write tools
- **WHEN** the user turns "Agents can change notes" off and the agent then edits a note in that conversation
- **THEN** no card opens, the call is refused, the block's row reads "refused: note changes off", and the agent is told that changing notes is turned off in the plugin settings
- **AND** a read of a note in the same conversation still returns the note's text

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason. When the plugin refuses a call, the message SHALL start with "Not a user decision: the plugin refused this call because", and the block SHALL show "refused: <reason>" on its row. Any other failure SHALL show as failed with its short reason. The turn SHALL go on, and a failure inside the plugin SHALL NOT break the chat.

#### Scenario: A refusal is not the user's
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the message the agent gets starts with "Not a user decision: the plugin refused this call because" and names the config folder
- **AND** the block's row reads "refused: config"

#### Scenario: Turned off
- **GIVEN** "Agents can change notes" was turned off while the conversation was open
- **WHEN** the agent edits a note
- **THEN** the block's row reads "refused: note changes off"

#### Scenario: A note that does not exist
- **WHEN** the agent reads `Projects/Missing.md`, which does not exist
- **THEN** the call fails with "Note not found: Projects/Missing.md", the block shows as failed with "not found", and the reply continues

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: A write runs only if the note is still as shown
After Allow once, the plugin SHALL write only if the note still holds the text the diff was made from, or, for a new note, if no note exists at the path. Otherwise nothing SHALL be written, and the agent SHALL be told that the note changed and to read it again. The plugin SHALL also check the scope and the "Agents can change notes" setting again before it writes.

#### Scenario: The user edits the note while the card is open
- **GIVEN** a card for an edit of `Projects/Plan.md` is open
- **WHEN** the user types in `Projects/Plan.md` and then clicks Allow once
- **THEN** the note keeps the user's typing and nothing else, the call's block shows "refused: note changed" on its row, and the agent is told to read the note again
- **AND** the agent's message starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Turned off while the card is open
- **GIVEN** a card for a vault write is open
- **WHEN** the user turns "Agents can change notes" off and then clicks Allow once
- **THEN** nothing is written, the block shows "refused: note changes off", and the agent is told that changing notes is turned off in the plugin settings

### Requirement: Undo does not depend on the scope or the note-changes setting
An undo SHALL NOT depend on "Allowed folders" or on "Agents can change notes". It only reverses the agent's own write, and only while the note still holds the text the agent wrote.

#### Scenario: The folder is no longer allowed
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then set "Allowed folders" to `Journal` and turned "Agents can change notes" off
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note holds its text from before the edit again

## ADDED Requirements

### Requirement: Every chat session offers the Notes Explorer for note research
Every chat session SHALL offer the agent a "Notes Explorer" sub-agent, whatever "Agents can change notes" says. It SHALL have only the vault tools that read, list and search notes, run on the conversation's model, and link the notes it used as wikilinks. The agent SHALL be able to pick it without the user naming it. No chat session SHALL offer the built-in `explore` sub-agent. Starting the Notes Explorer SHALL ask first, like every sub-agent start.

#### Scenario: Offered with note changes on or off
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** the agent is offered the Notes Explorer sub-agent, whose only tools are the vault tools that read a note, list a folder and search notes

#### Scenario: The Notes Explorer cannot write
- **GIVEN** the user allowed the start of a Notes Explorer sub-agent
- **WHEN** it is asked to change a note
- **THEN** it has no tool that creates or edits a note, no write card appears, and the note is unchanged

#### Scenario: `explore` is not offered
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** the built-in `explore` sub-agent is not among the sub-agents the agent is offered

#### Scenario: A sub-agent asked about notes reads them through the vault tools
- **GIVEN** `Projects/Plan.md` mentions a code word
- **WHEN** the user asks the agent to use a sub-agent to find which note mentions the code word, without naming a sub-agent
- **THEN** a card asks to start the sub-agent
- **AND** after the user allows it, the reply shows a "Notes Explorer" sub-agent block with vault tool calls inside it and no card for them
- **AND** the reply names the note as `[[Projects/Plan]]`
