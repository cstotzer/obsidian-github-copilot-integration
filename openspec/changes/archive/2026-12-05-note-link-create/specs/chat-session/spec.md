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

### Requirement: A tool call's path to a note that does not exist shows the note's label
When a tool call's main argument is a path inside the vault folder to a note (`.md`) that does not exist, and the vault tools' scope allows that path, the row SHALL show the note's label as a link in the unresolved look, and a click on it SHALL NOT create the note. A create given a link SHALL show the note its card names in the same way. Once the note exists, the row SHALL link to it the next time it is updated or drawn. The expanded arguments SHALL show the argument as written.

#### Scenario: A note the agent asks to create, before the card is answered
- **GIVEN** the vault has no note named "New" and no `Ideas/New.md`
- **WHEN** the agent asks to create `Ideas/New.md` and its card waits for an answer
- **THEN** the row shows "New" as a link in the unresolved look, without `.md`
- **AND** when the user clicks "New", the chat says that the note "New" was not found, and no note is created
- **AND** the expanded arguments show `Ideas/New.md`

#### Scenario: The note is created
- **GIVEN** the row of a call that creates `Ideas/New.md` shows "New" in the unresolved look
- **WHEN** the user allows the call and the note is created
- **THEN** the row shows "New" as a link that opens `Ideas/New.md`

#### Scenario: The create is denied
- **GIVEN** the row of a call that creates `Ideas/New.md` shows "New" in the unresolved look
- **WHEN** the user denies the call
- **THEN** the row still shows "New" in the unresolved look, and a click on it creates no note

#### Scenario: A link the agent asks to create
- **GIVEN** the vault has no note named "Ideas", and the card of the agent's create of `[[Ideas]]` names "Ideas" as a new note in `Inbox`
- **WHEN** the card waits for an answer, and again after the user denies it
- **THEN** the row shows "Ideas" as a link in the unresolved look, without brackets
- **AND** when the user clicks "Ideas", the chat says that the note "Ideas" was not found, and no note is created
- **AND** the expanded arguments show `[[Ideas]]`

#### Scenario: A link the agent creates
- **GIVEN** the row of a create of `[[Ideas]]` shows "Ideas" in the unresolved look, and its card names `Inbox`
- **WHEN** the user allows the call and the note is created
- **THEN** the row shows "Ideas" as a link that opens `Inbox/Ideas.md`

#### Scenario: A link refused before a card
- **GIVEN** the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas#Goals]]` and the call is refused
- **THEN** the row shows "Ideas" as text, not a link, without brackets
