# Spec Delta

## ADDED Requirements

### Requirement: A plugin write that cannot be done is denied without a card
When the plugin cannot prepare a plugin write tool's change before asking (for example a path outside the scope or a passage that does not match), the request SHALL be denied without a card. The feedback to the agent SHALL start with "Not a user decision: the plugin refused this call because", followed by the reason, and the call's block SHALL show as denied with that reason. If preparing throws an error, the request SHALL be denied and an error logged.

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent edits `Journal/Today.md`
- **THEN** no card opens, the block shows as denied with the reason that the note is outside the allowed folders, and nothing is written
- **AND** the agent's feedback starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Preparing fails
- **WHEN** preparing a write throws an error
- **THEN** the call is denied without a card, and an error is logged

### Requirement: A card from a sub-agent names the sub-agent
An approval card for a call that a sub-agent made SHALL name that sub-agent, open and in its one line, besides showing inside the sub-agent's block. A saved reply SHALL keep the name in the one line.

#### Scenario: A sub-agent's write
- **GIVEN** the user allowed a sub-agent "Tidy notes" to start
- **WHEN** that sub-agent edits a note
- **THEN** the write's card shows inside the sub-agent's block and names "Tidy notes"
- **AND** after Allow once, its one line still names "Tidy notes"
