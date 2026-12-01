# Spec Delta

## MODIFIED Requirements

### Requirement: An answered card shrinks to one line
Once a card is answered, or denied because the turn ended, it SHALL shrink to one line that names the tool and the outcome in the words its call's block uses. Its marker SHALL follow the call's ending, as the block's does. A saved reply SHALL keep only that line, without the call's arguments.

#### Scenario: The outcomes a line names
- **WHEN** a card is answered or denied on the user's behalf
- **THEN** its line reads allowed once, allowed for this session (with its scope), denied by you (with the comment), cancelled (with why: the turn was stopped, the chat was closed, or the conversation was left), or failed because the card could not be shown

#### Scenario: After Allow once
- **WHEN** the user allows a card once
- **THEN** the card becomes one line saying the tool was allowed once

#### Scenario: After Stop
- **GIVEN** a card is open
- **WHEN** the user presses Stop
- **THEN** the card becomes the line "Cancelled: <tool>", and the call's block reads "cancelled: turn stopped"
- **AND** the line shows the muted marker, not the denied icon

#### Scenario: After a restart
- **GIVEN** a reply with an answered card was saved
- **WHEN** the chat shows that reply after a restart
- **THEN** the card shows as its one line, without its arguments

### Requirement: A plugin write that cannot be done is denied without a card
When the plugin cannot prepare a plugin write tool's change before asking, the request SHALL be denied without a card. The agent's feedback SHALL start with "Not a user decision: the plugin refused this call because", followed by the reason, and the block SHALL show as refused by the plugin with "refused: <reason>" on its row. If preparing throws an error, the request SHALL be denied, the block SHALL show as failed, and an error SHALL be logged.

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent edits `Journal/Today.md`
- **THEN** no card opens, the block shows a red cross and "refused: allowed", expanding it shows that the note is outside the allowed folders, and nothing is written
- **AND** the agent's feedback starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Preparing fails
- **WHEN** preparing a write throws an error
- **THEN** the call is denied without a card, its block shows as failed, and an error is logged
