# Spec Delta

## ADDED Requirements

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
- **THEN** the note keeps the user's typing and nothing else, the call's block shows as failed with "note changed" on its row, and the agent is told to read the note again
- **AND** the agent's message starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Turned off while the card is open
- **GIVEN** a card for a vault write is open
- **WHEN** the user turns "Vault tools in chat" off and then clicks Allow once
- **THEN** nothing is written, and the agent is told that vault tools are turned off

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
