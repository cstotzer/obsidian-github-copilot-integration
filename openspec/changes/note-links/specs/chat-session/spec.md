## RENAMED Requirements

- FROM: `### Requirement: Links in a reply open their note`
- TO: `### Requirement: Links to notes in the chat open their note`

## MODIFIED Requirements

### Requirement: Links to notes in the chat open their note
A link to an existing note in a chat message, from the user or the agent, SHALL open that note when clicked. Links SHALL resolve from the vault root, the same way when a message is shown live and when a saved conversation is reopened, whatever note is active. A click with Cmd/Ctrl, or with the middle mouse button, SHALL open the note in a new tab. When page preview is on, hovering a note link SHALL show its preview under the same rule as in Obsidian's own views.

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

#### Scenario: A Markdown link to a vault path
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
Each tool call SHALL show as one row with its status (running, succeeded, failed, denied, stopped), its name, its title or a short summary of its arguments, the MCP server for an MCP tool, and its duration once it ends. Clicking the row, outside a note link in it, SHALL expand it to show the arguments, with the main argument first, and the output. Output longer than the display limit SHALL be cut and offer "Show all". Output that is a diff SHALL show as a diff.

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

#### Scenario: A click on a note link in the row
- **GIVEN** a collapsed tool row whose path links to a note
- **WHEN** the user clicks the link
- **THEN** the note opens and the row stays collapsed

### Requirement: Chat sessions are told to suggest content, not change files
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian, that it provides suggestions, explanations and content the user can use, and that it never creates, modifies or saves files itself but provides modified content for the user to review and apply. The system message SHALL also tell the model that when it mentions a note in the vault, it links it as a wikilink with the note's vault path.

#### Scenario: Ask for an edit
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files

#### Scenario: Notes are named by links
- **WHEN** a chat session is created
- **THEN** its system message tells the model to link each vault note it mentions as a wikilink with the note's vault path

## ADDED Requirements

### Requirement: The user's message shows its note links as links
The user's message SHALL stay plain text, without Markdown formatting. Each link form in it that names an existing note SHALL show as a link to that note: a wikilink, with or without an alias, a heading or a block, an embed, and a Markdown link to a vault path. A link form inside backticks SHALL stay text.

#### Scenario: A wikilink in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "See [[Plan]] and *this*"
- **THEN** the message shows "Plan" as a link to the note "Plan"
- **AND** "*this*" shows as typed, with its asterisks and without emphasis

#### Scenario: An alias in the user's message
- **WHEN** the user sends "Read [[Projects/Plan|the plan]]" and the vault has "Projects/Plan.md"
- **THEN** the message shows "the plan" as a link to "Projects/Plan.md"

#### Scenario: A link form in backticks
- **WHEN** the user sends "Type `[[Plan]]` to link"
- **THEN** "`[[Plan]]`" shows as typed and is not a link

#### Scenario: A vault path in backticks in the user's message
- **GIVEN** the vault has "Projects/Plan.md"
- **WHEN** the user sends "Open `Projects/Plan.md` please"
- **THEN** the message shows the text as typed, backticks included
- **AND** only "Projects/Plan.md" inside the backticks is a link to that note

#### Scenario: An embed in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "![[Plan]]"
- **THEN** the message shows "Plan" as a link to the note, not the note's content

### Requirement: Vault paths in a message link to their note
A path in a message, from the user or the agent, SHALL link to its note when it names an existing file in the vault. This covers inline code whose whole content is the path, and a path in the text, with or without `.md`. An absolute path SHALL link only when it lies inside the vault folder. A path in a code block, and a path that names no existing file, SHALL stay as it is.

#### Scenario: A path in inline code
- **GIVEN** the vault has "Projects/Plan.md"
- **WHEN** a reply contains `` `Projects/Plan.md` ``
- **THEN** the path is a link to that note and keeps its code look

#### Scenario: A path in the text, with punctuation after it
- **GIVEN** the vault has "Projects/Plan.md"
- **WHEN** a message contains "see Projects/Plan.md."
- **THEN** "Projects/Plan.md" is a link to that note and the period after it is not part of the link

#### Scenario: A path without .md
- **GIVEN** the vault has "Projects/Plan.md"
- **WHEN** a message contains "Projects/Plan"
- **THEN** "Projects/Plan" is a link to "Projects/Plan.md"

#### Scenario: An absolute path inside and outside the vault
- **GIVEN** the vault folder is `/Users/me/Vault` and holds "Projects/Plan.md"
- **WHEN** a message contains `/Users/me/Vault/Projects/Plan.md` and `/Users/me/Other/Plan.md`
- **THEN** the first path is a link to "Projects/Plan.md" and the second stays text

#### Scenario: A path that names no file
- **WHEN** a message contains "Projects/Missing.md" and the vault has no such file
- **THEN** the path stays text, not a link and not shown as missing

#### Scenario: A path in a code block
- **GIVEN** the vault has "Projects/Plan.md"
- **WHEN** a reply contains that path inside a fenced code block
- **THEN** the path stays code and is not a link

### Requirement: A tool call's path to a vault note links to it
When a tool call's main argument is a path that names an existing file in the vault, the path SHALL show as a link to that note in the tool's row and in its expanded arguments. A path that names no existing vault file SHALL show as text, as before.

#### Scenario: A tool reads a vault note
- **GIVEN** the vault has "notes/today.md"
- **WHEN** the agent calls a tool with that path as its main argument
- **THEN** the row's shortened path is a link to "notes/today.md"
- **AND** clicking it opens the note without expanding the row

#### Scenario: A path outside the vault
- **WHEN** the agent calls a tool with a path outside the vault folder
- **THEN** the row shows the shortened path as text

### Requirement: A link to a note that does not exist is not a link
A link form in a message whose target is not an existing file of the vault SHALL show as its display text, set apart as missing, with a hint that the note was not found. It SHALL NOT be clickable, and the plugin SHALL NOT create a note for it. A link whose note was removed after the message was shown SHALL, when clicked, tell the user that the note was not found, and SHALL NOT create it.

#### Scenario: A reply links a missing note
- **GIVEN** the vault has no note "Ideas"
- **WHEN** a reply contains a link to "Ideas"
- **THEN** "Ideas" shows dimmed, with the hint "Note not found", and is not a link
- **AND** clicking it opens nothing and creates no note

#### Scenario: The user links a missing note
- **WHEN** the user sends a message with a link to a note the vault does not have
- **THEN** the link's display text shows dimmed with the hint "Note not found" and is not a link

#### Scenario: The note is removed after the message was shown
- **GIVEN** a reply shows a link to "Plan"
- **WHEN** the note "Plan" is deleted and the user then clicks the link
- **THEN** the chat says that the note was not found
- **AND** no note is created
