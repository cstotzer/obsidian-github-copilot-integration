## ADDED Requirements

### Requirement: The last reply offers Regenerate
The conversation's last message, when it is a reply that has ended in any way, SHALL offer a Regenerate icon after Copy and Insert, shown like them, also when the reply has no text of its own. No other message SHALL offer it, and no reply SHALL offer it while it streams or while a turn runs in that chat view.

#### Scenario: The last reply of three turns
- **GIVEN** a conversation with three completed turns
- **WHEN** the user moves the pointer over the third reply
- **THEN** it shows Copy, Insert and Regenerate, and hovering Regenerate shows the tooltip "Regenerate"
- **AND** the first and second replies offer no Regenerate

#### Scenario: A cancelled last reply without text
- **GIVEN** the last reply was cancelled before any text arrived
- **WHEN** the user moves the pointer over it
- **THEN** it offers Regenerate and no Copy or Insert

#### Scenario: No Regenerate while a turn runs
- **GIVEN** a reply is streaming in the conversation
- **THEN** no reply of the conversation offers Regenerate
- **AND** once the turn has ended, the new last reply offers Regenerate

#### Scenario: A last user message without a reply
- **GIVEN** a saved conversation whose last message is a user message without a reply
- **THEN** no message offers Regenerate

#### Scenario: Restored conversation
- **GIVEN** a saved conversation whose last message is a completed reply
- **WHEN** the chat opens after a restart
- **THEN** that reply offers Regenerate

### Requirement: Regenerate replaces the last reply with a new one
Clicking Regenerate SHALL have Copilot forget the reply and its user message, then remove both from the conversation in every chat view and send the same user message again as an ordinary send with the current model. It SHALL NOT ask first unless Copilot's memory is reset, and SHALL NOT change the input or queued messages.

#### Scenario: Regenerate the last reply
- **GIVEN** a conversation of three turns whose first prompt said "My cat is called Miso"
- **WHEN** the user clicks Regenerate on the third reply
- **THEN** the chat shows the first two turns, then the third prompt again with a new reply, and the old third reply is gone
- **AND** when the user then asks "What is my cat called?", the reply can name Miso

#### Scenario: A draft in the input
- **GIVEN** the input holds unsent text
- **WHEN** the user clicks Regenerate on the last reply
- **THEN** the input still holds the same text after the new reply has started

#### Scenario: Another chat view shows the conversation
- **GIVEN** two chat views show the same conversation
- **WHEN** the user clicks Regenerate in one of them
- **THEN** the other view shows the conversation without the removed reply

#### Scenario: Queued messages stay
- **GIVEN** a message is held in the queue and no turn runs
- **WHEN** the user clicks Regenerate on the last reply
- **THEN** the held message stays held

### Requirement: A regenerate Copilot does not confirm changes nothing
When Copilot does not confirm that it forgot the turn, the plugin SHALL remove no message, SHALL send nothing, and SHALL show a notice that the reply could not be regenerated because Copilot did not rewind the conversation. When Copilot is not running, the notice SHALL say so, as a message sent then would. A message the user sent while the regenerate waited for Copilot SHALL then be held in the queue, as after a turn that does not complete, and SHALL NOT be sent automatically.

#### Scenario: Copilot is busy
- **GIVEN** the conversation's session is busy with a turn started in another chat view
- **WHEN** the user clicks Regenerate on the last reply
- **THEN** the conversation keeps all its messages, nothing is sent, and a notice says the reply could not be regenerated

#### Scenario: Copilot is not running
- **GIVEN** Copilot is stopped
- **WHEN** the user clicks Regenerate on a reply sent in the current session
- **THEN** the conversation keeps all its messages, and a notice says that Copilot is not running

#### Scenario: A message sent while the rewind ran
- **GIVEN** the user clicked Regenerate on the last reply and sent a message while Copilot was rewinding
- **WHEN** Copilot does not confirm the rewind
- **THEN** the message is held in the queue with Play, and nothing is sent

### Requirement: Regenerating a reply Copilot cannot rewind to resets Copilot's memory
When Copilot cannot rewind to the reply's user message by what the message records (sent before editing existed, in an earlier session, or in a session whose memory was already reset), Regenerate SHALL still be offered and SHALL resend the message in a new session. When earlier messages exist, it SHALL first ask in a dialog that says Copilot's memory of this conversation is reset, with a warning-style confirm button; Cancel SHALL change nothing.

#### Scenario: A reply from before editing existed
- **GIVEN** a conversation saved before editing existed, with two turns
- **WHEN** the user clicks Regenerate on the second reply
- **THEN** a dialog says that Copilot's memory of this conversation is reset
- **AND** after confirming, the second prompt is sent again in a new session and its reply starts with the divider "Copilot no longer has the earlier turns of this conversation"

#### Scenario: The only turn
- **GIVEN** a conversation saved before editing existed, with one turn
- **WHEN** the user clicks Regenerate on its reply
- **THEN** no dialog opens, the prompt is sent again in a new session, and the reply has no divider

#### Scenario: Cancel
- **GIVEN** the reset dialog of a regenerate is open
- **WHEN** the user clicks Cancel or presses Escape
- **THEN** the conversation and Copilot's session are unchanged and nothing is sent

### Requirement: A regenerate whose session can no longer be resumed continues as a reset
When Copilot answers a regenerate's rewind that the message's session can no longer be resumed, the plugin SHALL continue without asking: it SHALL reset Copilot's memory of the conversation, remove the reply and its user message, and send the message again in a new session.

#### Scenario: The session is gone
- **GIVEN** a conversation of two turns sent in the current session, whose session Copilot can no longer resume
- **WHEN** the user clicks Regenerate on the second reply
- **THEN** no dialog opens, the second prompt is sent again in a new session, and its reply starts with the divider "Copilot no longer has the earlier turns of this conversation"
