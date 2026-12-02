# Spec Delta: chat-session

## ADDED Requirements

### Requirement: A user message records its place in the Copilot session
When Copilot takes a user message into a session, the plugin SHALL save with that message the session's id and the id Copilot gives the message's turn, so the message can later be edited by cutting the session back. A message without this record SHALL still show, be copied and be edited.

#### Scenario: A sent message
- **WHEN** the user sends a message and its turn starts
- **THEN** the saved conversation holds, with that user message, the session's id and the turn's id

#### Scenario: A message Copilot never took
- **GIVEN** Copilot was not running when the user sent a message
- **THEN** the saved user message has no session record, and it still offers Copy and Edit

### Requirement: Rewinds are logged without content
The plugin SHALL log from `chat-session`: at info "Conversation rewound" with the conversation id, session id, number of messages removed and number of Copilot events removed; at warn "Rewind failed" with the outcome or error and the ids; at warn when Copilot cut the session but could not clean up after it; at info "Rewind not possible; session reset" with the conversation id; at debug the turn id recorded for a user message. Prompt and reply text SHALL NOT be logged.

#### Scenario: A successful edit
- **WHEN** the user edits a message and Copilot cuts the session
- **THEN** the log has a `chat-session` info line "Conversation rewound" with the conversation id, the session id and the counts, and no message text

#### Scenario: A failed edit
- **WHEN** Copilot answers that the session is busy
- **THEN** the log has a `chat-session` warning "Rewind failed" naming the outcome "session-busy"

#### Scenario: An older message
- **WHEN** the user edits a message Copilot cannot rewind to
- **THEN** the log has a `chat-session` info line "Rewind not possible; session reset" with the conversation id
