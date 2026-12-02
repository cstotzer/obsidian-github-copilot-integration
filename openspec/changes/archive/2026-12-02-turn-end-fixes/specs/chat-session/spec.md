## MODIFIED Requirements

### Requirement: Chat turns are logged without their content
For each chat turn the plugin SHALL log, from `chat-session` at info, that it started and how it ended: its status, its duration, the number of tool calls and of denied calls, the number of refused calls when there are any, and the tokens when known. Prompt text, reply text, reasoning, tool arguments and tool output SHALL NOT be logged at info; tool arguments and output MAY be logged at debug, after redaction.

#### Scenario: A turn at level info
- **GIVEN** "Log level" is info
- **WHEN** a turn with two tool calls, one of them denied, completes
- **THEN** the log has a `chat-session` line that the turn started and one that it completed, with its duration, "2 tool calls" and "1 denied"
- **AND** the log holds neither the prompt nor the reply text

#### Scenario: A tool event out of order
- **WHEN** the CLI reports progress for a tool call the chat has not seen start
- **THEN** the log has a `chat-session` warning naming the tool call id

## ADDED Requirements

### Requirement: The idle status line describes the conversation on screen
When a turn ends, the status line SHALL show the idle state of the conversation on screen at that moment, its model and, once known, its context use, also when the turn that ended belongs to another conversation.

#### Scenario: A new conversation while a turn runs
- **GIVEN** a turn runs in a conversation for which the CLI reported 4% context use
- **WHEN** the user starts a new conversation and the earlier turn then ends
- **THEN** the status line shows the new conversation's model and no context use

### Requirement: The turn log counts a call as its block shows it
In a turn's end line, a call SHALL count as denied only when its block shows it as denied, by the user or by policy, and as refused only when its block shows it as refused by the plugin. A call that failed or was cancelled SHALL count as neither.

#### Scenario: A refused call is not counted as denied
- **GIVEN** "Log level" is info
- **WHEN** a turn with three tool calls completes, one denied by the user, one refused by the plugin and one that succeeded
- **THEN** the turn's end line shows "3 tool calls", one denied call and, apart from it, one refused call

#### Scenario: A cancelled call is not counted as denied
- **GIVEN** an approval card is open
- **WHEN** the user presses Stop
- **THEN** the turn's end line counts no denied and no refused call
