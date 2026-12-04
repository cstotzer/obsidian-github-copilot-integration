## MODIFIED Requirements

### Requirement: Chat agents read notes inside the scope without asking
A chat agent SHALL be able to read the text of a Markdown note inside the scope, either the whole note or a range of its lines, without an approval card, shown as a tool block that names the note. The result SHALL name the note by its link from the vault root (`[[Folder/Note]]`), not by its vault path. When a note is too long for one call, the agent SHALL get the first part and be told the total number of lines and from which line to read on.

#### Scenario: Read a note
- **GIVEN** the vault has the note `Projects/Plan.md`
- **WHEN** the agent reads `Projects/Plan.md`
- **THEN** it gets the note's text, no card opens, and the reply shows a tool block naming `Projects/Plan.md`
- **AND** the result names the note as `[[Projects/Plan]]` and does not contain `Projects/Plan.md`

#### Scenario: Read a note by its link
- **GIVEN** the vault has the note `Projects/Plan.md` and no other note named "Plan"
- **WHEN** the agent reads `[[Plan]]`
- **THEN** it gets the text of `Projects/Plan.md`, no card opens, and the result names the note as `[[Projects/Plan]]`

#### Scenario: Read a range of lines
- **WHEN** the agent reads lines 10 to 20 of a note with 300 lines
- **THEN** it gets those 11 lines and is told the note has 300 lines

#### Scenario: A very long note
- **WHEN** the agent reads a note longer than one call returns
- **THEN** it gets the first part, cut at the end of a line, and is told from which line to read on

### Requirement: Chat agents list a folder inside the scope
A chat agent SHALL be able to list a folder inside the scope, or the vault root. The list SHALL hold the folder's subfolders and Markdown notes, not its other files, and SHALL NOT include the config folder or `.trash`. Each subfolder SHALL be named by its vault path ending in `/`; each note SHALL be named by its link from the vault root (`[[Folder/Note]]`), not by its vault path. A very long list SHALL be cut and say how many entries were left out. A list SHALL run without an approval card.

#### Scenario: List the vault root
- **GIVEN** no allowed folders are set
- **WHEN** the agent lists the vault root
- **THEN** it gets the root's folders and Markdown notes, without the config folder, `.trash` and non-Markdown files

#### Scenario: Notes are listed with their links
- **GIVEN** the folder `Projects` holds the note `Projects/Plan.md` and the folder `Projects/Work`
- **WHEN** the agent lists `Projects`
- **THEN** the list names `Projects/Work/` and `[[Projects/Plan]]`, and does not contain `Projects/Plan.md`

#### Scenario: Allowed folders deeper in the tree
- **GIVEN** "Allowed folders" holds only `Projects/Work`
- **WHEN** the agent lists the vault root, then `Projects`
- **THEN** the root shows only `Projects/`, and `Projects` shows only `Work/`, without the notes beside them

### Requirement: Chat agents search notes inside the scope
A chat agent SHALL be able to search the Markdown notes inside the scope by text, by tag, or both, optionally inside one folder. A text search SHALL match the note's path and its content; path matches SHALL come first. A tag search SHALL match the tag and its nested tags. A search SHALL run without an approval card.

#### Scenario: Search by text
- **GIVEN** `Projects/Plan.md` and `Notes/Review.md` contain "quarterly review"
- **WHEN** the agent searches for "quarterly review"
- **THEN** it gets both notes, as `[[Projects/Plan]]` and `[[Notes/Review]]`

#### Scenario: Search by tag
- **GIVEN** one note has the tag `#project/alpha` and another `#project`
- **WHEN** the agent searches for the tag `#project`
- **THEN** both notes are found

#### Scenario: No query and no tag
- **WHEN** the agent searches with neither a text nor a tag
- **THEN** the call fails and the agent is told to give a text, a tag or both

### Requirement: Search results are short and bounded
Each search result SHALL name the note by its link from the vault root, not by its vault path, and, for a content match, give a short excerpt around the first match. The number of results SHALL be limited. A search that stops early because of its time limit SHALL say how many notes it searched.

#### Scenario: Excerpts
- **WHEN** a search matches the content of `Projects/Plan.md`
- **THEN** the result gives `[[Projects/Plan]]` and a one-line excerpt around the match, and does not contain `Projects/Plan.md`

#### Scenario: A large vault
- **GIVEN** a vault whose notes take longer to scan than the search's time limit
- **WHEN** the agent searches for a text
- **THEN** it gets the results found so far and is told how many of the notes were searched

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason. A plugin refusal SHALL start with "Not a user decision: the plugin refused this call because" and its block SHALL show "refused: <reason>"; any other failure SHALL show as failed with its short reason. A message SHALL name a note by its link from the vault root, not by its path or in backticks, and a folder by its path. The turn SHALL go on; a failure inside the plugin SHALL NOT break the chat.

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
- **THEN** the call fails with "Note not found: [[Projects/Missing]]", the block shows as failed with "not found", and the reply continues

#### Scenario: A link that resolves to nothing
- **WHEN** the agent reads `[[Missing]]`, and no note in the vault resolves from it
- **THEN** the call fails with "No note found for [[Missing]]", the block shows as failed with "not found", and the reply continues

#### Scenario: An edit whose passage is missing
- **GIVEN** `Projects/Plan.md` does not contain "Status: draft"
- **WHEN** the agent edits `Projects/Plan.md`, replacing "Status: draft"
- **THEN** no card opens, and the refusal names `[[Projects/Plan]]` and does not contain `Projects/Plan.md`

#### Scenario: A create whose path exists with a different case
- **GIVEN** `projects/ideas.md` exists
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, and the refusal names `[[projects/ideas]]`, says it exists with a different case and tells the agent to use the edit tool
- **AND** it does not contain `projects/ideas.md`

#### Scenario: A create under a folder that exists with a different case
- **GIVEN** the folder `projects` exists and holds no `Ideas.md`
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, and the refusal names the folder `projects/` by its path, says it exists with a different case and tells the agent to create the note under that folder
- **AND** it does not contain `.md`

#### Scenario: A folder is named by its path
- **WHEN** the agent reads `Projects`, which is a folder
- **THEN** the call fails, naming `Projects` as a folder and telling the agent to list it

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: The agent creates a note after the user approves it
A chat agent SHALL be able to create a Markdown note inside the scope with a given text, given the new note's vault path. The call SHALL show an approval card with Allow once and Deny, and the note SHALL be created only after Allow once. Missing folders on the note's path SHALL be created with it. A path where a note already exists, or where a note or folder exists with a different case, SHALL be refused. The result SHALL name the created note by its link from the vault root.

#### Scenario: Create a note
- **WHEN** the agent creates `Projects/Ideas.md` and the user clicks Allow once
- **THEN** the note exists with the agent's text, and the agent is told that `[[Projects/Ideas]]` was created, without `Projects/Ideas.md`

#### Scenario: The note exists
- **GIVEN** `Projects/Ideas.md` exists
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, nothing is written, and the agent is told that `[[Projects/Ideas]]` exists and to use the edit tool

### Requirement: The agent edits a note by replacing one exact passage
A chat agent SHALL be able to change a Markdown note inside the scope by giving a passage of its current text, which SHALL occur exactly once, and the text to put in its place. The call SHALL show an approval card with Allow once and Deny, and the note SHALL change only after Allow once. The card SHALL name the note by its label; the result SHALL name the note by its link from the vault root. A passage that does not occur, or occurs more than once, SHALL be refused without a card.

#### Scenario: Edit a note
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once
- **WHEN** the agent replaces "Status: draft" with "Status: final" and the user clicks Allow once
- **THEN** the note contains "Status: final" where "Status: draft" was, and nothing else in it changed

#### Scenario: Edit a note by its link
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once, and Obsidian resolves `[[Plan]]` to it
- **WHEN** the agent edits `[[Plan]]`, replacing "Status: draft" with "Status: final"
- **THEN** the approval card names "Plan", linked to `Projects/Plan`, and after Allow once that note changes and the agent is told `[[Projects/Plan]]` was edited
- **AND** Undo on the card restores `Projects/Plan.md`

#### Scenario: Edit a note by a heading link
- **GIVEN** `Projects/Plan.md` has a heading "## Goals" and contains "Status: draft" once, above that heading
- **WHEN** the agent edits `[[Plan#Goals]]`, replacing "Status: draft" with "Status: final"
- **THEN** the passage is found in the whole note, not only in the section, and after Allow once `Projects/Plan.md` contains "Status: final"

#### Scenario: The passage occurs twice
- **GIVEN** `Projects/Plan.md` contains "TODO" twice
- **WHEN** the agent replaces "TODO" with "DONE"
- **THEN** no card opens, nothing is written, and the agent is told the passage occurs 2 times in `[[Projects/Plan]]` and to include more of the surrounding text

#### Scenario: Windows line endings
- **GIVEN** a note whose lines end in carriage return and line feed
- **WHEN** the agent replaces a passage of two lines that it wrote with plain line feeds
- **THEN** the passage is found, and the note keeps its line endings

### Requirement: The agent is told about an undo with the next message
After an undo is applied, the plugin SHALL tell the agent of the conversation the write came from, with that conversation's next user message, before the user's text and not shown in the chat. The note SHALL name the note by its link from the vault root, not by its path, and the tool; say that the user undid the edit or creation and that the note is back to its earlier text or in the trash; and ask the agent to read it again. It SHALL hold no note text.

#### Scenario: Undo from the button
- **GIVEN** the agent's edit of `Animals/Sloths.md` in a conversation was applied, and the user clicked Undo on its card's line
- **WHEN** the user sends "What did you change in Sloths?" in that conversation
- **THEN** the agent gets, before that text, a note that the user undid its vault_edit_note of `[[Animals/Sloths]]`, that the note is back to its earlier text, and that it should read it again; the chat shows the user's message without the note
- **AND** the note does not contain `Animals/Sloths.md`

#### Scenario: Undo from the command
- **GIVEN** the agent created `Projects/Ideas.md` in a conversation, and the user ran "Undo last agent edit"
- **WHEN** the user sends the next message in that conversation
- **THEN** the agent gets a note that the user undid its vault_create_note of `[[Projects/Ideas]]` and that the note is in the trash

### Requirement: Note tools take a vault path or a note link
The tools that read or edit one note SHALL accept a vault path or an Obsidian note link (`[[Note]]`, `[[Folder/Note]]`, `[[Note#Heading]]`, `[[Note|text]]`, or the bare link text), resolved to the note Obsidian opens from the vault root, ignoring display text. An argument that ends in `.md`, names an existing entry, or is refused as a location SHALL count as a path. Their descriptions SHALL give full-folder links as examples, say a path works too, and show no `.md` example.

#### Scenario: A link with display text
- **GIVEN** Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan|the plan]]`
- **THEN** it gets the text of `Projects/Plan.md`

#### Scenario: Link text without brackets
- **GIVEN** Obsidian resolves `Plan` to `Projects/Plan.md`, and nothing in the vault is at the path `Plan`
- **WHEN** the agent reads `Plan`
- **THEN** it gets the text of `Projects/Plan.md`

#### Scenario: A full-folder link
- **GIVEN** the vault has `Projects/Plan.md` and `Archive/Plan.md`
- **WHEN** the agent reads `[[Archive/Plan]]`
- **THEN** it gets the text of `Archive/Plan.md`, and the result says nothing about another note of that name

#### Scenario: A path that holds a hash
- **GIVEN** the vault has the note `Code/C#.md`
- **WHEN** the agent reads `Code/C#.md`
- **THEN** it gets the text of `Code/C#.md`, read as a path

#### Scenario: The tool descriptions
- **WHEN** a chat session is created
- **THEN** the descriptions of the read and edit tools give an example full-folder link such as `[[Projects/Plan]]`, say that a vault path works too, and contain no example ending in `.md`

### Requirement: A link that fits more than one note says which note was used
When a note link's name fits more than one Markdown note, the tool SHALL use the note Obsidian resolves the link to, and its result SHALL say that the link fits more than one note, name the note that was read or changed by its link from the vault root, and name the other fitting notes inside the scope by their links from the vault root, in a bounded list.

#### Scenario: Two notes named "Plan"
- **GIVEN** the vault has `Projects/Plan.md` and `Archive/Plan.md`, and Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan]]`
- **THEN** it gets the text of `Projects/Plan.md`, and the result names it as `[[Projects/Plan]]`, says that `[[Plan]]` fits 2 notes, and names `[[Archive/Plan]]`
- **AND** the result contains neither `Projects/Plan.md` nor `Archive/Plan.md`

#### Scenario: The other note is outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, the vault has `Projects/Plan.md` and `Archive/Plan.md`, and Obsidian resolves `[[Plan]]` to `Projects/Plan.md`
- **WHEN** the agent reads `[[Plan]]`
- **THEN** the result names neither `Archive/Plan.md` nor `[[Archive/Plan]]`

### Requirement: A note link is checked on the note it resolves to
A note link SHALL be checked by the scope rules on the note it resolves to. When that note is refused, the call SHALL be refused without trying another note of the same name, and the refusal SHALL NOT name the refused note, by path or by full-folder link. When the link's name also fits notes inside the scope, the refusal SHALL name those notes by their links from the vault root, in a bounded list, so that the agent can call again with one of them.

#### Scenario: A link to a note outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, and Obsidian resolves `[[Diary]]` to `Journal/Diary.md`
- **WHEN** the agent reads `[[Diary]]`
- **THEN** the call fails, telling the agent that `[[Diary]]` names a note outside the folders the user allows, without naming `Journal/Diary.md` or `[[Journal/Diary]]`
- **AND** nothing is read

#### Scenario: A note of the same name inside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, the vault has `Journal/Diary.md` and `Projects/Diary.md`, and Obsidian resolves `[[Diary]]` to `Journal/Diary.md`
- **WHEN** the agent reads `[[Diary]]`
- **THEN** the call is refused, the refusal names `[[Projects/Diary]]` and tells the agent to call again with it, and names neither `Journal/Diary.md` nor `[[Journal/Diary]]`
- **AND** nothing is read, neither note

#### Scenario: A link to a file that is not a note
- **WHEN** the agent reads `[[photo.png]]` and Obsidian resolves it to `Attachments/photo.png`
- **THEN** the call fails, telling the agent that vault tools read Markdown notes only
