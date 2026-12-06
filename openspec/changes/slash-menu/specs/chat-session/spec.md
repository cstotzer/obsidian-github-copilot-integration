## MODIFIED Requirements

### Requirement: The user sends a message from the chat input
Pressing Enter in the chat input, or clicking Send, SHALL send the input's text with surrounding whitespace removed, clear the input, and show the user's message followed by a reply placeholder. While a turn runs, Enter SHALL queue the text instead of sending it, and the button SHALL keep acting as Stop. Shift+Enter SHALL add a new line instead. An input that is empty or only whitespace SHALL send or queue nothing. Text starting with `/` SHALL run as a command (chat-commands), not be sent.

#### Scenario: Send with Enter
- **WHEN** the user types "Summarize this note" and presses Enter
- **THEN** the input is cleared, the message "Summarize this note" appears in the conversation, and a reply placeholder appears below it

#### Scenario: Enter while a turn runs
- **GIVEN** a reply is streaming
- **WHEN** the user types "Then list the open tasks" and presses Enter
- **THEN** the input is cleared and the message is shown as queued below the running reply
- **AND** no second turn starts, and the streaming reply is not changed

#### Scenario: New line with Shift+Enter
- **WHEN** the user presses Shift+Enter in the chat input
- **THEN** a new line is added to the input and nothing is sent

#### Scenario: Empty input
- **WHEN** the input holds only spaces and the user presses Enter
- **THEN** nothing is sent and no message appears

#### Scenario: Empty input while a turn runs
- **GIVEN** a reply is streaming
- **WHEN** the input holds only spaces and the user presses Enter
- **THEN** nothing is queued

#### Scenario: A command is not sent as a message
- **WHEN** the user types `/history` and presses Enter
- **THEN** the conversation picker opens, the input is cleared and no message appears in the conversation

#### Scenario: A command while a turn runs is not queued
- **GIVEN** a reply is streaming
- **WHEN** the user types `/rename Q4 plan` and presses Enter
- **THEN** the conversation is renamed, nothing is queued and the reply keeps streaming

#### Scenario: A leading space sends a slash as text
- **WHEN** the user types ` /history` and presses Enter
- **THEN** the message "/history" is sent as a prompt
