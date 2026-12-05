## ADDED Requirements

### Requirement: The agent creates a note while note changes are on
While "Agents can change notes" is on, a chat agent SHALL be able to create a Markdown note inside the scope with a given text, given the new note's link or its vault path, without an approval card. Missing folders on the note's path SHALL be created with it. A path where a note already exists, also one that appears just before the write, or where a note or folder exists with a different case, SHALL be refused. The result SHALL name the created note by its link from the vault root.

#### Scenario: Create a note
- **GIVEN** "Agents can change notes" is on
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** no card opens, the note exists with the agent's text, and the agent is told that `[[Projects/Ideas]]` was created, without `Projects/Ideas.md`
- **AND** the Changed notes block lists the note

#### Scenario: The note exists
- **GIVEN** `Projects/Ideas.md` exists
- **WHEN** the agent creates `Projects/Ideas.md`
- **THEN** nothing is written, the block's row reads "refused: note exists", and the agent is told that `[[Projects/Ideas]]` exists and to use the edit tool

#### Scenario: No note given
- **WHEN** the agent calls the create tool without a path
- **THEN** the call is refused with an example link such as `[[Folder/Note]]`
- **AND** creating that example link is accepted by the tool

### Requirement: Several edits to one note in one step all apply
When the agent sends several edits to the same note in one step, each SHALL apply to the note's text as the edits before it left it, so that every edit whose passage occurs exactly once at that moment is written and none undoes another. Each applied edit SHALL join the note's open review in the conversation.

#### Scenario: Three edits in one step
- **GIVEN** "Agents can change notes" is on, and `Test/Edits.md` has the sections "A", "B" and "C", each with one line of text
- **WHEN** the agent rewrites the line under each section with three `vault_edit_note` calls in one step
- **THEN** no card opens, all three calls succeed, and the note holds all three new lines
- **AND** the Changed notes block lists `Test/Edits.md` once, and Decline restores the three original lines

#### Scenario: Two edits of the same passage
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once
- **WHEN** the agent sends two edits in one step, each replacing "Status: draft"
- **THEN** the edit that runs first is written, and the other is refused because the passage no longer occurs, telling the agent to read the note again

### Requirement: A write shows in the chat as its tool block
An agent's write SHALL show in the reply as its tool block, as a read does: the row names the note by its label (the shortest unique name without `.md`), linked to the note once it exists, and the block holds the tool's result. No approval card and no "Allowed …" line SHALL show for it.

#### Scenario: An edit's row
- **GIVEN** the vault has `Projects/Plan.md`, the only note named "Plan"
- **WHEN** the agent edits `Projects/Plan.md`
- **THEN** the call's row names "Plan" as a link to `Projects/Plan`, without `.md`, and expanding it shows the result naming `[[Projects/Plan]]`

#### Scenario: A created note's row
- **GIVEN** "Default location for new notes" is the folder `Inbox`, and the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas]]` and the call ends
- **THEN** the call's row names "Ideas" as a link to `Inbox/Ideas`

### Requirement: The write texts say that changes apply at once
The descriptions of `vault_create_note` and `vault_edit_note`, and the chat's system message while "Agents can change notes" is on, SHALL NOT say that the user approves each change. The system message SHALL say that the user reviews the changes afterwards and may decline them. The edit tool's description SHALL still say that its passage must be copied from the note's current text and occur exactly once, and to call it once per change.

#### Scenario: The tool descriptions
- **WHEN** a chat session with the write tools is created
- **THEN** neither write tool's description says that the user approves or must approve the change
- **AND** the edit tool's description says to call it once per change

#### Scenario: The system message
- **GIVEN** "Agents can change notes" is on
- **WHEN** a new conversation starts
- **THEN** its system message does not say that the user approves each change, and says that the user reviews the changes and may decline them

### Requirement: Agent writes are logged without note content
An applied write SHALL be logged from `vault-tools` at info with the tool, the path, the note's size before and after and, for a created note, the rule that placed it. A refused write SHALL be logged at warn with the tool, the path or link and the reason, also when an edit's passage is missing from the note's current text or occurs several times. A failed write SHALL be logged at error. No log line SHALL contain note text, the passage or the new text.

#### Scenario: An applied edit
- **WHEN** the agent edits `Projects/Plan.md` and it is written
- **THEN** the log has a `vault-tools` info line naming `vault_edit_note`, `Projects/Plan.md` and both sizes, and no text of the note

#### Scenario: A passage no longer in the note
- **WHEN** an edit is refused because its passage is not in the note's current text
- **THEN** the log has a `vault-tools` warn line naming the tool, the path and that the old text was not found, and no text of the passage

#### Scenario: A write call at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent creates a note
- **THEN** no log line, from any source, holds the note's text

#### Scenario: A note created from a link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`
- **WHEN** the agent creates `[[Ideas]]` and it is written
- **THEN** the log has a `vault-tools` info line naming `vault_create_note`, `Inbox/Ideas.md`, its size and that the location for new notes placed it

## MODIFIED Requirements

### Requirement: The user turns note changes on and off
The "Vault tools" section SHALL offer "Agents can change notes" (on or off; default off); its description SHALL say that changes apply at once and are reviewed in the Changed notes block. Every new chat session SHALL get the vault read tools, and only while the setting is on also the tools that create and edit notes. While it is off, a write call in an open session SHALL be refused, telling the agent that changing notes is turned off. The change SHALL apply without a restart.

#### Scenario: Off by default
- **GIVEN** the plugin was just installed
- **WHEN** the user opens the "Vault tools" section
- **THEN** "Agents can change notes" is off

#### Scenario: The setting's description
- **WHEN** the user opens the "Vault tools" section
- **THEN** the description of "Agents can change notes" says that changes apply at once and that they are reviewed in the Changed notes block above the chat input
- **AND** it does not say that each change waits for the user's approval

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

### Requirement: The agent edits a note by replacing one exact passage
While "Agents can change notes" is on, a chat agent SHALL be able to change a Markdown note inside the scope, without a card, by giving a passage and its replacement. The passage SHALL be looked for in the note's text as it is when the write runs, in one read-and-write step that loses no key the user types meanwhile, and SHALL occur there exactly once; otherwise nothing SHALL be written and the agent SHALL be told to read the note again. The result SHALL name the note by its link.

#### Scenario: Edit a note
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once
- **WHEN** the agent replaces "Status: draft" with "Status: final"
- **THEN** no card opens, and the note contains "Status: final" where "Status: draft" was, and nothing else in it changed

#### Scenario: Edit a note by its link
- **GIVEN** `Projects/Plan.md` contains "Status: draft" once, and Obsidian resolves `[[Plan]]` to it
- **WHEN** the agent edits `[[Plan]]`, replacing "Status: draft" with "Status: final"
- **THEN** that note changes, and the agent is told `[[Projects/Plan]]` was edited
- **AND** Decline on `Plan` in the Changed notes block restores "Status: draft"

#### Scenario: Edit a note by a heading link
- **GIVEN** `Projects/Plan.md` has a heading "## Goals" and contains "Status: draft" once, above that heading
- **WHEN** the agent edits `[[Plan#Goals]]`, replacing "Status: draft" with "Status: final"
- **THEN** the passage is found in the whole note, not only in the section, and `Projects/Plan.md` contains "Status: final"

#### Scenario: The user edited another line first
- **GIVEN** the agent read `Projects/Plan.md`, which contains "Status: draft" once, and the user then added a line "Owner: Kim" elsewhere in it
- **WHEN** the agent replaces "Status: draft" with "Status: final"
- **THEN** the note contains "Status: final" and still contains "Owner: Kim"

#### Scenario: The user changed the passage first
- **GIVEN** the agent read `Projects/Plan.md`, which contained "Status: draft", and the user then changed that line to "Status: review"
- **WHEN** the agent replaces "Status: draft" with "Status: final"
- **THEN** nothing is written, the note keeps "Status: review", the block's row reads "refused: old text not found", and the agent is told to read the note again

#### Scenario: The passage occurs twice
- **GIVEN** `Projects/Plan.md` contains "TODO" twice
- **WHEN** the agent replaces "TODO" with "DONE"
- **THEN** nothing is written, and the agent is told the passage occurs 2 times in `[[Projects/Plan]]` and to include more of the surrounding text

#### Scenario: Windows line endings
- **GIVEN** a note whose lines end in carriage return and line feed
- **WHEN** the agent replaces a passage of two lines that it wrote with plain line feeds
- **THEN** the passage is found, and the note keeps its line endings

### Requirement: Sub-agents use the vault tools like the agent that started them
A sub-agent that a chat agent starts SHALL get the same vault tools, with the same scope and the same setting. Its reads, and its writes while "Agents can change notes" is on, SHALL run without a card and show as tool blocks inside the sub-agent's block. Its applied writes SHALL join the open reviews of the conversation that started it.

#### Scenario: A sub-agent reads a note
- **GIVEN** the user allowed a sub-agent start
- **WHEN** the sub-agent reads `Projects/Plan.md`
- **THEN** it gets the note's text without a card, and the read's block shows inside the sub-agent's block

#### Scenario: A sub-agent edits a note
- **GIVEN** the user allowed a sub-agent start, and "Agents can change notes" is on
- **WHEN** the sub-agent edits `Projects/Plan.md`
- **THEN** no card opens, the edit's block shows inside the sub-agent's block, and the Changed notes block lists `Plan`

### Requirement: A create link places the note as Obsidian does
The create tool SHALL place a note given as a link where Obsidian creates the note for an unresolved link followed from no note: a link with a folder part at that path from the vault root; a link without a folder in the folder "Default location for new notes" gives, where a click on that link in the chat creates it. Display text SHALL be ignored. The scope rules SHALL be checked on the resulting path.

#### Scenario: A link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`, and the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas]]`
- **THEN** the note `Inbox/Ideas.md` exists with the agent's text, and the agent is told that `[[Inbox/Ideas]]` was created

#### Scenario: A link without a folder lands where a click in the chat creates it
- **GIVEN** the vault has no note named "Ideas", whatever "Default location for new notes" is
- **WHEN** the agent creates `[[Ideas]]`
- **THEN** the note is created in the folder where a click on an unresolved `[[Ideas]]` in a reply would create it

#### Scenario: A link with a folder
- **GIVEN** the vault has no folder `Some Folder` and no note named "Scratch"
- **WHEN** the agent creates `[[Some Folder/Scratch]]`
- **THEN** the folder `Some Folder` and the note `Some Folder/Scratch.md` exist, whatever "Default location for new notes" is

#### Scenario: A link without a folder outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`, and "Default location for new notes" is the vault root
- **WHEN** the agent creates `[[Ideas]]`
- **THEN** no card opens and nothing is written
- **AND** the agent is told that `[[Ideas]]` is outside the folders the user allows, that new notes without a folder go to the vault root, and to give a link with a folder inside them, such as `[[Projects/Ideas]]`

## REMOVED Requirements

### Requirement: The agent creates a note after the user approves it
**Reason**: Writes no longer ask while "Agents can change notes" is on (Christoph, 2026-12-05, drafts/agent-write-review.md). Replaced by "The agent creates a note while note changes are on".
**Migration**: The user reviews a created note in the Changed notes block; Decline moves it to the trash while the user has not edited it.

### Requirement: A write card shows the change as a diff
**Reason**: There is no write card any more. The user sees the change in the note itself and reviews it in the Changed notes block; editor highlights follow in `change-highlights`. Saved replies never kept the diff, so answered write cards in older conversations still show as their one line.
**Migration**: Open the note from the Changed notes block; Decline reverts the agent's changes the user did not touch.

### Requirement: A write runs only if the note is still as shown
**Reason**: Nothing is shown before the write any more. An edit now applies to the note's current text in one read-and-write step ("The agent edits a note by replacing one exact passage"), and a create still fails when a note is at the path. The setting and the scope are still checked on every call.
**Migration**: None.

### Requirement: A denied write changes nothing
**Reason**: There is no card to deny. Saying no happens after the write, with Decline in the Changed notes block, which reverts the agent's change and keeps the user's own edits.
**Migration**: Decline the note in the Changed notes block.

### Requirement: Write cards name the note by its label
**Reason**: There is no write card any more. The write's tool block names the note by its label ("A write shows in the chat as its tool block"), and so does the Changed notes block.
**Migration**: None.

### Requirement: Vault writes are logged without note content
**Reason**: Its scenario for a note that changed between card and write no longer happens. Replaced by "Agent writes are logged without note content", which keeps the applied, debug and placement scenarios and adds the warn line for a passage that is no longer in the note.
**Migration**: None.
