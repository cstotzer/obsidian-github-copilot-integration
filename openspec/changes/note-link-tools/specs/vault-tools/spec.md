## MODIFIED Requirements

### Requirement: Chat agents read notes inside the scope without asking
A chat agent SHALL be able to read the text of a Markdown note inside the scope, either the whole note or a range of its lines. A read SHALL run without an approval card and SHALL show as a tool block in the reply that names the note. The result SHALL name the note by its vault path and its link. When a note is too long for one call, the agent SHALL get the first part and be told the total number of lines and from which line to read on.

#### Scenario: Read a note
- **GIVEN** the vault has the note `Projects/Plan.md`
- **WHEN** the agent reads `Projects/Plan.md`
- **THEN** it gets the note's text, no card opens, and the reply shows a tool block naming `Projects/Plan.md`

#### Scenario: Read a note by its link
- **GIVEN** the vault has the note `Projects/Plan.md` and no other note named "Plan"
- **WHEN** the agent reads `[[Plan]]`
- **THEN** it gets the text of `Projects/Plan.md`, no card opens, and the result names the note as `Projects/Plan.md` and `[[Plan]]`

#### Scenario: Read a range of lines
- **WHEN** the agent reads lines 10 to 20 of a note with 300 lines
- **THEN** it gets those 11 lines and is told the note has 300 lines

#### Scenario: A very long note
- **WHEN** the agent reads a note longer than one call returns
- **THEN** it gets the first part, cut at the end of a line, and is told from which line to read on

### Requirement: Chat agents list a folder inside the scope
A chat agent SHALL be able to list a folder inside the scope, or the vault root. The list SHALL hold the folder's subfolders and Markdown notes, not its other files, and SHALL NOT include the config folder or `.trash`. Each note in the list SHALL be named by its vault path and its link. A very long list SHALL be cut and say how many entries were left out. A list SHALL run without an approval card.

#### Scenario: List the vault root
- **GIVEN** no allowed folders are set
- **WHEN** the agent lists the vault root
- **THEN** it gets the root's folders and Markdown notes, without the config folder, `.trash` and non-Markdown files

#### Scenario: Notes are listed with their links
- **GIVEN** the folder `Projects` holds the note `Projects/Plan.md`, and no other note is named "Plan"
- **WHEN** the agent lists `Projects`
- **THEN** the note's entry names both `Projects/Plan.md` and `[[Plan]]`

#### Scenario: Allowed folders deeper in the tree
- **GIVEN** "Allowed folders" holds only `Projects/Work`
- **WHEN** the agent lists the vault root, then `Projects`
- **THEN** the root shows only `Projects/`, and `Projects` shows only `Work/`, without the notes beside them

### Requirement: Search results are short and bounded
Each search result SHALL give the note's path and its link and, for a content match, a short excerpt around the first match. The number of results SHALL be limited. A search that stops early because of its time limit SHALL say how many notes it searched.

#### Scenario: Excerpts
- **WHEN** a search matches the content of a note
- **THEN** the result gives the note's path, its link and a one-line excerpt around the match

#### Scenario: A large vault
- **GIVEN** a vault whose notes take longer to scan than the search's time limit
- **WHEN** the agent searches for a text
- **THEN** it gets the results found so far and is told how many of the notes were searched

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason. When the plugin refuses a call, the message SHALL start with "Not a user decision: the plugin refused this call because", and the block SHALL show "refused: <reason>" on its row. Any other failure SHALL show as failed with its short reason. The turn SHALL go on, and a failure inside the plugin SHALL NOT break the chat.

#### Scenario: A refusal is not the user's
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the message the agent gets starts with "Not a user decision: the plugin refused this call because" and names the config folder
- **AND** the block's row reads "refused: config"

#### Scenario: Turned off
- **GIVEN** "Agents can change notes" was turned off while the conversation was open
- **WHEN** the agent edits a note
- **THEN** the block's row reads "refused: note changes off"

#### Scenario: A note that does not exist
- **WHEN** the agent reads `Projects/Missing.md`, which does not exist
- **THEN** the call fails with "Note not found: Projects/Missing.md", the block shows as failed with "not found", and the reply continues

#### Scenario: A link that resolves to nothing
- **WHEN** the agent reads `[[Missing]]`, and no note in the vault resolves from it
- **THEN** the call fails with "No note found for [[Missing]]", the block shows as failed with "not found", and the reply continues

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: Vault tool calls are logged without note content
Each read, list and search SHALL be logged from `vault-tools` at debug with the tool, the path or the query's length, the number of results and the duration. A note link SHALL be logged at debug with the note it resolved to, never with its heading or display text. A refused path or link SHALL be logged at warn with the tool, the path or link and the rule. A failure inside a tool SHALL be logged at error. No log line SHALL contain note text or the text of a search query.

#### Scenario: A search at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent searches for "salary review"
- **THEN** the log has a `vault-tools` line with the query's length (13), the number of results and the duration, and the words "salary review" appear in no log line

#### Scenario: A refused path at warn
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the log has a `vault-tools` warn line naming the tool, the path and the config-folder rule

#### Scenario: A link at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent reads `[[Plan#Salary review]]`, which resolves to `Projects/Plan.md`
- **THEN** the log has a `vault-tools` debug line naming the tool, the link's note part and `Projects/Plan.md`, and the words "Salary review" appear in no log line

### Requirement: The agent edits a note by replacing one exact passage
A chat agent SHALL be able to change a Markdown note inside the scope by giving a passage of its current text and the text to put in its place. The passage SHALL occur exactly once in the note. The call SHALL show an approval card with Allow once and Deny, and the note SHALL change only after Allow once. The card and the result SHALL name the note by its vault path. A passage that does not occur, or occurs more than once, SHALL be refused without a card.

#### Scenario: Edit a note
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once
- **WHEN** the agent replaces "Status: draft" with "Status: final" and the user clicks Allow once
- **THEN** the note contains "Status: final" where "Status: draft" was, and nothing else in it changed

#### Scenario: Edit a note by its link
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once, and Obsidian resolves `[[Plan]]` to it
- **WHEN** the agent edits `[[Plan]]`, replacing "Status: draft" with "Status: final"
- **THEN** the approval card names `Projects/Plan.md`, and after Allow once that note changes and the agent is told `Projects/Plan.md` was edited
- **AND** Undo on the card restores `Projects/Plan.md`

#### Scenario: Edit a note by a heading link
- **GIVEN** `Projects/Plan.md` has a heading "## Goals" and contains "Status: draft" once, above that heading
- **WHEN** the agent edits `[[Plan#Goals]]`, replacing "Status: draft" with "Status: final"
- **THEN** the passage is found in the whole note, not only in the section, and after Allow once `Projects/Plan.md` contains "Status: final"

#### Scenario: The passage occurs twice
- **GIVEN** `Projects/Plan.md` contains "TODO" twice
- **WHEN** the agent replaces "TODO" with "DONE"
- **THEN** no card opens, nothing is written, and the agent is told the passage occurs 2 times and to include more of the surrounding text

#### Scenario: Windows line endings
- **GIVEN** a note whose lines end in carriage return and line feed
- **WHEN** the agent replaces a passage of two lines that it wrote with plain line feeds
- **THEN** the passage is found, and the note keeps its line endings

## ADDED Requirements

### Requirement: Note tools take a vault path or a note link
The tools that read or edit one note SHALL accept a vault path or an Obsidian note link: `[[Note]]`, `[[Folder/Note]]`, `[[Note#Heading]]`, `[[Note|text]]`, or the link text without brackets. A link SHALL resolve to the note Obsidian opens for it from the vault root; its display text SHALL be ignored. An argument that ends in `.md`, names an existing vault entry, or is refused as a location SHALL count as a path. The tool descriptions SHALL show both forms.

#### Scenario: A link with display text
- **GIVEN** Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan|the plan]]`
- **THEN** it gets the text of `Projects/Plan.md`

#### Scenario: Link text without brackets
- **GIVEN** Obsidian resolves `Plan` to `Projects/Plan.md`, and nothing in the vault is at the path `Plan`
- **WHEN** the agent reads `Plan`
- **THEN** it gets the text of `Projects/Plan.md`

#### Scenario: A path that holds a hash
- **GIVEN** the vault has the note `Code/C#.md`
- **WHEN** the agent reads `Code/C#.md`
- **THEN** it gets the text of `Code/C#.md`, read as a path

#### Scenario: The tool descriptions
- **WHEN** a chat session is created
- **THEN** the descriptions of the read and edit tools give an example path and an example link

### Requirement: A link that fits more than one note says which note was used
When a note link's name fits more than one Markdown note, the tool SHALL use the note Obsidian resolves the link to, and its result SHALL say that the link fits more than one note, name the note that was read or changed by its path, and and name the other fitting notes inside the scope, in a bounded list.

#### Scenario: Two notes named "Plan"
- **GIVEN** the vault has `Projects/Plan.md` and `Archive/Plan.md`, and Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan]]`
- **THEN** it gets the text of `Projects/Plan.md`, and the result says that `[[Plan]]` fits 2 notes, that `Projects/Plan.md` was read, and names `Archive/Plan.md`

#### Scenario: The other note is outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, the vault has `Projects/Plan.md` and `Archive/Plan.md`, and Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan]]`
- **THEN** the result does not name `Archive/Plan.md`

### Requirement: A heading link reads only that section
When the agent reads `[[Note#Heading]]`, the read SHALL return only that heading's section: from the heading to the next heading of the same or a higher level, or the note's end. The result SHALL give the note's own line numbers and its total number of lines, so that a read by line numbers continues from it. A heading the note does not have SHALL fail and list the note's headings, in a bounded list. A block link (`#^id`) SHALL fail with a short reason.

#### Scenario: Read one section
- **GIVEN** `Projects/Plan.md` has 120 lines, a heading "## Goals" on line 12 and the next heading of level 2 or higher on line 31
- **WHEN** the agent reads `[[Plan#Goals]]`
- **THEN** it gets lines 12 to 30 and is told the note has 120 lines

#### Scenario: A missing heading
- **WHEN** the agent reads `[[Plan#Budget]]` and `Projects/Plan.md` has no heading "Budget"
- **THEN** the call fails, telling the agent the heading was not found and listing the note's headings

#### Scenario: A block link
- **WHEN** the agent reads `[[Plan#^abc123]]`
- **THEN** the call fails, telling the agent that block links are not supported and to read the note without the block

### Requirement: A note link is checked on the note it resolves to
A note link SHALL be checked by the scope rules on the note it resolves to. When that note is refused, the call SHALL be refused without trying another note of the same name, and the refusal SHALL NOT name the refused note's path. When the link's name also fits notes inside the scope, the refusal SHALL name those notes by their paths, in a bounded list, so that the agent can call again with a path.

#### Scenario: A link to a note outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, and Obsidian resolves `[[Diary]]` to `Journal/Diary.md`
- **WHEN** the agent reads `[[Diary]]`
- **THEN** the call fails, telling the agent that `[[Diary]]` names a note outside the folders the user allows, without naming `Journal/Diary.md`
- **AND** nothing is read

#### Scenario: A note of the same name inside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, the vault has `Journal/Diary.md` and `Projects/Diary.md`, and Obsidian resolves `[[Diary]]` to `Journal/Diary.md`
- **WHEN** the agent reads `[[Diary]]`
- **THEN** the call is refused, the refusal names `Projects/Diary.md` and does not name `Journal/Diary.md`
- **AND** nothing is read, neither note

#### Scenario: A link to a file that is not a note
- **WHEN** the agent reads `[[photo.png]]` and Obsidian resolves it to `Attachments/photo.png`
- **THEN** the call fails, telling the agent that vault tools read Markdown notes only
