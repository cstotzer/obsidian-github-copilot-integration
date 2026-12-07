## MODIFIED Requirements

### Requirement: The last reply offers Regenerate
The conversation's last message, command blocks after it not counted, when it is a reply that has ended in any way, SHALL offer a Regenerate icon after Copy and Insert, shown like them, also when the reply has no text of its own. No other message SHALL offer it, and no reply SHALL offer it while it streams or while a turn runs in that chat view.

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

#### Scenario: A command block after the last reply
- **GIVEN** a conversation of two completed turns followed by a /help block
- **WHEN** the user moves the pointer over the second reply
- **THEN** it offers Regenerate
- **AND** clicking it removes the second turn and the /help block, and sends the second prompt again
