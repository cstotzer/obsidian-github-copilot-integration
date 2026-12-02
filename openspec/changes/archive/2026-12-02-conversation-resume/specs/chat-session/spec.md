## MODIFIED Requirements

### Requirement: Each conversation has its own session
The plugin SHALL give each conversation its own Copilot session, opened when the conversation's next message is sent: a conversation that recorded no session gets a new one, created with the conversation's model; a conversation that recorded sessions resumes its last one. The session SHALL be reused for later messages in that conversation while it stays open. Different conversations SHALL NOT share a session.

#### Scenario: Follow-up question
- **GIVEN** the user sent a message in a conversation and the reply completed
- **WHEN** the user sends a follow-up message in the same conversation
- **THEN** it runs in the same session, so the model knows the earlier turn

#### Scenario: New conversation
- **GIVEN** a conversation has a session
- **WHEN** the user starts a new conversation and sends a message
- **THEN** that message runs in a new session

### Requirement: The user picks the model per conversation
The chat SHALL show a model picker below the input that lists the connection's model catalog and shows the current conversation's model. Choosing a model SHALL store it with the conversation and close its session, so the next message resumes the conversation's session with that model and the model still knows the earlier turns. The picker SHALL be disabled while a turn runs.

#### Scenario: Change the model
- **GIVEN** a conversation uses model Auto, has a session and its earlier turns mention the word "Heron"
- **WHEN** the user picks GPT in the model picker and asks which word was mentioned earlier
- **THEN** the conversation's saved model is GPT
- **AND** the message runs with GPT in the conversation's resumed session, so the reply can name "Heron"

#### Scenario: Picker during a turn
- **WHEN** a reply is streaming
- **THEN** the model picker cannot be changed until the turn has ended

#### Scenario: Catalog arrives after the chat opened
- **GIVEN** the chat view is open and the model catalog was empty
- **WHEN** the catalog loads
- **THEN** the picker lists the models and shows the conversation's model

## ADDED Requirements

### Requirement: A continued conversation resumes its last session
When a message is sent in a conversation that has no open session in this chat view but recorded sessions before, the plugin SHALL resume the conversation's last recorded Copilot session, so the model knows the earlier turns. The resumed session SHALL get the same model, system message, tools, sub-agents and permission rules a new session would get now. Approvals for the session SHALL start empty, and work that was interrupted SHALL stay interrupted.

#### Scenario: Switch back to an earlier conversation
- **GIVEN** an earlier conversation in which the user told the agent "My cat is called Miso"
- **WHEN** the user switches to it in the history and asks "What is my cat called?"
- **THEN** the message runs in that conversation's last session, and the reply can name Miso

#### Scenario: After a restart
- **GIVEN** the user had a conversation with completed turns
- **WHEN** Obsidian restarts and the user sends a message in that conversation
- **THEN** the message runs in the conversation's last session, and no new session is recorded for it

#### Scenario: Viewing does not resume
- **WHEN** the user switches to an earlier conversation and sends nothing
- **THEN** no session is opened for it

#### Scenario: Settings changed since
- **GIVEN** "Agents can change notes" was off when a conversation's session was created, and is on now
- **WHEN** the user sends a message in that conversation after a restart
- **THEN** the resumed session is told that it may change notes with the vault write tools, and gets them

#### Scenario: Approvals start again
- **GIVEN** the user chose "Allow for this session" for a tool in a conversation, and then Obsidian restarted
- **WHEN** the agent calls that tool again in the resumed session
- **THEN** the approval card asks again

#### Scenario: A dropped session is not resumed
- **GIVEN** the CLI did not confirm a cancel in a conversation, so its session was dropped
- **WHEN** the user sends the next message in that conversation in the same chat view
- **THEN** it runs in a new session

### Requirement: A session that cannot be resumed is replaced by a new one
When a conversation's last session cannot be resumed, because the CLI no longer has it or rejects the resume, the plugin SHALL create a new session for the message, as for a conversation without sessions, and SHALL record it. The reply SHALL show the neutral line "Copilot no longer has the earlier turns of this conversation" before its other content. A failed resume SHALL NOT fail the turn.

#### Scenario: The session is gone
- **GIVEN** a conversation whose recorded session no longer exists in the CLI
- **WHEN** the user sends a message in it
- **THEN** the message runs in a new session, the reply starts with "Copilot no longer has the earlier turns of this conversation", and the new session's id is recorded with the conversation

#### Scenario: The new session cannot be created either
- **GIVEN** a conversation whose recorded session cannot be resumed, and the CLI also rejects creating a session
- **WHEN** the user sends a message in it
- **THEN** the turn fails as when a session cannot be created, and the next message tries again

#### Scenario: The line is saved
- **GIVEN** a reply that started with the line about the earlier turns
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the reply still shows the line
