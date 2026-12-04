## ADDED Requirements

### Requirement: A tool call's note link links to its note
When a tool call's main argument is a note link (`[[…]]`) that resolves from the vault root to an existing note, the tool's row SHALL show the link as written and link it to that note. A link that resolves to nothing SHALL show as text. Clicking it SHALL behave as clicking a tool call's path link.

#### Scenario: A tool reads a note by its link
- **GIVEN** the vault has "notes/today.md", and Obsidian resolves `[[today]]` to it
- **WHEN** the agent calls a tool with `[[today]]` as its main argument
- **THEN** the row shows `[[today]]` as a link to "notes/today.md"
- **AND** clicking it opens the note without expanding the row

#### Scenario: A link to nothing
- **WHEN** the agent calls a tool with `[[Missing]]` as its main argument, and no note resolves from it
- **THEN** the row shows `[[Missing]]` as text
