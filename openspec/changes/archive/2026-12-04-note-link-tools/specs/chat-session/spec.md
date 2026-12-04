## MODIFIED Requirements

### Requirement: A tool call's path to a vault file links to it
When a tool call's main argument names an existing vault file, by path or by a note link, the row and the expanded arguments SHALL link to that file. The row SHALL show a note as its name without `.md` and another file as its shortened path; the expanded arguments SHALL show the argument as written. Any other argument SHALL show as text. Clicking such a link SHALL never create a file: when the file is gone, the chat SHALL say that the file was not found.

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
- **THEN** the chat says the file was not found
- **AND** no file is created
