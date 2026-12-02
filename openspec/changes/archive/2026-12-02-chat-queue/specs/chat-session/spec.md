# chat-session delta (chat-queue)

## RENAMED Requirements

- FROM: `### Requirement: Starting another conversation denies open approval cards`
- TO: `### Requirement: Starting another conversation ends the running turn`
- FROM: `### Requirement: Without a connection the chat sends nothing`
- TO: `### Requirement: Without a running Copilot the reply says why`

## MODIFIED Requirements

### Requirement: The user sends a message from the chat input
Pressing Enter in the chat input, or clicking Send, SHALL send the input's text with surrounding whitespace removed, clear the input, and show the user's message followed by a reply placeholder. While a turn runs, Enter SHALL queue the text instead of sending it, and the button SHALL keep acting as Stop. Shift+Enter SHALL add a new line instead. An input that is empty or only whitespace SHALL send or queue nothing.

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

### Requirement: Chat turns do not overlap
The plugin SHALL NOT start a new turn in a conversation until the previous turn has ended, including a cancelled turn that the CLI has not yet confirmed. Output of a turn SHALL appear only in that turn's message.

#### Scenario: Send right after cancel
- **GIVEN** the user cancelled a turn and the CLI has not yet confirmed
- **WHEN** the user types another message and presses Enter
- **THEN** the message is queued and no turn starts while the cancelled turn has not ended
- **AND** when the cancelled turn ends, the message stays in the queue as held and is not sent

#### Scenario: No output from an earlier turn
- **WHEN** the user sends a message after an earlier turn was cancelled
- **THEN** the new message shows only output of the new turn

### Requirement: Starting another conversation ends the running turn
When the user starts a new conversation while a turn of the current conversation runs, with or without an open approval card, the plugin SHALL deny the turn's open approval cards, cancel the turn and close the conversation's session before the new conversation starts. The ended reply SHALL stay with the earlier conversation, marked as cancelled, and SHALL NOT appear in the new one. Queued messages, waiting or held, SHALL move into the input as with Up and SHALL NOT be sent.

#### Scenario: New conversation while a card waits
- **GIVEN** an approval card is open in the current conversation
- **WHEN** the user starts a new conversation
- **THEN** the card's call is denied and does not run, the earlier turn is marked as cancelled, and the new conversation starts empty

#### Scenario: New conversation while a reply streams
- **GIVEN** a reply is streaming and no approval card is open
- **WHEN** the user starts a new conversation
- **THEN** the turn is cancelled on the CLI and the new conversation starts empty
- **AND** the earlier conversation's saved reply keeps the text received so far and is marked as cancelled
- **AND** once the CLI has confirmed the cancel, the button reads Send

#### Scenario: New conversation with queued messages
- **GIVEN** a reply is streaming and two messages are queued
- **WHEN** the user starts a new conversation
- **THEN** both messages are in the input, in the order they were queued, separated by a blank line
- **AND** no queued message is shown and neither is sent

### Requirement: Without a running Copilot the reply says why
A message sent while Copilot is starting, a start is queued or a Reconnect is under way SHALL wait as runtime-connection specifies, with a reply that says Copilot is starting. In any other state where Copilot is not running, the plugin SHALL show the user's message, clear the input, create no session, and fail the reply with a note and a notice that say why Copilot is not running and what to do, such as using Reconnect.

#### Scenario: CLI not found at start
- **GIVEN** no Copilot CLI was found when the plugin started
- **WHEN** the user types a message and presses Enter
- **THEN** the user's message appears in the conversation and the input is cleared
- **AND** the reply fails with a note that Copilot isn't running, with the reason, pointing to Reconnect, and a notice says the same
- **AND** no session is created

#### Scenario: Signed out
- **GIVEN** the Copilot CLI is running but not signed in
- **WHEN** the user sends a message
- **THEN** the user's message appears, no session is created, and the reply fails with a note that says to sign in with copilot login and then use Check again

#### Scenario: Message while Copilot starts
- **GIVEN** Copilot is starting
- **WHEN** the user sends a message
- **THEN** the user's message appears and the reply says that Copilot is starting
- **AND** once Copilot is ready, the message is sent and the reply streams

## ADDED Requirements

### Requirement: Messages typed while a turn runs wait in a queue
A message queued while a turn runs SHALL be shown below the running reply and above the input, in the conversation's column, in the order queued, as a muted block marked as queued. It SHALL keep the selection that was attached to the input when it was queued, and the input SHALL lose that selection as on send. A queued message SHALL NOT be part of the saved conversation until it is sent.

#### Scenario: Two messages queued
- **GIVEN** a reply is streaming
- **WHEN** the user queues "First" and then "Second"
- **THEN** both are shown as queued below the reply, "First" above "Second"

#### Scenario: A queued message keeps its selection
- **GIVEN** a reply is streaming and the input has a selection from note "Plan" attached
- **WHEN** the user queues a message
- **THEN** the queued message shows that selection, and the input shows no selection

#### Scenario: Not saved while it waits
- **GIVEN** a message is queued
- **WHEN** the conversation is saved because the running reply ended with an error
- **THEN** the saved conversation does not hold the queued message

### Requirement: Queued messages are sent one by one after a completed turn
When a turn completes and messages are queued and not held, the plugin SHALL send the first queued message as its own turn, as if the user had typed it then: it SHALL leave the queue, appear as the user's message with its own reply, and the active note SHALL be read when it is sent. It SHALL carry the selection it was queued with. The next queued message SHALL wait for that turn to end.

#### Scenario: Two queued messages after a completed turn
- **GIVEN** the user queued "First" and "Second" while a reply streamed
- **WHEN** the reply completes
- **THEN** "First" is sent as a new turn with its own reply, and "Second" stays queued
- **AND** when that reply completes, "Second" is sent as a new turn with its own reply

#### Scenario: The active note at send time
- **GIVEN** automatic note context is on, a message was queued while note "A" was active, and the user then opened note "B"
- **WHEN** the running reply completes and the queued message is sent
- **THEN** the message is sent with note "B" as its context

#### Scenario: The selection goes with the queued message
- **GIVEN** a message was queued with a selection from note "Plan" attached
- **WHEN** it is sent
- **THEN** the prompt includes that selection

### Requirement: A turn that does not complete holds the queue
When a turn ends in any way other than completed, namely cancelled, failed, inactive, ended because Copilot stopped unexpectedly, or failed because Copilot is not running, the plugin SHALL send no queued message. The queued messages SHALL stay, in order, as held, each with a Play and an Edit action. A message queued while the queue is held SHALL be held as well. The queue SHALL stop being held when it is empty.

#### Scenario: Stop holds the queue
- **GIVEN** two messages are queued while a reply streams
- **WHEN** the user clicks Stop and the turn ends
- **THEN** no message is sent, and both are shown as held, in order, each with Play and Edit

#### Scenario: A failed turn holds the queue
- **GIVEN** a message is queued while a reply streams
- **WHEN** the CLI reports an error for the turn
- **THEN** the message is not sent and is shown as held

#### Scenario: An inactive turn holds the queue
- **GIVEN** a message is queued while a turn runs
- **WHEN** the turn ends after 5 minutes without activity
- **THEN** the message is not sent and is shown as held

#### Scenario: Copilot stops unexpectedly
- **GIVEN** a message is queued while a reply streams
- **WHEN** Copilot stops unexpectedly and the reply ends
- **THEN** the message is not sent and is shown as held

#### Scenario: Copilot is not running for a queued message
- **GIVEN** two messages are queued and the running reply completes
- **WHEN** the first queued message's turn fails because Copilot is not running
- **THEN** the second message is not sent and is shown as held

#### Scenario: Queued while held
- **GIVEN** the queue is held and the user played one held message
- **WHEN** the user queues another message while that turn runs
- **THEN** the new message is shown as held after the earlier held messages

### Requirement: A held message is sent only by its Play
A held message SHALL be sent only when the user chooses Play on it, and Play SHALL be offered only while no turn runs. Play SHALL send that message as a normal turn and SHALL NOT send the other held messages, whatever the turn's outcome. Sending a typed message while the queue is held SHALL send only the typed message.

#### Scenario: Play one held message
- **GIVEN** two messages are held
- **WHEN** the user chooses Play on the second
- **THEN** the second is sent as a new turn with its own reply
- **AND** when that reply completes, the first stays held and is not sent

#### Scenario: No Play while a turn runs
- **GIVEN** two messages are held and the user played the first
- **WHEN** its reply is streaming
- **THEN** the other held message shows no Play action
- **AND** once that reply has ended, it shows Play again

#### Scenario: A typed message while the queue is held
- **GIVEN** a message is held and no turn runs
- **WHEN** the user types a new message and presses Enter
- **THEN** the typed message is sent, and the held message stays held

### Requirement: Up and Edit return queued messages to the input
With the caret on the input's first line and no text selected, Up SHALL move every queued message, waiting or held, into the input, in order, separated by a blank line, before any text already in the input, with the caret at the end. Elsewhere in the input, Up SHALL keep its normal behaviour. Edit on a queued message SHALL move only that message into the input in the same way. A message taken back SHALL NOT be sent unless the user sends it again.

#### Scenario: Up takes back the queue
- **GIVEN** "First" and "Second" are queued and the input holds "Third"
- **WHEN** the user presses Up with the caret on the input's first line
- **THEN** the input holds "First", a blank line, "Second", a blank line and "Third", with the caret at the end
- **AND** no queued message is shown

#### Scenario: Up on a middle line
- **GIVEN** a message is queued and the input holds three lines
- **WHEN** the user presses Up with the caret on the second line
- **THEN** the caret moves to the first line, and the message stays queued

#### Scenario: Up with text selected
- **GIVEN** a message is queued and the user has selected text on the input's first line
- **WHEN** the user presses Up
- **THEN** the input behaves as it does without a queue, and the message stays queued

#### Scenario: Edit one queued message
- **GIVEN** "First" and "Second" are queued
- **WHEN** the user chooses Edit on "Second"
- **THEN** the input holds "Second", and "First" stays queued

#### Scenario: Take back, change and queue again
- **GIVEN** a reply is streaming and "Frist" is queued
- **WHEN** the user takes it back with Up, corrects it to "First" and presses Enter
- **THEN** "First" is queued, and "Frist" is not sent

### Requirement: The queue is logged without message text
The plugin SHALL log from `chat-session` when the queue is held, at info, with the number of held messages and how the turn ended. It SHALL log queuing, taking back, sending a queued message and playing a held message at debug, with counts only. No queue log line SHALL contain a message's text or its selection.

#### Scenario: Held after Stop at level info
- **GIVEN** "Log level" is info and two messages are queued
- **WHEN** the user clicks Stop and the turn ends
- **THEN** the log has one `chat-session` info line that the queue is held, with 2 messages and the reason `cancelled`
- **AND** the log holds neither queued message's text
