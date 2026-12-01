# Spec Delta

## ADDED Requirements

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

### Requirement: Undo does not depend on the scope or the vault tools setting
An undo SHALL NOT depend on "Allowed folders" or on "Vault tools in chat". It only reverses the agent's own write, and only while the note still holds the text the agent wrote.

#### Scenario: The folder is no longer allowed
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then set "Allowed folders" to `Journal` and turned "Vault tools in chat" off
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
An undo SHALL change the vault only if the note still holds exactly the text the agent wrote. Otherwise it SHALL change nothing and show a notice naming the note and the reason: the note changed since the agent's write, or it no longer exists. The Undo button SHALL stay available, so the user can try again after reverting their own change.

#### Scenario: The user typed in the note after the write
- **GIVEN** the agent's edit of `Projects/Plan.md` was applied, and the user then typed in the note
- **WHEN** the user clicks Undo on that card's line
- **THEN** the note keeps the user's typing, and a notice says that `Projects/Plan.md` changed since the agent's edit and was not undone

#### Scenario: The note was renamed
- **GIVEN** the agent created `Projects/Ideas.md`, and the user then renamed it
- **WHEN** the user clicks Undo
- **THEN** nothing is moved to the trash, and a notice says that `Projects/Ideas.md` no longer exists

### Requirement: Undo lasts for the current Obsidian run
Agent writes SHALL be undoable until Obsidian restarts or the plugin reloads, and only the most recent writes up to a fixed number SHALL be kept. The Undo button SHALL say so in its tooltip. After a restart, a saved reply's card lines SHALL show no Undo button.

#### Scenario: After a restart
- **GIVEN** the agent applied an edit, and Obsidian restarted
- **WHEN** the user opens that conversation
- **THEN** the card's line shows no Undo button, and "Undo last agent edit" says there is nothing to undo

### Requirement: The agent is told about an undo with the next message
After an undo is applied, the plugin SHALL tell the agent of the conversation the write came from, with that conversation's next user message, before the user's text and not shown as part of the user's message in the chat. The note SHALL name the note and the tool, say that the user undid the agent's edit or creation and that the note is back to its earlier text or in the trash, and ask the agent to read it again before relying on it. It SHALL hold no note text.

#### Scenario: Undo from the button
- **GIVEN** the agent's edit of `Animals/Sloths.md` in a conversation was applied, and the user clicked Undo on its card's line
- **WHEN** the user sends "What did you change in Sloths?" in that conversation
- **THEN** the agent gets, before that text, a note that the user undid its vault_edit_note of `Animals/Sloths.md`, that the note is back to its earlier text, and that it should read it again; the chat shows the user's message without the note

#### Scenario: Undo from the command
- **GIVEN** the agent created `Projects/Ideas.md` in a conversation, and the user ran "Undo last agent edit"
- **WHEN** the user sends the next message in that conversation
- **THEN** the agent gets a note that the user undid its vault_create_note of `Projects/Ideas.md` and that the note is in the trash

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
