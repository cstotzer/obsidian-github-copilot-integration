## ADDED Requirements

### Requirement: The user's message offers Edit
Each user message of a conversation SHALL offer an Edit icon next to Copy, with a name that assistive technology reads and a tooltip that names it, shown like Copy. While a turn runs in that conversation, no user message SHALL offer Edit. A queued message SHALL NOT be affected by Edit on a sent message.

#### Scenario: Edit on a sent message
- **GIVEN** a conversation with a completed turn
- **WHEN** the user moves the pointer over their message
- **THEN** the message shows Copy and Edit, and hovering Edit shows the tooltip "Edit"

#### Scenario: No Edit while a turn runs
- **GIVEN** a reply is streaming in the conversation
- **THEN** none of the conversation's user messages offers Edit
- **AND** once the turn has ended, they offer Edit again

#### Scenario: Restored conversation
- **GIVEN** a saved conversation
- **WHEN** the chat opens after a restart
- **THEN** each of its user messages offers Edit

### Requirement: Edit asks before it removes messages
Edit SHALL first ask in a dialog that says how many messages after the edited one are removed with it, that Copilot forgets them and that this cannot be undone, with Cancel and a warning-style confirm button. It SHALL ask every time. When the input holds text, the dialog SHALL say that the text will be replaced. It SHALL say that the agent's note edits from those turns stay in the notes. Cancel SHALL change nothing.

#### Scenario: Edit the middle message of three
- **GIVEN** a conversation with three turns
- **WHEN** the user clicks Edit on the second user message
- **THEN** a dialog says that this message and the 3 messages after it are removed and that Copilot forgets them
- **AND** its confirm button uses the warning style

#### Scenario: A draft in the input
- **GIVEN** the input holds unsent text
- **WHEN** the user clicks Edit on a message
- **THEN** the dialog also says that the text in the input will be replaced

#### Scenario: Cancel
- **GIVEN** the edit dialog is open
- **WHEN** the user clicks Cancel or presses Escape
- **THEN** the conversation, the input and Copilot's session are unchanged

### Requirement: Edit removes the message and the ones after it and returns its text to the input
After the user confirms, the plugin SHALL have Copilot forget the edited message and every later turn, and only then SHALL remove the edited message and every later message from the conversation. The edited message's text, as typed, SHALL then replace the input, which SHALL get focus with the caret at the end. Every chat view showing the conversation SHALL show it without the removed messages. Sending the text SHALL be an ordinary send.

#### Scenario: Edit and send again
- **GIVEN** a conversation of three turns in which the second prompt said "My cat is called Miso"
- **WHEN** the user edits the second message, confirms, changes the text to "My cat is called Nori" and sends it
- **THEN** the chat shows the first turn and then the new turn, and the removed turns are gone
- **AND** when the user then asks "What is my cat called?", the reply can name Nori and does not know Miso

#### Scenario: The text goes back as typed
- **GIVEN** the user sent "Use **bold** here", shown with "bold" in bold
- **WHEN** the user edits that message and confirms
- **THEN** the input holds "Use **bold** here", has focus, and the caret is at the end

#### Scenario: Another chat view shows the conversation
- **GIVEN** two chat views show the same conversation
- **WHEN** the user edits a message in one of them and confirms
- **THEN** both views show the conversation without the removed messages

#### Scenario: Queued messages stay
- **GIVEN** a message is held in the queue and no turn runs
- **WHEN** the user edits a sent message and confirms
- **THEN** the held message stays held

### Requirement: An edit Copilot does not confirm changes nothing
When Copilot does not confirm that it forgot the turns, the plugin SHALL remove no message, SHALL leave the input as it was, and SHALL show a notice that the message could not be edited because Copilot did not rewind the conversation. When Copilot is not running, the notice SHALL say so, as a message sent then would.

#### Scenario: Copilot is busy
- **GIVEN** the conversation's session is still busy with work of its own
- **WHEN** the user edits a message and confirms
- **THEN** the conversation keeps all its messages, the input is unchanged, and a notice says the message could not be edited

#### Scenario: Copilot is not running
- **GIVEN** Copilot is stopped
- **WHEN** the user edits a message sent in the current session and confirms
- **THEN** the conversation keeps all its messages, and a notice says that Copilot is not running

### Requirement: Editing a message Copilot cannot rewind to resets Copilot's memory
A user message that Copilot cannot rewind to, because it was sent before this feature or in an earlier session of the conversation, or because that session can no longer be resumed, SHALL still offer Edit. Its dialog SHALL say that Copilot's memory of this conversation is reset. On confirm, the plugin SHALL remove the message and the later ones and return its text to the input as for any edit, and the conversation's next message SHALL run in a new session.

#### Scenario: A message from before this feature
- **GIVEN** a conversation saved before this feature, with two turns
- **WHEN** the user clicks Edit on the second message
- **THEN** the dialog says that Copilot's memory of this conversation is reset
- **AND** after confirming, the second turn is removed and its text is in the input

#### Scenario: The next message after a reset
- **GIVEN** the user confirmed an edit that resets Copilot's memory, and an earlier turn remains
- **WHEN** the user sends the text
- **THEN** it runs in a new session, and the reply starts with the divider "Copilot no longer has the earlier turns of this conversation"

#### Scenario: A reset edit while Copilot is stopped
- **GIVEN** Copilot is stopped
- **WHEN** the user edits a message from before this feature and confirms
- **THEN** the messages are removed and the text is in the input
