## MODIFIED Requirements

### Requirement: A resumed session is marked in the reply
When a message resumes the conversation's last Copilot session, the reply SHALL start with a plain, informational divider labelled "Resumed". Only the message that resumed the session SHALL show it, and it SHALL be saved with the conversation.

A divider SHALL run across the transcript as a thin straight line on both sides of its label, with no marker on the reply's line, and SHALL take its colours from the theme: "Resumed" in muted text, the "earlier turns" divider in the warning tone.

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
- **AND** the "earlier turns" divider shows its label text and a warning glyph in the warning tone and a faint warning-coloured line, with no red

#### Scenario: A divider saved before this change
- **GIVEN** a conversation saved with a "Resumed" and an "earlier turns" divider before their look changed
- **WHEN** the user opens it
- **THEN** both dividers show in the calm look

#### Scenario: Theme colours
- **GIVEN** a conversation that shows both dividers
- **WHEN** the user switches between a light and a dark theme
- **THEN** both dividers take their text, border and warning colours from the theme and stay readable

## ADDED Requirements

### Requirement: Regenerates are logged without message text
The plugin SHALL log from `chat-session` each regenerate's result: at info when Copilot forgot the turn, with the conversation, the session and the number of Copilot events removed; at info when a regenerate reset Copilot's memory, as an edit's reset is logged. A regenerate Copilot did not confirm, and one whose cleanup failed, SHALL be logged as for an edit. No line SHALL contain a prompt or reply text.

#### Scenario: A successful regenerate at level info
- **GIVEN** "Log level" is info
- **WHEN** the user regenerates the last reply and Copilot forgets the turn
- **THEN** the log has one `chat-session` info line "Reply regenerated" with the conversation id and the session id
- **AND** the line holds no text of any message

#### Scenario: A failed regenerate
- **WHEN** Copilot answers a regenerate that its session is busy
- **THEN** the log has one `chat-session` warning "Rewind failed" with the reason `session-busy`, and no "Reply regenerated" line

#### Scenario: A reset
- **WHEN** the user regenerates a reply whose message was sent before editing existed and confirms
- **THEN** the log has one `chat-session` info line "Rewind not possible; session reset" with the conversation id
