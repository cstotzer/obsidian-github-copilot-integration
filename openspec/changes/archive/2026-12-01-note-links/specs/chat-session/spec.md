## RENAMED Requirements

- FROM: `### Requirement: Links in a reply open their note`
- TO: `### Requirement: Links to notes in the chat behave as in Obsidian`

## MODIFIED Requirements

### Requirement: Links to notes in the chat behave as in Obsidian
A note link in a chat message, from the user or the agent, SHALL look and act as in Obsidian's reading view: wikilinks, embeds, and in replies Markdown links to a vault note. Links SHALL resolve from the vault root, live and reopened, whatever note is active. Cmd/Ctrl-click or a middle click SHALL open a new tab. With page preview on, hovering SHALL show the preview as in Obsidian's own views.

#### Scenario: Click a note link
- **GIVEN** a reply contains a link to the note "SQL Guide"
- **WHEN** the user clicks the link
- **THEN** the note "SQL Guide" opens in the current tab

#### Scenario: A link with an alias
- **GIVEN** a reply contains a link to the note "Projects/Plan" shown as "the plan"
- **THEN** the reply shows "the plan" as a link
- **AND** clicking it opens "Projects/Plan"

#### Scenario: A link to a heading or a block
- **GIVEN** a reply contains a link to the heading "Agenda" of the note "Meeting notes", and one to a block of that note
- **WHEN** the user clicks either link
- **THEN** "Meeting notes" opens at that heading or block

#### Scenario: An embedded note
- **GIVEN** a reply embeds the note "Plan"
- **WHEN** the user clicks the embed
- **THEN** the note "Plan" opens

#### Scenario: A Markdown link to a note in a reply
- **GIVEN** a reply contains a Markdown link to `Folder/My%20Note.md` and the vault has the note "Folder/My Note.md"
- **WHEN** the user clicks the link
- **THEN** "Folder/My Note.md" opens

#### Scenario: Open in a new tab
- **GIVEN** a message contains a link to a note
- **WHEN** the user clicks it with Cmd/Ctrl held, or with the middle mouse button
- **THEN** the note opens in a new tab

#### Scenario: Preview on hover
- **GIVEN** page preview is on and a message contains a link to a note
- **WHEN** the user hovers the link with Cmd/Ctrl held
- **THEN** the note's preview is shown

#### Scenario: A reopened conversation with another note active
- **GIVEN** a saved reply links "Plan", and the vault has both "Plan.md" and "Archive/Plan.md"
- **WHEN** the user reopens the conversation while a note in "Archive" is active and clicks the link
- **THEN** the same note opens as when the reply was first shown, resolved from the vault root and not from the active note

#### Scenario: An external link
- **GIVEN** a reply contains a link to `https://obsidian.md`
- **WHEN** the user clicks it
- **THEN** it behaves as an external link in Obsidian and opens no note

### Requirement: Tool calls show as compact blocks that expand
Each tool call SHALL show as one row with its status (running, succeeded, failed, denied, stopped), its name, its title or a short summary of its arguments, the MCP server for an MCP tool, and its duration once it ends. Clicking the row, outside a link in it, SHALL expand it to show the arguments, with the main argument first, and the output. Output longer than the display limit SHALL be cut and offer "Show all". Output that is a diff SHALL show as a diff.

#### Scenario: A running tool
- **WHEN** the agent starts a tool call
- **THEN** a row with a running status, the tool's name and its title appears in the reply

#### Scenario: Expand a finished call
- **GIVEN** a tool call has succeeded
- **WHEN** the user clicks its row
- **THEN** the row expands and shows the call's arguments and its output
- **AND** clicking the row again collapses it

#### Scenario: Long output
- **GIVEN** an expanded tool call whose output is longer than the display limit
- **THEN** the output is cut and a "Show all" control is shown
- **AND** clicking "Show all" shows the whole output

#### Scenario: An MCP tool
- **WHEN** the agent calls a tool of an MCP server
- **THEN** the row names the MCP server next to the tool

#### Scenario: A click on a link in the row
- **GIVEN** a collapsed tool row whose path links to a file
- **WHEN** the user clicks the link
- **THEN** the file opens and the row stays collapsed

### Requirement: Chat sessions are told to suggest content, not change files
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian, that it provides suggestions, explanations and content the user can use, and that it never creates, modifies or saves files itself but provides modified content for the user to review and apply. The system message SHALL also tell the model that when it mentions a note in the vault, it links it as a wikilink with the note's vault path.

#### Scenario: Ask for an edit
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files

#### Scenario: Notes are named by links
- **WHEN** a chat session is created
- **THEN** its system message tells the model to link each vault note it mentions as a wikilink with the note's vault path

## ADDED Requirements

### Requirement: A link to a note that does not exist shows as unresolved
A note link in a chat message whose note does not exist SHALL show as unresolved, as in Obsidian, and clicking it SHALL create the note and open it, as in reading view. A link's resolved or unresolved look SHALL reflect the vault when the message was shown; a click SHALL act on the vault as it is when clicked.

#### Scenario: A link to a note that does not exist
- **GIVEN** the vault has no note "Ideas"
- **WHEN** a reply or the user's message contains a link to "Ideas"
- **THEN** the link shows as unresolved, as in Obsidian
- **AND** clicking it creates the note "Ideas" and opens it

#### Scenario: The note is created after the message was shown
- **GIVEN** a reply shows an unresolved link to "Ideas"
- **WHEN** the note "Ideas" is created and the user then clicks the link
- **THEN** the existing note "Ideas" opens and no second note is created
- **AND** when the conversation is shown again, the link shows as resolved

### Requirement: The user's message shows its wikilinks as links
The user's message SHALL stay plain text, without Markdown formatting. Each wikilink in it, with or without an alias, a heading or a block, and each embed SHALL show as a note link that looks and acts as the same link in a reply, including the unresolved look for a note that does not exist. An embed SHALL show as a link, not as the note's content. A wikilink inside backticks, and Markdown link syntax, SHALL stay as typed.

#### Scenario: A wikilink in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "See [[Plan]] and *this*"
- **THEN** the message shows "Plan" as a link to the note "Plan"
- **AND** "*this*" shows as typed, with its asterisks and without emphasis

#### Scenario: An alias in the user's message
- **WHEN** the user sends "Read [[Projects/Plan|the plan]]" and the vault has "Projects/Plan.md"
- **THEN** the message shows "the plan" as a link to "Projects/Plan"

#### Scenario: A link to a missing note in the user's message
- **GIVEN** the vault has no note "Ideas"
- **WHEN** the user sends "Maybe [[Ideas]]"
- **THEN** "Ideas" shows as an unresolved link, as in a reply

#### Scenario: A wikilink in backticks
- **WHEN** the user sends "Type `[[Plan]]` to link"
- **THEN** "`[[Plan]]`" shows as typed and is not a link

#### Scenario: An embed in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "![[Plan]]"
- **THEN** the message shows "Plan" as a link to the note, not the note's content

### Requirement: A tool call's path to a vault file links to it
When a tool call's main argument is a path that names an existing file in the vault, the path SHALL show as a link to that file in the tool's row and in its expanded arguments. A path that names no existing vault file, or lies outside the vault folder, SHALL show as text, as before. Clicking such a link SHALL never create a file: when the file was removed after the row was shown, the chat SHALL say that the file was not found.

#### Scenario: A tool reads a vault note
- **GIVEN** the vault has "notes/today.md"
- **WHEN** the agent calls a tool with that path as its main argument
- **THEN** the row's shortened path is a link to "notes/today.md"
- **AND** clicking it opens the note without expanding the row

#### Scenario: A path outside the vault
- **WHEN** the agent calls a tool with a path outside the vault folder
- **THEN** the row shows the shortened path as text

#### Scenario: The file was removed after the row was shown
- **GIVEN** a tool row links "notes/today.md"
- **WHEN** the file is deleted and the user then clicks the link
- **THEN** the chat says the file was not found
- **AND** no file is created
