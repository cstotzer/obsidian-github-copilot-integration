## REMOVED Requirements

### Requirement: A conversation records its Copilot sessions
**Reason**: It said the plugin never resumes a conversation's sessions, and its scenario expected a model change to start a second session. Since conversation-resume a conversation resumes its last session, also after a model change.
**Migration**: Replaced by "A conversation records the Copilot sessions it started", which keeps recording every new session's id and still never deletes them. Saved conversations keep their recorded ids unchanged.

## ADDED Requirements

### Requirement: A conversation records the Copilot sessions it started
When the plugin starts a new Copilot session for a conversation, it SHALL save the session's id with the conversation and keep the ids of the conversation's earlier sessions, in the order they started. A resumed session SHALL NOT be recorded a second time. The plugin SHALL NOT delete those sessions.

#### Scenario: A session that could not be resumed is followed by a second one
- **GIVEN** a conversation with one recorded session that the CLI no longer has
- **WHEN** the user sends a message in it and Obsidian restarts
- **THEN** the saved conversation holds the ids of both sessions, the old one first

#### Scenario: A resumed session is recorded once
- **GIVEN** a conversation with one recorded session
- **WHEN** the user changes its model, sends a message, restarts Obsidian and sends another message
- **THEN** the saved conversation still holds that one session id
