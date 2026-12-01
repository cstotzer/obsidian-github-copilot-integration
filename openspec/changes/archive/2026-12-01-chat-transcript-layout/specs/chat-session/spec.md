# Spec Delta

## ADDED Requirements

### Requirement: The conversation shows as one column on a line of markers
The chat SHALL show the conversation as one column at the full width of the chat view, with no message aligned to the right. A vertical line SHALL run along the left of each reply, with a marker for each part: text a neutral marker; tool calls, sub-agents, reasoning and notes their status. The line SHALL break at each user message, so each turn has its own segment. The user's message SHALL be set apart by a background and SHALL have no marker.

#### Scenario: A reply with only text
- **GIVEN** the user asked a question the agent answers without tools
- **WHEN** the reply is shown
- **THEN** the reply's text runs at the full width of the chat, with a neutral marker on the line next to it

#### Scenario: A reply with a denied tool call and a sub-agent
- **WHEN** a reply shows text, a denied tool call, a sub-agent and more text
- **THEN** each of the four parts has its own marker on the same line, in that order, and the tool call's marker shows it was denied

#### Scenario: The user's message
- **WHEN** the user sends a message
- **THEN** it shows at the full width of the column, on a background of its own, with no marker and not aligned to the right
- **AND** the line of the reply above it ends before it, and the line of the next reply starts below it

#### Scenario: A cancelled reply
- **GIVEN** the user cancelled a reply after a paragraph streamed
- **THEN** the paragraph and the cancel note each have a marker on the line, and the note's marker shows the reply was stopped

### Requirement: Each message shows its time
Each reply SHALL show the time it started below it, in compact and in verbose, without the pointer over it. The user's message SHALL show the time it was sent below its text, inside the message, without the pointer over it. Both times SHALL end at the same right edge.

#### Scenario: Reply time in verbose
- **GIVEN** the chat shows a reply in verbose
- **THEN** the reply shows the time it started below it, next to its duration and tokens, without the pointer over it

#### Scenario: The user's message time
- **GIVEN** the chat shows a message the user sent
- **THEN** the time it was sent shows below its text, inside the message, without the pointer over it

## MODIFIED Requirements

### Requirement: The user switches the transcript between compact and verbose
The chat SHALL show the transcript compact by default. A toolbar button and the command "Toggle verbose transcript" (no default hotkey) SHALL switch the chat view between compact and verbose. Verbose SHALL also show the start time of each block, each reply's duration and tokens when known, all of a tool call's arguments, and reasoning expanded. The choice SHALL apply to that chat view until it closes, and SHALL NOT be saved.

#### Scenario: Switch to verbose
- **GIVEN** the chat shows a reply with a tool call and reasoning in compact form
- **WHEN** the user clicks the verbose button in the toolbar
- **THEN** the reply shows the start time of each block, its duration and tokens, the reasoning text and every argument of the tool call

#### Scenario: Message times in compact
- **GIVEN** the chat shows the transcript compact
- **THEN** each reply shows the time it started below it, and the user's message shows the time it was sent

#### Scenario: Command
- **WHEN** the user runs "Toggle verbose transcript" from the command palette
- **THEN** the chat view switches between compact and verbose

#### Scenario: Reopen the chat
- **GIVEN** the user switched a chat view to verbose
- **WHEN** the chat view is closed and opened again
- **THEN** it shows the transcript compact
