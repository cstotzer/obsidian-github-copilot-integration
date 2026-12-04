## ADDED Requirements

### Requirement: A note the plugin shows is named by its shortest unique label and links to its full path
On the cards, undo notices, tool row, context chips (restore chip included), labels under a message and a queued message's selection, the plugin SHALL name a vault note by its label, linked to its full path from the vault root. The label SHALL be the file name without `.md`, with folder parts added from the right only while another note has the same name, ignoring case, and SHALL NOT depend on Obsidian's "New link format". Raw tool input and output and log lines are not affected.

#### Scenario: A note with a unique name
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and no other note named "Pipapo"
- **WHEN** the plugin names that note
- **THEN** it shows "Pipapo" as a link to `Tools/File Formats/Pipapo`, without `.md`

#### Scenario: Two notes with the same name
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and `Archive/Pipapo.md`
- **WHEN** the plugin names each of them
- **THEN** it shows "File Formats/Pipapo" and "Archive/Pipapo", each linking to its own full path

#### Scenario: Names that differ only in case
- **GIVEN** the vault has `A/Plan.md` and `B/plan.md`
- **WHEN** the plugin names `A/Plan.md`
- **THEN** it shows "A/Plan"

#### Scenario: A note that does not exist yet
- **GIVEN** the vault has `Projects/Plan.md` and no `Ideas/Plan.md`
- **WHEN** the plugin names `Ideas/Plan.md`
- **THEN** it shows "Ideas/Plan" in the unresolved look, linking to `Ideas/Plan`

#### Scenario: A note at the vault root that another note's name ends with
- **GIVEN** the vault has `Plan.md` and `Archive/Plan.md`
- **WHEN** the plugin names both
- **THEN** it shows "Plan" for `Plan.md` and "Archive/Plan" for `Archive/Plan.md`, and each link opens its own note

#### Scenario: The link behaves as other note links in the chat
- **GIVEN** page preview is on and the plugin shows a note's label as a link in the chat
- **WHEN** the user hovers it with Cmd/Ctrl held, clicks it, or clicks it with Cmd/Ctrl held
- **THEN** the note's preview shows, the note opens, or the note opens in a new tab

#### Scenario: A same-named note appears while a label is on screen
- **GIVEN** the chat shows the label "Pipapo" for `Tools/File Formats/Pipapo.md`
- **WHEN** the user creates `Archive/Pipapo.md` and then clicks the label
- **THEN** `Tools/File Formats/Pipapo.md` opens
- **AND** when that part of the chat is drawn again, it shows "File Formats/Pipapo"

### Requirement: A link to a note that does not exist never creates it
On the surfaces named in "A note the plugin shows is named by its shortest unique label and links to its full path", a note that does not exist SHALL show as unresolved, and a click on its link SHALL NOT create the note, unless a later change says otherwise. Instead, a notice SHALL say that the note was not found, naming it by its label as plain text.

#### Scenario: A link to a note that does not exist
- **GIVEN** the plugin shows `Ideas/Plan.md`, which does not exist, as an unresolved link
- **WHEN** the user clicks it
- **THEN** the chat says that the note was not found
- **AND** no note is created

### Requirement: A tool call's path to a note that does not exist shows the note's label
When a tool call's main argument is a path inside the vault folder to a note (`.md`) that does not exist, and the vault tools' scope allows that path, the row SHALL show the note's label as a link in the unresolved look, and a click on it SHALL NOT create the note. Once the note exists, the row SHALL link to it the next time it is updated or drawn. The expanded arguments SHALL show the argument as written.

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

### Requirement: A tool call's path to a note the vault tools may not use shows without `.md`
When a tool call's main argument is a path inside the vault folder to a note (`.md`) that does not exist, and the vault tools' scope refuses that path (outside "Allowed folders", the trash, the config folder), the row SHALL show the argument without `.md`, as text and not a link. The expanded arguments SHALL show the argument as written.

#### Scenario: A path in the trash
- **WHEN** the agent calls a tool with `.trash/Old.md` as its main argument, and no file is there
- **THEN** the row shows ".trash/Old" as text, not a link, without `.md`
- **AND** the expanded arguments show `.trash/Old.md`

## MODIFIED Requirements

### Requirement: A tool call's path to a vault file links to it
When a tool call's main argument names an existing vault file, by path or by a note link, the row and the expanded arguments SHALL link to that file. The row SHALL show a note by its label and another file as its shortened path; the expanded arguments SHALL show the argument as written. Other arguments SHALL show as text, except a path to a missing note. Clicking such a link SHALL never create a file: when the file is gone, the chat SHALL say that the note or file was not found.

#### Scenario: A tool reads a vault note
- **GIVEN** the vault has "notes/today.md"
- **WHEN** the agent calls a tool with "notes/today.md" as its main argument
- **THEN** the row shows "today" as a link to "notes/today.md"
- **AND** clicking it opens the note without expanding the row
- **AND** the expanded arguments show "notes/today.md"

#### Scenario: A tool reads a vault note by its link
- **GIVEN** the vault has "notes/today.md", and Obsidian resolves `[[today]]` to it
- **WHEN** the agent calls a tool with `[[today|the day]]` as its main argument
- **THEN** the row shows "today" as a link to "notes/today.md", without brackets and without "the day"
- **AND** the expanded arguments show `[[today|the day]]`

#### Scenario: A tool reads one of two notes with the same name
- **GIVEN** the vault has "notes/today.md" and "archive/today.md"
- **WHEN** the agent calls a tool with "notes/today.md" as its main argument
- **THEN** the row shows "notes/today" as a link to "notes/today.md"

#### Scenario: A tool reads a vault file that is not a note
- **GIVEN** the vault has "assets/photo.png"
- **WHEN** the agent calls a tool with that path as its main argument
- **THEN** the row's shortened path is a link to "assets/photo.png"

#### Scenario: A path outside the vault
- **WHEN** the agent calls a tool with a path outside the vault folder
- **THEN** the row shows the shortened path as text

#### Scenario: A link to nothing
- **WHEN** the agent calls a tool with `[[Missing]]` as its main argument, and no note resolves from it
- **THEN** the row shows `[[Missing]]` as text

#### Scenario: The file was removed after the row was shown
- **GIVEN** a tool row links "notes/today.md"
- **WHEN** the file is deleted and the user then clicks the link
- **THEN** the chat says that the note was not found, naming it by its label "today" as text
- **AND** no file is created

#### Scenario: A file that is not a note was removed after the row was shown
- **GIVEN** a tool row links "assets/photo.png"
- **WHEN** the file is deleted and the user then clicks the link
- **THEN** the chat says that the file was not found, naming it by its path "assets/photo.png"
- **AND** no file is created
