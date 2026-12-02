## MODIFIED Requirements

### Requirement: A session that cannot be resumed is replaced by a new one
When a conversation's last session cannot be resumed, because the CLI no longer has it or rejects the resume, the plugin SHALL create a new session for the message, as for a conversation without sessions, and SHALL record it. The reply SHALL start with a red wavy divider that says "Copilot no longer has the earlier turns of this conversation". A failed resume SHALL NOT fail the turn.

#### Scenario: The session is gone
- **GIVEN** a conversation whose recorded session no longer exists in the CLI
- **WHEN** the user sends a message in it
- **THEN** the message runs in a new session, the reply starts with a red divider that says "Copilot no longer has the earlier turns of this conversation", and the new session's id is recorded with the conversation

#### Scenario: The new session cannot be created either
- **GIVEN** a conversation whose recorded session cannot be resumed, and the CLI also rejects creating a session
- **WHEN** the user sends a message in it
- **THEN** the turn fails as when a session cannot be created, and the next message tries again

#### Scenario: The line is saved
- **GIVEN** a reply that started with the divider about the earlier turns
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the reply still starts with the red divider

## ADDED Requirements

### Requirement: A resumed session is marked in the reply
When a message resumes the conversation's last Copilot session, the reply SHALL start with a green wavy divider labelled "Resumed". Only the message that resumed the session SHALL show it, and it SHALL be saved with the conversation.

A divider SHALL run across the transcript as a wavy line on both sides of its label, SHALL have no marker on the reply's line, and SHALL take its colours from the theme.

#### Scenario: Switch back and continue
- **GIVEN** an earlier conversation whose last session the CLI still has
- **WHEN** the user switches to it and sends a message
- **THEN** the reply starts with a green divider labelled "Resumed", followed by the reply's content

#### Scenario: Only the first message after a resume
- **GIVEN** a conversation whose session was resumed by the previous message
- **WHEN** the user sends another message
- **THEN** that reply has no divider

#### Scenario: A new conversation has no divider
- **WHEN** the user sends the first message in a new conversation
- **THEN** the reply has no divider

#### Scenario: The divider is saved
- **GIVEN** a reply that started with the "Resumed" divider
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the reply still starts with the green divider

#### Scenario: Theme colours
- **GIVEN** a conversation that shows both dividers
- **WHEN** the user switches between a light and a dark theme
- **THEN** both dividers take their green and red from the theme
