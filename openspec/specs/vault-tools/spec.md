# vault-tools Specification

## Purpose

Gives Copilot agents in the chat scoped tools to read, search and change the vault's Markdown notes, so that every vault access goes through the plugin, stays inside the folders the user allows, and every change is approved by the user.

## Requirements

### Requirement: Chat agents read notes inside the scope without asking
A chat agent SHALL be able to read the text of a Markdown note inside the scope, either the whole note or a range of its lines. A read SHALL run without an approval card and SHALL show as a tool block in the reply that names the note. When a note is too long for one call, the agent SHALL get the first part and be told the total number of lines and from which line to read on.

#### Scenario: Read a note
- **GIVEN** the vault has the note `Projects/Plan.md`
- **WHEN** the agent reads `Projects/Plan.md`
- **THEN** it gets the note's text, no card opens, and the reply shows a tool block naming `Projects/Plan.md`

#### Scenario: Read a range of lines
- **WHEN** the agent reads lines 10 to 20 of a note with 300 lines
- **THEN** it gets those 11 lines and is told the note has 300 lines

#### Scenario: A very long note
- **WHEN** the agent reads a note longer than one call returns
- **THEN** it gets the first part, cut at the end of a line, and is told from which line to read on

### Requirement: Chat agents list a folder inside the scope
A chat agent SHALL be able to list a folder inside the scope, or the vault root. The list SHALL hold the folder's subfolders and Markdown notes, not its other files, and SHALL NOT include the config folder or `.trash`. A very long list SHALL be cut and say how many entries were left out. A list SHALL run without an approval card.

#### Scenario: List the vault root
- **GIVEN** no allowed folders are set
- **WHEN** the agent lists the vault root
- **THEN** it gets the root's folders and Markdown notes, without the config folder, `.trash` and non-Markdown files

#### Scenario: Allowed folders deeper in the tree
- **GIVEN** "Allowed folders" holds only `Projects/Work`
- **WHEN** the agent lists the vault root, then `Projects`
- **THEN** the root shows only `Projects/`, and `Projects` shows only `Work/`, without the notes beside them

### Requirement: Chat agents search notes inside the scope
A chat agent SHALL be able to search the Markdown notes inside the scope by text, by tag, or both, optionally inside one folder. A text search SHALL match the note's path and its content; path matches SHALL come first. A tag search SHALL match the tag and its nested tags. A search SHALL run without an approval card.

#### Scenario: Search by text
- **GIVEN** two notes contain "quarterly review"
- **WHEN** the agent searches for "quarterly review"
- **THEN** it gets both paths

#### Scenario: Search by tag
- **GIVEN** one note has the tag `#project/alpha` and another `#project`
- **WHEN** the agent searches for the tag `#project`
- **THEN** both notes are found

#### Scenario: No query and no tag
- **WHEN** the agent searches with neither a text nor a tag
- **THEN** the call fails and the agent is told to give a text, a tag or both

### Requirement: Search results are short and bounded
Each search result SHALL give the note's path and, for a content match, a short excerpt around the first match. The number of results SHALL be limited. A search that stops early because of its time limit SHALL say how many notes it searched.

#### Scenario: Excerpts
- **WHEN** a search matches the content of a note
- **THEN** the result gives the note's path and a one-line excerpt around the match

#### Scenario: A large vault
- **GIVEN** a vault whose notes take longer to scan than the search's time limit
- **WHEN** the agent searches for a text
- **THEN** it gets the results found so far and is told how many of the notes were searched

### Requirement: Vault tools reach only Markdown notes inside the scope
Every vault tool SHALL refuse a path that is absolute, that contains a `..` segment, that is in the vault's config folder or in `.trash`, that names a file that is not a Markdown note (for a note path), or that lies outside the allowed folders when allowed folders are set. Paths SHALL be compared after Obsidian's path normalization, with case as written. A refused call SHALL write nothing and read nothing outside the scope.

#### Scenario: The config folder
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the call fails, telling the agent that the config folder is not available to vault tools

#### Scenario: Leaving the vault
- **WHEN** the agent reads `../secrets.md` or `/etc/hosts`
- **THEN** the call fails, telling the agent that only paths inside the vault are allowed

#### Scenario: A file that is not a note
- **WHEN** the agent reads `Attachments/photo.png`
- **THEN** the call fails, telling the agent that vault tools read Markdown notes only

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent reads `Journal/2026-12-01.md`
- **THEN** the call fails, telling the agent that the note is outside the folders the user allows

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason. When the plugin refuses a call, the message SHALL start with "Not a user decision: the plugin refused this call because", and the block SHALL show "refused: <reason>" on its row. Any other failure SHALL show as failed with its short reason. The turn SHALL go on, and a failure inside the plugin SHALL NOT break the chat.

#### Scenario: A refusal is not the user's
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the message the agent gets starts with "Not a user decision: the plugin refused this call because" and names the config folder
- **AND** the block's row reads "refused: config"

#### Scenario: Turned off
- **GIVEN** "Vault tools in chat" was turned off while the conversation was open
- **WHEN** the agent reads a note
- **THEN** the block's row reads "refused: vault tools off"

#### Scenario: A note that does not exist
- **WHEN** the agent reads `Projects/Missing.md`, which does not exist
- **THEN** the call fails with "Note not found: Projects/Missing.md", the block shows as failed with "not found", and the reply continues

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: The user turns vault tools on and off
The "Vault tools" section of the settings tab SHALL offer "Vault tools in chat" (on or off; default on). When it is off, new chat sessions SHALL get no vault tools, and calls of vault tools in sessions that were already open SHALL fail, telling the agent that the user turned vault tools off. When it is on again, new sessions SHALL get the tools. The change SHALL apply without a restart.

#### Scenario: Turned off
- **GIVEN** "Vault tools in chat" is off
- **WHEN** the user starts a new conversation and asks the agent to read a note
- **THEN** the agent has no vault tools and no note is read

#### Scenario: Turned off during a conversation
- **GIVEN** a conversation whose session has vault tools
- **WHEN** the user turns "Vault tools in chat" off and the agent then reads a note in that conversation
- **THEN** the call fails, telling the agent that vault tools are turned off

### Requirement: The user limits vault tools to allowed folders
The "Vault tools" section SHALL offer "Allowed folders": vault folders, one per line (default: empty, meaning the whole vault apart from the config folder and `.trash`). A folder SHALL count with everything below it. An entry that is absolute, contains `..`, or names the config folder or `.trash` SHALL be ignored and listed in the section with the reason. When every entry is ignored, no note SHALL be in the scope. A change SHALL apply from the next tool call on.

#### Scenario: One allowed folder
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent reads `Projects/Plan.md` and `Projects/2026/Q4.md`
- **THEN** both reads succeed

#### Scenario: Only ignored entries
- **GIVEN** "Allowed folders" holds only `../outside`
- **WHEN** the user looks at the section, and the agent reads any note
- **THEN** the section lists `../outside` as ignored, a warning under the field says that no folder is available to vault tools, and the read fails because no note is in the scope

### Requirement: Sub-agents use the vault tools like the agent that started them
A sub-agent that a chat agent starts SHALL get the same vault tools, with the same scope and the same setting. Its reads SHALL run without a card and show as tool blocks inside the sub-agent's block.

#### Scenario: A sub-agent reads a note
- **GIVEN** the user allowed a sub-agent start
- **WHEN** the sub-agent reads `Projects/Plan.md`
- **THEN** it gets the note's text without a card, and the read's block shows inside the sub-agent's block

### Requirement: Vault tool calls are logged without note content
Each read, list and search SHALL be logged from `vault-tools` at debug with the tool, the path or the query's length, the number of results and the duration. A refused path SHALL be logged at warn with the tool, the path and the rule that refused it. A failure inside a tool SHALL be logged at error. No log line SHALL contain note text or the text of a search query.

#### Scenario: A search at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent searches for "salary review"
- **THEN** the log has a `vault-tools` line with the query's length (13), the number of results and the duration, and the words "salary review" appear in no log line

#### Scenario: A refused path at warn
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the log has a `vault-tools` warn line naming the tool, the path and the config-folder rule

### Requirement: The agent creates a note after the user approves it
A chat agent SHALL be able to create a Markdown note inside the scope with a given text. The call SHALL show an approval card with Allow once and Deny, and the note SHALL be created only after Allow once. Missing folders on the note's path SHALL be created with it. A path where a note already exists, or where a note or folder exists with a different case, SHALL be refused.

#### Scenario: Create a note
- **WHEN** the agent creates `Projects/Ideas.md` and the user clicks Allow once
- **THEN** the note exists with the agent's text, and the agent is told it was created

#### Scenario: The note exists
- **GIVEN** `Projects/Ideas.md` exists
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, nothing is written, and the agent is told the note exists and to use the edit tool

### Requirement: The agent edits a note by replacing one exact passage
A chat agent SHALL be able to change a Markdown note inside the scope by giving a passage of its current text and the text to put in its place. The passage SHALL occur exactly once in the note. The call SHALL show an approval card with Allow once and Deny, and the note SHALL change only after Allow once. A passage that does not occur, or occurs more than once, SHALL be refused without a card.

#### Scenario: Edit a note
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once
- **WHEN** the agent replaces "Status: draft" with "Status: final" and the user clicks Allow once
- **THEN** the note contains "Status: final" where "Status: draft" was, and nothing else in it changed

#### Scenario: The passage occurs twice
- **GIVEN** `Projects/Plan.md` contains "TODO" twice
- **WHEN** the agent replaces "TODO" with "DONE"
- **THEN** no card opens, nothing is written, and the agent is told the passage occurs 2 times and to include more of the surrounding text

#### Scenario: Windows line endings
- **GIVEN** a note whose lines end in carriage return and line feed
- **WHEN** the agent replaces a passage of two lines that it wrote with plain line feeds
- **THEN** the passage is found, and the note keeps its line endings

### Requirement: A write card shows the change as a diff
The approval card of a vault write SHALL show the change as a read-only diff of the note: removed and added lines marked, unchanged stretches collapsed, as plain text. For a new note the whole text SHALL show as added. A change too large to show SHALL be described by its size instead, and SHALL still be answerable. The diff SHALL NOT be saved with the reply: once answered, the card shrinks to its one line.

#### Scenario: An edit
- **WHEN** the agent edits one line of a 200-line note
- **THEN** the card shows that line as removed and its new text as added, with the unchanged lines around it collapsed

#### Scenario: A new note
- **WHEN** the agent creates a note with 5 lines
- **THEN** the card shows the 5 lines as added

#### Scenario: A sub-agent's write
- **GIVEN** a sub-agent the user allowed to start edits a note
- **WHEN** its write card opens
- **THEN** the card, with its diff, shows inside the sub-agent's block, names the sub-agent, and offers Allow once and Deny only

#### Scenario: After a restart
- **GIVEN** a reply with an answered write card was saved
- **WHEN** the chat shows that reply after a restart
- **THEN** the card shows as its one line, without the diff

### Requirement: A write runs only if the note is still as shown
After Allow once, the plugin SHALL write only if the note still holds the text the diff was made from, or, for a new note, if no note exists at the path. Otherwise nothing SHALL be written, and the agent SHALL be told that the note changed and to read it again. The plugin SHALL also check the scope and the "Vault tools in chat" setting again before it writes.

#### Scenario: The user edits the note while the card is open
- **GIVEN** a card for an edit of `Projects/Plan.md` is open
- **WHEN** the user types in `Projects/Plan.md` and then clicks Allow once
- **THEN** the note keeps the user's typing and nothing else, the call's block shows "refused: note changed" on its row, and the agent is told to read the note again
- **AND** the agent's message starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Turned off while the card is open
- **GIVEN** a card for a vault write is open
- **WHEN** the user turns "Vault tools in chat" off and then clicks Allow once
- **THEN** nothing is written, the block shows "refused: vault tools off", and the agent is told that vault tools are turned off

### Requirement: A denied write changes nothing
When the user denies a vault write's card, the note SHALL stay as it was, and the agent SHALL get the user's comment or be told that the user denied the change.

#### Scenario: Deny an edit
- **WHEN** the user denies the card of an edit with the comment "keep the draft status"
- **THEN** the note is unchanged, and the agent receives "keep the draft status"

### Requirement: Vault writes are logged without note content
An applied write SHALL be logged from `vault-tools` at info with the tool, the path and the note's size in characters before and after. A write refused before its card or at the write (passage not found or found several times, note exists or missing, note changed) SHALL be logged at warn with the tool, the path and the reason. A write that fails in the vault SHALL be logged at error, and the chat SHALL keep working. No log line SHALL contain note text, the passage or the new text.

#### Scenario: An applied edit
- **WHEN** the user allows an edit of `Projects/Plan.md` and it is written
- **THEN** the log has a `vault-tools` info line naming `vault_edit_note`, `Projects/Plan.md` and both sizes, and no text of the note

#### Scenario: A note that changed
- **WHEN** a write is refused because the note changed
- **THEN** the log has a `vault-tools` warn line naming the tool, the path and "note changed"

#### Scenario: A write call at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent creates a note and the user allows it
- **THEN** no log line, from any source, holds the note's text
