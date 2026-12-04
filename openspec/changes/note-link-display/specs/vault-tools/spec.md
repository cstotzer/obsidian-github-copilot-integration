## ADDED Requirements

### Requirement: Write cards and undo notices name the note by its label
A write card SHALL name its note above the diff by the note's label (the shortest unique name without `.md`), linked to the note, with the size of the change; a new note's link SHALL show as unresolved. Every undo notice that names a note SHALL name it by its label: as a link while the note exists, as plain text once it no longer exists, so that no click creates it again.

#### Scenario: The note named above the diff
- **GIVEN** the vault has `Projects/Plan.md`, the only note named "Plan", and no `Projects/Ideas.md`
- **WHEN** the agent edits two lines of `Projects/Plan.md`, and another call creates `Projects/Ideas.md` with 5 lines
- **THEN** the edit's card reads "Plan · 2 lines removed, 2 added" with "Plan" linking to `Projects/Plan`
- **AND** the create's card reads "Ideas · new note · 5 lines" with "Ideas" in the unresolved look
- **AND** neither shows `.md`

#### Scenario: Undo an edit
- **GIVEN** the user allowed an edit of `Projects/Plan.md`
- **WHEN** the user clicks Undo on that card's line, or runs "Undo last agent edit"
- **THEN** a notice reads "Undid the agent's edit of Plan." with "Plan" as a link that opens the note

#### Scenario: Undo a created note
- **GIVEN** the user allowed the agent to create `Projects/Ideas.md`
- **WHEN** the user clicks Undo on that card's line
- **THEN** a notice reads "Moved Ideas to the trash." with "Ideas" as plain text

## MODIFIED Requirements

### Requirement: Undo is refused when the note changed since the write
An undo SHALL change the vault only if the note still holds exactly the text the agent wrote. Otherwise it SHALL change nothing and show a notice naming the note by its label and the reason: the note changed since the agent's write (the label a link to the note), or it no longer exists (the label as plain text). The Undo button SHALL stay available, so the user can try again after reverting their own change.

#### Scenario: The user typed in the note after the write
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then typed in the note
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note keeps the user's typing, and a notice says that "Plan" changed since the agent's edit and was not undone, with "Plan" linking to the note

#### Scenario: The note was renamed
- **GIVEN** the agent created `Projects/Ideas.md`, and the user then renamed it
- **WHEN** the user clicks Undo
- **THEN** nothing is moved to the trash, and a notice says that "Ideas" no longer exists, as plain text
