## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: A create link places the note as Obsidian does
The create tool SHALL place a note given as a link where Obsidian creates the note for an unresolved link followed from no note: a link with a folder part at that path from the vault root; a link without a folder in the folder "Default location for new notes" gives, where a click on that link in the chat creates it. Display text SHALL be ignored. The scope rules SHALL be checked on the resulting path.

#### Scenario: A link without a folder
- **GIVEN** "Default location for new notes" is the folder `Inbox`, and the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas]]` and the user clicks Allow once
- **THEN** the note `Inbox/Ideas.md` exists with the agent's text, and the agent is told that `[[Inbox/Ideas]]` was created

#### Scenario: A link without a folder lands where a click in the chat creates it
- **GIVEN** the vault has no note named "Ideas", whatever "Default location for new notes" is
- **WHEN** the agent creates `[[Ideas]]`, and in another vault in the same state the user clicks an unresolved `[[Ideas]]` in a reply
- **THEN** both notes are created in the same folder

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
