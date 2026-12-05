## MODIFIED Requirements

### Requirement: The reply streams into the chat
While a reply streams, the chat SHALL show the text received so far rendered as Markdown and grow it as more arrives. Finished parts of the text SHALL keep their rendered form while later text arrives. A completed reply SHALL show rendered as Markdown; one without streamed text SHALL show the CLI's final message. While the chat shows the end, it SHALL keep showing it as a reply grows, also when its embeds load later; a user who scrolled up SHALL NOT be pulled down.

#### Scenario: Streaming reply
- **WHEN** the CLI streams a reply in several chunks
- **THEN** the reply message shows the text received so far after each chunk, rendered as Markdown
- **AND** once the reply completes it is shown rendered as Markdown

#### Scenario: A finished paragraph stays rendered
- **GIVEN** a reply has streamed a heading and a finished paragraph, and a second paragraph is still arriving
- **WHEN** more text arrives for the second paragraph
- **THEN** the heading and the first paragraph keep their rendered form, and only the second paragraph changes

#### Scenario: An open code block
- **WHEN** a reply streams a code block whose closing fence has not arrived yet
- **THEN** the received lines show as a code block

#### Scenario: Reply without streamed chunks
- **WHEN** the CLI completes a turn with a final message but sent no streamed text
- **THEN** the reply message shows that final message

#### Scenario: A reply whose embeds load late
- **GIVEN** the chat shows the end of the conversation
- **WHEN** a reply with an image embed and a note embed is shown and the embeds load after its text
- **THEN** once the embeds have loaded, the chat still shows the end of the conversation

#### Scenario: A reopened conversation with embeds in its replies
- **WHEN** the user reopens a conversation whose last replies embed images
- **THEN** once the images have loaded, the chat shows the end of the conversation

#### Scenario: A user who scrolled up stays where they are
- **GIVEN** the user scrolled up to read an earlier message
- **WHEN** a reply's embeds load and the reply grows
- **THEN** the chat stays where the user scrolled to

### Requirement: Closing the chat view ends its sessions
When a chat view closes, including when the plugin unloads, the plugin SHALL deny every open approval card of the view, cancel a turn that is still running and close every session of the view once that turn has ended or after 2 seconds. The reply SHALL keep its text, be saved as cancelled and never as completed, and show its running blocks as cancelled because the chat closed. Other chat views SHALL keep running.

#### Scenario: Close the chat while a reply streams
- **GIVEN** a reply is streaming in a chat view
- **WHEN** the user closes that chat view
- **THEN** the turn is cancelled on the CLI and the view's sessions are closed
- **AND** when the user opens the chat again, the reply shows the text received so far and is marked as cancelled

#### Scenario: Close the chat while a tool runs
- **GIVEN** a tool call of the reply is running in a chat view
- **WHEN** the user closes that chat view
- **THEN** the saved reply shows the tool's block as stopped with "cancelled: chat closed", and is marked as cancelled

#### Scenario: Close the chat while a card is open
- **GIVEN** an approval card is open in a chat view
- **WHEN** the user closes that chat view
- **THEN** the card's call is denied and does not run, and the view's sessions are closed

#### Scenario: The CLI does not confirm the cancel
- **GIVEN** a reply is streaming in a chat view
- **WHEN** the user closes that chat view and the CLI does not confirm the cancel
- **THEN** the view's sessions are closed after 2 seconds, and the reply is saved as cancelled, not as completed

#### Scenario: The plugin unloads while a reply streams
- **GIVEN** a reply is streaming in a chat view
- **WHEN** the plugin unloads
- **THEN** the turn is cancelled and the view's sessions are closed
- **AND** the reply is never saved as completed

#### Scenario: Another chat view keeps running
- **GIVEN** two chat views are open and a reply is streaming in each
- **WHEN** the user closes one of them
- **THEN** the reply in the other view keeps streaming and completes

### Requirement: Starting another conversation ends the running turn
When the user starts a new conversation while a turn of the current conversation runs, with or without an open approval card, the plugin SHALL deny the turn's open approval cards and cancel the turn before the new conversation starts, and close the conversation's session once the turn has ended. The ended reply SHALL stay with the earlier conversation, marked as cancelled, and SHALL NOT appear in the new one. Queued messages SHALL move into the input as with Up and SHALL NOT be sent.

#### Scenario: New conversation while a card waits
- **GIVEN** an approval card is open in the current conversation
- **WHEN** the user starts a new conversation
- **THEN** the card's call is denied and does not run, the earlier turn is marked as cancelled, and the new conversation starts empty

#### Scenario: New conversation while a reply streams
- **GIVEN** a reply is streaming and no approval card is open
- **WHEN** the user starts a new conversation
- **THEN** the turn is cancelled on the CLI and the new conversation starts empty
- **AND** the earlier conversation's saved reply keeps the text received so far and is marked as cancelled
- **AND** once the CLI has confirmed the cancel, the button reads Send and the earlier conversation's session is closed

#### Scenario: New conversation with queued messages
- **GIVEN** a reply is streaming and two messages are queued
- **WHEN** the user starts a new conversation
- **THEN** both messages are in the input, in the order they were queued, separated by a blank line
- **AND** no queued message is shown and neither is sent

### Requirement: Switching to an earlier conversation ends the running turn
When the user switches to an earlier conversation while a turn of the current conversation runs, the plugin SHALL end the turn as it does when the user starts a new conversation: deny the turn's open approval cards and cancel the turn before the other conversation is shown, and close the conversation's session once the turn has ended. The ended reply SHALL stay with the earlier conversation, marked as cancelled. Queued messages SHALL move into the input and SHALL NOT be sent.

#### Scenario: Switch while a reply streams
- **GIVEN** a reply is streaming in "Plan the garden" and "Weekly review" is saved
- **WHEN** the user picks "Weekly review" in the history
- **THEN** the turn is cancelled on the CLI and the chat shows "Weekly review" without the cancelled reply
- **AND** "Plan the garden" keeps the reply's text received so far, marked as cancelled

#### Scenario: Switch while a card waits
- **GIVEN** an approval card is open in the current conversation
- **WHEN** the user switches to an earlier conversation
- **THEN** the card's call is denied and does not run

#### Scenario: Switch with queued messages
- **GIVEN** a reply is streaming and two messages are queued
- **WHEN** the user switches to an earlier conversation
- **THEN** both messages are in the input, in the order they were queued, and neither is sent
