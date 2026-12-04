## ADDED Requirements

### Requirement: An approval card names a vault tool's note by its label
When the main argument of a vault tool's call names a note inside the scope, the approval card SHALL show that argument as the note's label (the shortest unique name without `.md`), linked to the note, and the card's "allowed once" line SHALL end with the same link. The card's arguments SHALL still show the call's arguments as sent.

#### Scenario: A vault tool names a note
- **GIVEN** the vault has `Projects/Plan.md` and no other note named "Plan"
- **WHEN** the agent asks to edit `[[Plan]]`, or `Projects/Plan.md`
- **THEN** the card's first line is "Plan" as a link to `Projects/Plan`, without `.md`
- **AND** the card's arguments show the call's arguments as sent

#### Scenario: After Allow once on a note
- **GIVEN** a card for reading `Projects/Plan.md`, the only note named "Plan"
- **WHEN** the user allows it once
- **THEN** the line ends with "Plan" as a link to `Projects/Plan`, without `.md`

#### Scenario: After a restart
- **GIVEN** a reply with an answered card for reading a note was saved
- **WHEN** the chat shows that reply after a restart
- **THEN** the line names the tool without the note, as before this change

### Requirement: An approval card shows a vault tool's other main argument without `.md`
When the main argument of a vault tool's call names no note inside the scope (a note outside the scope, a link to nothing, or a missing path), the approval card and its "allowed once" line SHALL show the argument as written but without a trailing `.md` (in any case), as plain text and not a link. The card's arguments SHALL still show the call's arguments as sent. Every other tool's main argument SHALL show as written.

#### Scenario: A vault tool names a note outside the scope
- **GIVEN** "Allowed folders" is `Journal` and the vault has `Projects/Plan.md`
- **WHEN** a card shows for a vault tool whose main argument is `[[Plan]]`
- **THEN** the card's first line is `[[Plan]]` as written, not a link, and does not name `Projects/Plan.md`

#### Scenario: A vault tool names a path outside the scope
- **GIVEN** "Allowed folders" is `Journal`
- **WHEN** a card shows for a vault tool whose main argument is `Projects/Plan.md`
- **THEN** the card's first line is "Projects/Plan" as plain text, not a link
- **AND** the card's arguments show `Projects/Plan.md` as sent

#### Scenario: Another tool's main argument
- **WHEN** the agent asks to fetch `https://example.com`
- **THEN** the card's first line is `https://example.com` as written
