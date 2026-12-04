## ADDED Requirements

### Requirement: Write cards name the note by its label
A write card SHALL name its note above the diff by the note's label (the shortest unique name without `.md`), linked to the note, with the size of the change; a new note's link SHALL show as unresolved.

#### Scenario: The note named above the diff
- **GIVEN** the vault has `Projects/Plan.md`, the only note named "Plan", and no `Projects/Ideas.md`
- **WHEN** the agent edits two lines of `Projects/Plan.md`, and another call creates `Projects/Ideas.md` with 5 lines
- **THEN** the edit's card names "Plan" as a link to `Projects/Plan`, with the number of lines removed and added
- **AND** the create's card names "Ideas" in the unresolved look, says it is a new note and gives its number of lines
- **AND** neither shows `.md`

### Requirement: Undo notices name the note by its label
Every undo notice that names a note SHALL name it by its label as a link: while the note exists, a click opens it; once it no longer exists, the link SHALL show as unresolved, and a click SHALL NOT create the note but SHALL say that the note was not found. Whether the note exists SHALL be checked when the link is clicked.

#### Scenario: Undo an edit
- **GIVEN** the user allowed an edit of `Projects/Plan.md`
- **WHEN** the user clicks Undo on that card's line, or runs "Undo last agent edit"
- **THEN** a notice says that the agent's edit of "Plan" was undone, with "Plan" as a link that opens the note

#### Scenario: Undo a created note
- **GIVEN** the user allowed the agent to create `Projects/Ideas.md`
- **WHEN** the user clicks Undo on that card's line
- **THEN** a notice says that "Ideas" was moved to the trash, with "Ideas" as a link in the unresolved look
- **AND** when the user clicks "Ideas", no note is created, and a notice says that the note "Ideas" was not found

#### Scenario: The note is gone after the notice was shown
- **GIVEN** a notice says that the agent's edit of "Plan" was undone, with "Plan" as a link
- **WHEN** the user deletes `Projects/Plan.md` and then clicks "Plan" in the notice
- **THEN** no note is created, and a notice says that the note "Plan" was not found

## MODIFIED Requirements

### Requirement: Undo is refused when the note changed since the write
An undo SHALL change the vault only if the note still holds exactly the text the agent wrote. Otherwise it SHALL change nothing and show a notice naming the note by its label as a link and the reason: the note changed since the agent's write, or it no longer exists (the link then in the unresolved look, and a click on it SHALL NOT create the note). The Undo button SHALL stay available, so the user can try again after reverting their own change.

#### Scenario: The user typed in the note after the write
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then typed in the note
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note keeps the user's typing, and a notice says that "Plan" changed since the agent's edit and was not undone, with "Plan" linking to the note

#### Scenario: The note was renamed
- **GIVEN** the agent created `Projects/Ideas.md`, and the user then renamed it
- **WHEN** the user clicks Undo
- **THEN** nothing is moved to the trash, and a notice says that "Ideas" no longer exists, with "Ideas" as a link in the unresolved look
- **AND** clicking "Ideas" creates no note and says that the note was not found
