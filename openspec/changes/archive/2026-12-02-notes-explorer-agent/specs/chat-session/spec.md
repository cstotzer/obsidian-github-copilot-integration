## MODIFIED Requirements

### Requirement: A new chat session's system message is logged by kind, not text
When a chat session is created, the plugin SHALL log from `chat-session` at debug one line with the conversation, the model, the kind of system message, its length in characters, the number of plugin tools, the names of the sub-agents the plugin defines for the session and the names of the built-in sub-agents it hides. The line SHALL NOT contain the system message's text or a sub-agent's prompt.

#### Scenario: A session is created at level debug
- **GIVEN** "Log level" is debug
- **WHEN** a chat session is created with "Vault tools in chat" on
- **THEN** the log has one `chat-session` debug line "Session created" with the conversation, the model, `vault-tools`, the message's length, the tool count, the sub-agent `notes-explorer` and the hidden built-in `explore`
- **AND** the log holds none of the system message's text and none of the sub-agent's prompt

#### Scenario: Vault tools off at level debug
- **GIVEN** "Log level" is debug
- **WHEN** a chat session is created with "Vault tools in chat" off
- **THEN** the "Session created" line names no sub-agent and names the hidden built-in `explore`

#### Scenario: The kind of system message
- **WHEN** a chat session is created
- **THEN** the line names `vault-tools` when the session got the message with vault tools on, `no-vault-tools` when it got the message with vault tools off, and `other` otherwise

#### Scenario: Level info
- **GIVEN** "Log level" is info
- **WHEN** a chat session is created
- **THEN** the log has no "Session created" line
