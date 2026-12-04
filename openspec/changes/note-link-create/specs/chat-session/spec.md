## MODIFIED Requirements

### Requirement: Paths to missing notes in a reply show as unresolved links
In a reply, its expanded reasoning and the todo list, the chat SHALL show a `.md` path inside the vault to a note that does not exist as an unresolved link named by its shortest unique label, without `.md`, when the path is a code span's only content or stands in prose without spaces. A click on such a link SHALL create the note and open it, as a click on an unresolved link in a reply does, in the reply, the reasoning and the todo list alike.

#### Scenario: A path to a note that does not exist
- **GIVEN** the vault has no `Ideas/New.md` and no `Ideas/Other idea.md`
- **WHEN** a reply says "see Ideas/New.md" and "see `Ideas/Other idea.md`"
- **THEN** the reply shows "New" and "Other idea" as unresolved links, without `.md`
- **AND** each looks and acts as an unresolved note link the agent wrote

#### Scenario: A path to a missing note in reasoning or a todo item
- **GIVEN** the vault has no `Ideas/New.md`
- **WHEN** a todo item is "Write `Ideas/New.md`" and the user clicks "New"
- **THEN** "New" shows as an unresolved link, and the click creates `Ideas/New.md` and opens it, as the same link in a reply would

#### Scenario: The note was created after the todo item was shown
- **GIVEN** a todo item shows "New" as an unresolved link to `Ideas/New`
- **WHEN** `Ideas/New.md` is created and the user then clicks "New"
- **THEN** the existing note opens and no second note is created

#### Scenario: A missing note on a card still is not created
- **GIVEN** an undo notice names "Ideas", which no longer exists
- **WHEN** the user clicks "Ideas"
- **THEN** a notice says that the note was not found, and no note is created
