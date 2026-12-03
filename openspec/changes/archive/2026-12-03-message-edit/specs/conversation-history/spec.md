## MODIFIED Requirements

### Requirement: A conversation records the Copilot sessions it started
When the plugin starts a new Copilot session for a conversation, it SHALL save the session's id with the conversation and keep the ids of the conversation's earlier sessions, in the order they started. A resumed session SHALL NOT be recorded a second time. The plugin SHALL delete those sessions only when the conversation is deleted.

#### Scenario: A session that could not be resumed is followed by a second one
- **GIVEN** a conversation with one recorded session that the CLI no longer has
- **WHEN** the user sends a message in it and Obsidian restarts
- **THEN** the saved conversation holds the ids of both sessions, the old one first

#### Scenario: A resumed session is recorded once
- **GIVEN** a conversation with one recorded session
- **WHEN** the user changes its model, sends a message, restarts Obsidian and sends another message
- **THEN** the saved conversation still holds that one session id

#### Scenario: A reset by Edit keeps the earlier session
- **GIVEN** a conversation with one recorded session
- **WHEN** the user confirms an edit that resets Copilot's memory and sends the text
- **THEN** the saved conversation holds the ids of both sessions, the old one first
- **AND** deleting the conversation deletes both sessions

## ADDED Requirements

### Requirement: A saved message remembers its place in Copilot's session
The plugin SHALL save with each user message it sends where that message is in Copilot's session, so that the message can still be edited without a reset after the chat closes or Obsidian restarts. A conversation saved before this feature SHALL still show, and its messages SHALL be edited with a reset. An earlier version of the plugin SHALL still read a conversation saved by this one.

#### Scenario: Edit after a restart
- **GIVEN** the user sent three messages in a conversation, and Obsidian restarted
- **WHEN** the user edits the second message and confirms
- **THEN** the dialog does not say that Copilot's memory is reset, and Copilot forgets only the second and third turns

#### Scenario: A malformed record
- **GIVEN** a saved user message whose record of its place in Copilot's session is malformed
- **WHEN** the conversation is shown
- **THEN** the message shows as usual, and editing it resets Copilot's memory

### Requirement: An edited conversation is saved at once
When an edit removes messages, the plugin SHALL save the conversation at once, without the removed messages, and SHALL NOT change the Copilot sessions it recorded.

#### Scenario: Restart right after an edit
- **GIVEN** the user confirmed an edit that removed two messages and did not send the text
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the conversation shows without the two removed messages
