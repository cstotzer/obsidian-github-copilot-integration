## ADDED Requirements

### Requirement: Switching to an earlier conversation ends the running turn
When the user switches to an earlier conversation while a turn of the current conversation runs, the plugin SHALL end the turn as it does when the user starts a new conversation: deny the turn's open approval cards, cancel the turn and close the conversation's session before the other conversation is shown. The ended reply SHALL stay with the earlier conversation, marked as cancelled. Queued messages SHALL move into the input and SHALL NOT be sent.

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
