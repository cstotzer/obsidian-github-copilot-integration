## ADDED Requirements

### Requirement: After a reset by Edit the next message starts a new session
After an edit that reset Copilot's memory of a conversation, the conversation's next message SHALL run in a new session, in every chat view and also after a restart of Obsidian, and the new session SHALL be recorded with the conversation. When the conversation still has earlier messages, that reply SHALL start with the red divider "Copilot no longer has the earlier turns of this conversation". Later messages SHALL resume the new session as usual.

#### Scenario: Reset, restart, send
- **GIVEN** the user confirmed an edit that reset Copilot's memory, and one earlier turn remains
- **WHEN** Obsidian restarts and the user sends a message in that conversation
- **THEN** the message runs in a new session, not the conversation's earlier one, and the reply starts with the red divider

#### Scenario: Reset of the only turn
- **GIVEN** the user confirmed an edit of the conversation's first and only message, which reset Copilot's memory
- **WHEN** the user sends the text again
- **THEN** it runs in a new session, and the reply has no divider

#### Scenario: The message after that
- **GIVEN** the first message after a reset ran in a new session
- **WHEN** the user sends another message
- **THEN** it runs in that same new session

### Requirement: Edits are logged without message text
The plugin SHALL log from `chat-session` each edit's result: at info when Copilot forgot the turns, with the conversation, the session, the number of messages removed and the number of Copilot events removed; at warning when Copilot did not, with the reason; at warning when Copilot forgot the turns but reported that its cleanup failed; at info when an edit reset Copilot's memory. It SHALL log at debug where each sent message is in Copilot's session. No line SHALL contain a prompt or reply text.

#### Scenario: A successful edit at level info
- **GIVEN** "Log level" is info
- **WHEN** the user edits the second of three user messages and Copilot forgets the turns
- **THEN** the log has one `chat-session` info line "Conversation rewound" with the conversation id, the session id and 4 messages removed
- **AND** the line holds no text of any message

#### Scenario: A failed edit
- **WHEN** Copilot answers an edit that its session is busy
- **THEN** the log has one `chat-session` warning "Rewind failed" with the reason `session-busy`

#### Scenario: A reset
- **WHEN** the user confirms an edit of a message from before this feature
- **THEN** the log has one `chat-session` info line "Rewind not possible; session reset" with the conversation id
