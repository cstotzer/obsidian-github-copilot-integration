# Spec Delta: vault-tools

## ADDED Requirements

### Requirement: The editor marks the lines of an open review
While a note has an open review, every editor that shows the note in Live Preview or Source mode SHALL mark each line the agent added or changed with a thin bar in the gutter, in the theme's accent colour. The marks SHALL NOT tint the text, SHALL NOT show deleted text and SHALL NOT shift the note's layout. Reading view SHALL show no marks.

#### Scenario: The agent changes two lines of an open note
- **GIVEN** `Projects/Plan.md` is open in Live Preview
- **WHEN** the agent changes "Status: draft" to "Status: final" and adds a line "Owner: Kim" below it
- **THEN** both lines have a bar in the gutter, no other line has one, and the text has no background tint

#### Scenario: Consecutive lines show one bar
- **GIVEN** `Projects/Plan.md` is open in Live Preview
- **WHEN** the agent adds three consecutive lines to it
- **THEN** the gutter shows one continuous bar beside the three lines

#### Scenario: Source mode
- **GIVEN** the agent changed a line of `Projects/Plan.md`
- **WHEN** the user switches the editor to Source mode
- **THEN** the changed line still has its bar

#### Scenario: Reading view
- **GIVEN** the agent changed a line of `Projects/Plan.md`
- **WHEN** the user switches the note to Reading view
- **THEN** the note shows no mark

#### Scenario: A table the agent changed
- **GIVEN** `Projects/Plan.md` is open in Live Preview
- **WHEN** the agent changes a row of a table in it
- **THEN** a bar shows in the gutter beside the rendered table, and the table is not moved

### Requirement: The editor marks where the agent removed lines
Where the agent removed lines and put nothing in their place, the editor SHALL show a small marker in the gutter at that line boundary. A removal at the end of the note SHALL be marked below the last line.

#### Scenario: Lines removed in the middle
- **GIVEN** `Projects/Plan.md` is open
- **WHEN** the agent removes two lines between "Goals" and "Risks"
- **THEN** a marker shows at the boundary above "Risks", and no line has a bar for the removal

#### Scenario: Lines removed at the end
- **WHEN** the agent removes the last three lines of `Projects/Plan.md`
- **THEN** a marker shows below the note's new last line

### Requirement: A note the agent created gets no marks
A note whose open review started with the agent creating it SHALL show no bars and no removal markers in the editor, also after later agent writes to it.

#### Scenario: A created note
- **GIVEN** the agent created `Projects/Ideas.md`
- **WHEN** the user opens `Projects/Ideas.md`
- **THEN** no line has a bar

### Requirement: The marks follow the user's typing
The marks SHALL stay on the agent's lines while the user types. A line the user adds SHALL never get a bar. A line the agent added or changed SHALL keep its bar when the user edits it, until the review closes. When the agent writes the note again, the marks SHALL be worked out again, still without marking the user's lines.

#### Scenario: The user adds a line next to the agent's line
- **GIVEN** the agent changed "Status: draft" to "Status: final" in the open `Projects/Plan.md`
- **WHEN** the user adds a line "Checked by Kim" directly below it
- **THEN** "Status: final" keeps its bar and "Checked by Kim" has none

#### Scenario: The user edits the agent's line
- **GIVEN** the agent changed "Status: draft" to "Status: final"
- **WHEN** the user changes that line to "Status: final (checked)"
- **THEN** the line keeps its bar

#### Scenario: The agent writes again after the user typed
- **GIVEN** the user added a line "Checked by Kim" to `Projects/Plan.md`, which has an open review
- **WHEN** the agent changes another line of the note
- **THEN** that line gets a bar and "Checked by Kim" still has none

### Requirement: Every editor of the note shows the marks
The marks SHALL show in every open editor of the note, in an editor that opens the note after the agent's write, and in an editor that shows the note after it was renamed or moved.

#### Scenario: Opened later
- **GIVEN** the agent edited `Projects/Plan.md` while it was not open
- **WHEN** the user opens `Projects/Plan.md`
- **THEN** the agent's lines have bars

#### Scenario: Two panes
- **GIVEN** `Projects/Plan.md` is open in two panes
- **WHEN** the agent edits it
- **THEN** both panes show the bars

#### Scenario: A renamed note
- **GIVEN** `Projects/Plan.md` has an open review and is open
- **WHEN** the user renames it to `Projects/Roadmap.md`
- **THEN** the editor still shows the bars

### Requirement: The marks cover every conversation's review of the note
When a note has open reviews in several conversations, the editor SHALL mark the agent's lines of all of them, whichever conversation the chat view shows.

#### Scenario: Two conversations changed one note
- **GIVEN** one conversation's agent changed the first line of `Projects/Plan.md` and another conversation's agent changed its last line
- **WHEN** the user opens `Projects/Plan.md`
- **THEN** both lines have bars

### Requirement: The marks go when the review closes
When a review is accepted, declined or closed because its note was deleted, the editor SHALL remove that review's marks at once. Marks of another conversation's open review of the same note SHALL stay.

#### Scenario: Accept
- **GIVEN** `Projects/Plan.md` shows bars of an open review
- **WHEN** the user accepts that review
- **THEN** the bars go and the text stays as it is

#### Scenario: Decline keeps the user's line unmarked
- **GIVEN** the agent changed "Status: draft" to "Status: final" in `Projects/Plan.md`, and the user added a line "Owner: Kim"
- **WHEN** the user declines the review
- **THEN** the note holds "Status: draft" and "Owner: Kim", and no line has a bar

#### Scenario: Another conversation's review stays
- **GIVEN** `Projects/Plan.md` has open reviews in two conversations
- **WHEN** the user accepts one of them
- **THEN** only the other review's lines keep their bars

### Requirement: A mark explains itself on hover
Hovering a bar or a removal marker SHALL show a tooltip saying the agent changed the note there and that the change is reviewed in the chat. A mark SHALL have no click action.

#### Scenario: Hover a bar
- **WHEN** the user hovers a bar
- **THEN** a tooltip says the line was changed by the agent and is reviewed in the chat

#### Scenario: Click a bar
- **WHEN** the user clicks a bar
- **THEN** nothing happens beyond what a click in the gutter does without the bar

### Requirement: A decline first saves text typed in the note
Before a decline reads a note, the text in the note's open editors SHALL be saved to the note, for an edited and a created note alike. If saving fails, nothing SHALL be declined, the review SHALL stay open, and a notice SHALL say the note could not be saved.

#### Scenario: Typed a moment before, created note
- **GIVEN** the agent created `Projects/Ideas.md`, and the user typed a word in it a moment ago
- **WHEN** the user runs "Decline agent changes in this note"
- **THEN** the note is not moved to the trash, a notice says it was not moved because the user edited it, and the typed word is in the note

#### Scenario: Saving fails
- **GIVEN** saving the open editor of `Projects/Plan.md` fails
- **WHEN** the user runs "Decline agent changes in this note"
- **THEN** the note is not changed, its review stays open, and a notice says the note could not be saved

### Requirement: Highlights are logged without note content
The highlights SHALL be logged from `vault-tools`: at debug when the marked lines of a note are worked out (path, number of marked lines and removal points, time taken), at error when the editor cannot show them for a note (path, the error), and at error when saving a note before a decline fails (path, the error). No line SHALL contain note text.

#### Scenario: Marks worked out
- **WHEN** the agent edits `Projects/Plan.md` and the editor marks two lines
- **THEN** the log has a `vault-tools` debug line naming `Projects/Plan.md` and 2, and no text of the note

#### Scenario: Save fails before a decline
- **WHEN** saving `Projects/Plan.md` fails before a decline
- **THEN** the log has a `vault-tools` error line naming `Projects/Plan.md`, with the error as a detail

## MODIFIED Requirements

### Requirement: The command "Decline agent changes in this note"
The plugin SHALL offer the command "Decline agent changes in this note", without a default hotkey. It SHALL decline the open review of the note in the active editor, as the block's Decline does, after saving the note's open editors. When the note has open reviews in two conversations, it SHALL decline the one shown in the active chat view, else the one with the newest write. Without an active note or an open review, a notice SHALL say so.

#### Scenario: Decline from the command
- **GIVEN** the agent edited `Projects/Plan.md`, and `Projects/Plan.md` is the active note
- **WHEN** the user runs "Decline agent changes in this note"
- **THEN** the agent's change is reverted and its review is closed

#### Scenario: No open review
- **WHEN** the user runs the command on a note without an open review
- **THEN** a notice says the note has no agent changes to decline

#### Scenario: Text typed just before the command
- **GIVEN** the agent edited `Projects/Plan.md`, and the user typed "Owner: Kim" in it a moment ago, not yet saved
- **WHEN** the user runs "Decline agent changes in this note"
- **THEN** the agent's change is reverted and "Owner: Kim" is in the note
