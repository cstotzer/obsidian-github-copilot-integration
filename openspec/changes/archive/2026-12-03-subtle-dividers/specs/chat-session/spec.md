## MODIFIED Requirements

### Requirement: A session that cannot be resumed is replaced by a new one
When a conversation's last session cannot be resumed, because the CLI no longer has it or rejects the resume, the plugin SHALL create a new session for the message, as for a conversation without sessions, and SHALL record it. The reply SHALL start with the "earlier turns" divider, a soft warning accent that says "Copilot no longer has the earlier turns of this conversation". A failed resume SHALL NOT fail the turn.

#### Scenario: The session is gone
- **GIVEN** a conversation whose recorded session no longer exists in the CLI
- **WHEN** the user sends a message in it
- **THEN** the message runs in a new session, the reply starts with the "earlier turns" divider that says "Copilot no longer has the earlier turns of this conversation", and the new session's id is recorded with the conversation

#### Scenario: The new session cannot be created either
- **GIVEN** a conversation whose recorded session cannot be resumed, and the CLI also rejects creating a session
- **WHEN** the user sends a message in it
- **THEN** the turn fails as when a session cannot be created, and the next message tries again

#### Scenario: The line is saved
- **GIVEN** a reply that started with the divider about the earlier turns
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the reply still starts with the "earlier turns" divider

### Requirement: A resumed session is marked in the reply
When a message resumes the conversation's last Copilot session, the reply SHALL start with a plain, informational divider labelled "Resumed". Only the message that resumed the session SHALL show it, and it SHALL be saved with the conversation.

A divider SHALL run across the transcript as a thin straight line on both sides of its label, with no marker on the reply's line, and SHALL take its colours from the theme: "Resumed" in muted text, the "earlier turns" divider with a soft warning accent.

#### Scenario: Switch back and continue
- **GIVEN** an earlier conversation whose last session the CLI still has
- **WHEN** the user switches to it and sends a message
- **THEN** the reply starts with the "Resumed" divider, followed by the reply's content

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
- **THEN** the reply still starts with the "Resumed" divider

#### Scenario: A calm look
- **GIVEN** a conversation that shows both dividers
- **WHEN** the user looks at them
- **THEN** each runs as a straight line on both sides of its label, with no wave and no marker
- **AND** "Resumed" shows muted text, a resume glyph and a line in the border colour, with no green
- **AND** the "earlier turns" divider shows muted text, a warning glyph and a faint warning-coloured line, with no red

#### Scenario: A divider saved before this change
- **GIVEN** a conversation saved with a "Resumed" and an "earlier turns" divider before their look changed
- **WHEN** the user opens it
- **THEN** both dividers show in the calm look

#### Scenario: Theme colours
- **GIVEN** a conversation that shows both dividers
- **WHEN** the user switches between a light and a dark theme
- **THEN** both dividers take their text, border and warning colours from the theme and stay readable

### Requirement: After a reset by Edit the next message starts a new session
After an edit that reset Copilot's memory of a conversation, the conversation's next message SHALL run in a new session, in every chat view and also after a restart of Obsidian, and the new session SHALL be recorded with the conversation. When the conversation still has earlier messages, that reply SHALL start with the "earlier turns" divider "Copilot no longer has the earlier turns of this conversation". Later messages SHALL resume the new session as usual.

#### Scenario: Reset, restart, send
- **GIVEN** the user confirmed an edit that reset Copilot's memory, and one earlier turn remains
- **WHEN** Obsidian restarts and the user sends a message in that conversation
- **THEN** the message runs in a new session, not the conversation's earlier one, and the reply starts with the "earlier turns" divider

#### Scenario: Reset of the only turn
- **GIVEN** the user confirmed an edit of the conversation's first and only message, which reset Copilot's memory
- **WHEN** the user sends the text again
- **THEN** it runs in a new session, and the reply has no divider

#### Scenario: The message after that
- **GIVEN** the first message after a reset ran in a new session
- **WHEN** the user sends another message
- **THEN** it runs in that same new session
