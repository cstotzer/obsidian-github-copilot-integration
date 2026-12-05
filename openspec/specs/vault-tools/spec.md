# vault-tools Specification

## Purpose

Gives Copilot agents in the chat scoped tools to read, search and change the vault's Markdown notes, so that every vault access goes through the plugin, stays inside the folders the user allows, and every change is approved by the user.

## Requirements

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

### Requirement: The user turns note changes on and off
The "Vault tools" section SHALL offer "Agents can change notes" (on or off; default off). Every new chat session SHALL get the vault tools that read, list and search notes. Only while the setting is on SHALL a new chat session also get the vault tools that create and edit notes. While it is off, a write call in an open session SHALL be refused, telling the agent that changing notes is turned off. The change SHALL apply without a restart.

#### Scenario: Off by default
- **GIVEN** the plugin was just installed
- **WHEN** the user opens the "Vault tools" section
- **THEN** "Agents can change notes" is off

#### Scenario: Turned off
- **GIVEN** "Agents can change notes" is off
- **WHEN** the user starts a new conversation and asks the agent about a note
- **THEN** the session offers the vault tools that read a note, list a folder and search notes, and the Notes Explorer sub-agent, but no vault tool that creates or edits a note
- **AND** the agent reads the note without a card

#### Scenario: Turned on
- **GIVEN** "Agents can change notes" is on
- **WHEN** the user starts a new conversation
- **THEN** the session offers the three vault read tools and the vault tools that create and edit a note

#### Scenario: Turned off during a conversation
- **GIVEN** a conversation whose session has the vault write tools
- **WHEN** the user turns "Agents can change notes" off and the agent then edits a note in that conversation
- **THEN** no card opens, the call is refused, the block's row reads "refused: note changes off", and the agent is told that changing notes is turned off in the plugin settings
- **AND** a read of a note in the same conversation still returns the note's text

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

### Requirement: The agent creates a note after the user approves it
A chat agent SHALL be able to create a Markdown note inside the scope with a given text, given the new note's link or its vault path. The call SHALL show an approval card with Allow once and Deny, and the note SHALL be created only after Allow once. Missing folders on the note's path SHALL be created with it. A path where a note already exists, or where a note or folder exists with a different case, SHALL be refused. The result SHALL name the created note by its link from the vault root.

#### Scenario: Create a note
- **WHEN** the agent creates `Projects/Ideas.md` and the user clicks Allow once
- **THEN** the note exists with the agent's text, and the agent is told that `[[Projects/Ideas]]` was created, without `Projects/Ideas.md`

#### Scenario: The note exists
- **GIVEN** `Projects/Ideas.md` exists
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, nothing is written, and the agent is told that `[[Projects/Ideas]]` exists and to use the edit tool

#### Scenario: No note given
- **WHEN** the agent calls the create tool without a path
- **THEN** the call is refused with an example link such as `[[Folder/Note]]`
- **AND** creating that example link is accepted by the tool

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
After Allow once, the plugin SHALL write only if the note still holds the text the diff was made from, or, for a new note, if no note exists at the path. Otherwise nothing SHALL be written, and the agent SHALL be told that the note changed and to read it again. The plugin SHALL also check the scope and the "Agents can change notes" setting again before it writes.

#### Scenario: The user edits the note while the card is open
- **GIVEN** a card for an edit of `Projects/Plan.md` is open
- **WHEN** the user types in `Projects/Plan.md` and then clicks Allow once
- **THEN** the note keeps the user's typing and nothing else, the call's block shows "refused: note changed" on its row, and the agent is told to read the note again
- **AND** the agent's message starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Turned off while the card is open
- **GIVEN** a card for a vault write is open
- **WHEN** the user turns "Agents can change notes" off and then clicks Allow once
- **THEN** nothing is written, the block shows "refused: note changes off", and the agent is told that changing notes is turned off in the plugin settings

### Requirement: A denied write changes nothing
When the user denies a vault write's card, the note SHALL stay as it was, and the agent SHALL get the user's comment or be told that the user denied the change.

#### Scenario: Deny an edit
- **WHEN** the user denies the card of an edit with the comment "keep the draft status"
- **THEN** the note is unchanged, and the agent receives "keep the draft status"

### Requirement: Vault writes are logged without note content
An applied write SHALL be logged from `vault-tools` at info with the tool, the path and the note's size before and after; a created note's line SHALL also name the rule that placed it (path, link folder, location for new notes). A write refused before its card or at the write SHALL be logged at warn with the tool, the path or link and the reason, a failed write at error, and the chat SHALL keep working. No log line SHALL contain note text, the passage or the new text.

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

#### Scenario: A note created from a link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`
- **WHEN** the user allows the agent's create of `[[Ideas]]` and it is written
- **THEN** the log has a `vault-tools` info line naming `vault_create_note`, `Inbox/Ideas.md`, its size and that the location for new notes placed it

### Requirement: An applied agent write can be undone from its card
The one-line form of an approved vault write's card SHALL offer an Undo button once the write was applied. Undo SHALL restore the note's text from before the write, or, for a note the agent created, move the note to the trash as Obsidian's "Deleted files" setting says. After an undo, the line SHALL say that the write was undone and SHALL offer no Undo button.

#### Scenario: Undo an edit
- **GIVEN** the user allowed an edit that changed "Status: draft" to "Status: final" in `Projects/Plan.md`
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note holds "Status: draft" again, and the line says the edit was undone

#### Scenario: Undo a created note
- **GIVEN** the user allowed the agent to create `Projects/Ideas.md`
- **WHEN** the user clicks Undo on that card's line
- **THEN** `Projects/Ideas.md` is moved to the trash

#### Scenario: A denied or refused write
- **WHEN** a write was denied, or failed because the note changed
- **THEN** its card's line offers no Undo button

### Requirement: Undo does not depend on the scope or the note-changes setting
An undo SHALL NOT depend on "Allowed folders" or on "Agents can change notes". It only reverses the agent's own write, and only while the note still holds the text the agent wrote.

#### Scenario: The folder is no longer allowed
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then set "Allowed folders" to `Journal` and turned "Agents can change notes" off
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note holds its text from before the edit again

### Requirement: The command "Undo last agent edit" undoes the newest write
The plugin SHALL offer the command "Undo last agent edit". It SHALL undo the newest applied agent write of the current Obsidian run that was not undone yet, as the Undo button does. Without such a write, it SHALL show a notice saying there is no agent edit to undo in this Obsidian session.

#### Scenario: Two edits
- **GIVEN** the agent applied an edit to `A.md`, then one to `B.md`
- **WHEN** the user runs "Undo last agent edit" twice
- **THEN** the first run undoes the edit of `B.md`, the second the edit of `A.md`

#### Scenario: Nothing to undo
- **WHEN** the user runs "Undo last agent edit" and no agent write was applied since Obsidian started
- **THEN** a notice says there is no agent edit to undo in this Obsidian session

### Requirement: Undo is refused when the note changed since the write
An undo SHALL change the vault only if the note still holds exactly the text the agent wrote. Otherwise it SHALL change nothing and show a notice naming the note by its label as a link and the reason: the note changed since the agent's write, or it no longer exists (the link then in the unresolved look, and a click on it SHALL NOT create the note). The Undo button SHALL stay available, so the user can try again after reverting their own change.

#### Scenario: The user typed in the note after the write
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then typed in the note
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note keeps the user's typing, and a notice says that "Plan" changed since the agent's edit and was not undone, with "Plan" linking to the note

#### Scenario: The note was renamed
- **GIVEN** the agent created `Projects/Ideas.md`, and the user then renamed it
- **WHEN** the user clicks Undo
- **THEN** nothing is moved to the trash, and a notice says that "Ideas" no longer exists, with "Ideas" as a link in the unresolved look
- **AND** clicking "Ideas" creates no note and says that the note was not found

### Requirement: Undo lasts for the current Obsidian run
Agent writes SHALL be undoable until Obsidian restarts or the plugin reloads, and only the most recent writes up to a fixed number SHALL be kept. The Undo button SHALL say so in its tooltip. After a restart, a saved reply's card lines SHALL show no Undo button.

#### Scenario: After a restart
- **GIVEN** the agent applied an edit, and Obsidian restarted
- **WHEN** the user opens that conversation
- **THEN** the card's line shows no Undo button, and "Undo last agent edit" says there is nothing to undo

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

### Requirement: Undo notes are sent once, in order, for applied undos only
There SHALL be one note per applied undo, sent once, in the order the undos happened. A refused or failed undo SHALL send nothing. An undo while a reply of that conversation is running SHALL be sent with the next message, not to the running reply. When the conversation no longer exists, its note SHALL be dropped.

#### Scenario: A refused undo sends nothing
- **GIVEN** the user's Undo was refused because the note changed since the agent's edit
- **WHEN** the user sends the next message in that conversation
- **THEN** the agent gets the user's message with no note

#### Scenario: Two undos in a row
- **GIVEN** the user undid the agent's edit of `B.md`, then the one of `A.md`, both from one conversation
- **WHEN** the user sends the next message in that conversation
- **THEN** the agent gets one note with two lines, `B.md` first, then `A.md`, and the message after that gets no note

#### Scenario: An undo while a reply runs
- **GIVEN** a reply of a conversation is running, and the user undoes an earlier edit of that conversation
- **WHEN** the reply ends and the user sends the next message
- **THEN** the note goes with that message, and the running reply got none

### Requirement: Undo is logged without note content
Each undo SHALL be logged from `vault-tools`: at info when it is applied (the path, whether the note was restored or moved to the trash, and the trigger: `button` or `command`), and at info when it is refused (the path, the reason and the trigger). A restore or trash that fails in the vault SHALL be logged at error and shown in a notice. No log line SHALL contain note text.

#### Scenario: A refused undo
- **WHEN** an undo from the Undo button is refused because the note changed
- **THEN** the log has a `vault-tools` info line naming the path, "note changed" and `button`, and no text of the note

#### Scenario: An undo from the command
- **WHEN** "Undo last agent edit" restores a note
- **THEN** the log has a `vault-tools` info line naming the path, "restored" and `command`

### Requirement: The write tools describe note text as Obsidian Flavored Markdown
The tool definitions of `vault_create_note` and `vault_edit_note` SHALL say that the note text is Obsidian Flavored Markdown. Their `content` and `new_text` parameter descriptions SHALL say the same and SHALL say that the text is not wrapped in a code fence, so every caller of the write tools, including sub-agents, sees the note format.

#### Scenario: The write tool definitions
- **WHEN** the vault tools are offered to a chat session
- **THEN** the description of `vault_create_note` and of `vault_edit_note` says Obsidian Flavored Markdown
- **AND** the `content` description of `vault_create_note` and the `new_text` description of `vault_edit_note` say Obsidian Flavored Markdown and not in a code fence

### Requirement: Every chat session offers the Notes Explorer for note research
Every chat session SHALL offer the agent a "Notes Explorer" sub-agent, whatever "Agents can change notes" says. It SHALL have only the vault tools that read, list and search notes, run on the conversation's model, and link the notes it used as wikilinks. The agent SHALL be able to pick it without the user naming it. No chat session SHALL offer the built-in `explore` sub-agent. Starting the Notes Explorer SHALL ask first, like every sub-agent start.

#### Scenario: Offered with note changes on or off
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** the agent is offered the Notes Explorer sub-agent, whose only tools are the vault tools that read a note, list a folder and search notes

#### Scenario: The Notes Explorer cannot write
- **GIVEN** the user allowed the start of a Notes Explorer sub-agent
- **WHEN** it is asked to change a note
- **THEN** it has no tool that creates or edits a note, no write card appears, and the note is unchanged

#### Scenario: `explore` is not offered
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** the built-in `explore` sub-agent is not among the sub-agents the agent is offered

#### Scenario: A sub-agent asked about notes reads them through the vault tools
- **GIVEN** `Projects/Plan.md` mentions a code word
- **WHEN** the user asks the agent to use a sub-agent to find which note mentions the code word, without naming a sub-agent
- **THEN** a card asks to start the sub-agent
- **AND** after the user allows it, the reply shows a "Notes Explorer" sub-agent block with vault tool calls inside it and no card for them
- **AND** the reply names the note as `[[Projects/Plan]]`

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

### Requirement: Write cards name the note by its label
A write card SHALL name its note above the diff by the note's label (the shortest unique name without `.md`), linked to the note, with the size of the change; a new note's link SHALL show as unresolved, and the card SHALL name the folder the new note will be created in, or say that it goes to the vault root.

#### Scenario: The note named above the diff
- **GIVEN** the vault has `Projects/Plan.md`, the only note named "Plan", and no `Projects/Ideas.md`
- **WHEN** the agent edits two lines of `Projects/Plan.md`, and another call creates `Projects/Ideas.md` with 5 lines
- **THEN** the edit's card names "Plan" as a link to `Projects/Plan`, with the number of lines removed and added
- **AND** the create's card names "Ideas" in the unresolved look, says it is a new note in `Projects` and gives its number of lines
- **AND** neither shows `.md`

#### Scenario: A new note from a link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`
- **WHEN** the agent creates `[[Ideas]]` with 3 lines and its card opens
- **THEN** the card names "Ideas" in the unresolved look, says it is a new note in `Inbox` and gives 3 lines, before the user answers

#### Scenario: A new note at the vault root
- **WHEN** the agent creates a note that goes to the vault root
- **THEN** its card says that the new note goes to the vault root

### Requirement: Undo notices name the note by its label
Every undo notice that names a note SHALL name it by its label as a link: while the note exists, a click opens it; once it no longer exists, the link SHALL show as unresolved, and a click SHALL NOT create the note but SHALL say that the note was not found. Whether the note exists SHALL be checked when the link is clicked.

#### Scenario: Undo an edit
- **GIVEN** the user allowed an edit of `Projects/Plan.md`
- **WHEN** the user clicks Undo on that card's line, or runs "Undo last agent edit"
- **THEN** a notice says that the agent's edit of "Plan" was undone, with "Plan" as a link that opens the note

#### Scenario: Undo a created note
- **GIVEN** the user allowed the agent to create `Projects/Ideas.md`
- **WHEN** the user clicks Undo on that card's line
- **THEN** a notice says that "Ideas" was moved to the trash, with "Ideas" as a link in the unresolved look
- **AND** when the user clicks "Ideas", no note is created, and a notice says that the note "Ideas" was not found

#### Scenario: The note is gone after the notice was shown
- **GIVEN** a notice says that the agent's edit of "Plan" was undone, with "Plan" as a link
- **WHEN** the user deletes `Projects/Plan.md` and then clicks "Plan" in the notice
- **THEN** no note is created, and a notice says that the note "Plan" was not found

### Requirement: A create link places the note as Obsidian does
The create tool SHALL place a note given as a link where Obsidian creates the note for an unresolved link followed from no note: a link with a folder part at that path from the vault root; a link without a folder in the folder "Default location for new notes" gives, where a click on that link in the chat creates it. Display text SHALL be ignored. The scope rules SHALL be checked on the resulting path.

#### Scenario: A link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`, and the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas]]` and the user clicks Allow once
- **THEN** the note `Inbox/Ideas.md` exists with the agent's text, and the agent is told that `[[Inbox/Ideas]]` was created

#### Scenario: A link without a folder lands where a click in the chat creates it
- **GIVEN** the vault has no note named "Ideas", whatever "Default location for new notes" is
- **WHEN** the agent creates `[[Ideas]]` and the user clicks Allow once
- **THEN** the note is created in the folder where a click on an unresolved `[[Ideas]]` in a reply would create it

#### Scenario: A link with a folder
- **GIVEN** the vault has no folder `Some Folder` and no note named "Scratch"
- **WHEN** the agent creates `[[Some Folder/Scratch]]` and the user clicks Allow once
- **THEN** the folder `Some Folder` and the note `Some Folder/Scratch.md` exist, whatever "Default location for new notes" is

#### Scenario: A link without a folder outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, and "Default location for new notes" is the vault root
- **WHEN** the agent creates `[[Ideas]]`
- **THEN** no card opens and nothing is written
- **AND** the agent is told that `[[Ideas]]` is outside the folders the user allows, that new notes without a folder go to the vault root, and to give a link with a folder inside them, such as `[[Projects/Ideas]]`

### Requirement: A create link that names a note or a heading is refused
The create tool SHALL refuse a link that already names a note, as Obsidian would open that note instead of creating one, without naming a note outside the scope; and a link with a heading or block part.

#### Scenario: A link that already names a note
- **GIVEN** the vault has `Projects/Ideas.md`, and Obsidian resolves `[[Ideas]]` to it
- **WHEN** the agent creates `[[Ideas]]`
- **THEN** no card opens, nothing is written, and the agent is told that `[[Ideas]]` already names `[[Projects/Ideas]]` and to use the edit tool

#### Scenario: A link that names a note outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, and Obsidian resolves `[[Diary]]` to `Journal/Diary.md`
- **WHEN** the agent creates `[[Diary]]`
- **THEN** no card opens and nothing is written
- **AND** the agent is told that `[[Diary]]` already names a note outside the folders the user allows, without `Journal/Diary.md` or `[[Journal/Diary]]`

#### Scenario: A link with a heading
- **WHEN** the agent creates `[[Ideas#Goals]]`
- **THEN** no card opens, nothing is written, and the agent is told that a new note's link takes no heading or block

### Requirement: The create tool's description gives a link
The create tool's description SHALL give a full-folder link as its example, say where a link without a folder puts the note and that a vault path works too, and show no example ending in `.md`.

#### Scenario: The description
- **WHEN** a chat session is created
- **THEN** the create tool's description gives an example full-folder link such as `[[Projects/Ideas]]`, says that a link without a folder goes where Obsidian creates new notes and that a vault path works too, and contains no example ending in `.md`
