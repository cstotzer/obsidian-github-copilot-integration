## ADDED Requirements

### Requirement: The labels under a message name each note by its label
Each label under a sent message SHALL name its note by the note's label (the shortest unique name without `.md`, as of when the message is shown), as a link to the note's full path. A selection's label SHALL keep its lines after the note's label.

#### Scenario: A label of a note whose name is shared
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`
- **WHEN** a message sent with `Work/Plan.md` active is shown
- **THEN** its label reads "Work/Plan" and links to `Work/Plan`, without `.md`

#### Scenario: A selection's label
- **GIVEN** a message was sent with lines 3 to 8 of `Projects/Ideas.md` selected, the only note named "Ideas"
- **WHEN** the message is shown
- **THEN** its label names "Ideas" as a link to `Projects/Ideas`, followed by the selected lines 3 to 8

## MODIFIED Requirements

### Requirement: The chat shows the note it sends as context
The chat SHALL show the context items the next message would carry as chips in one row above the input: the active Markdown note, named by its label as a link to the note, and a selection sent to the chat. The row SHALL update when another note becomes active, when the active note's selection changes and when the user removes or restores a chip, and SHALL be empty when there is no item. The toolbar SHALL no longer show a note name.

#### Scenario: Switch notes
- **GIVEN** the chat is open and the chip row shows "Meeting notes"
- **WHEN** the user opens the note "Ideas"
- **THEN** the chip row shows "Ideas" instead

#### Scenario: All notes closed
- **WHEN** the user closes every note and no selection was sent to the chat
- **THEN** the chip row shows no chip

#### Scenario: Two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`
- **WHEN** the user opens `Work/Plan.md`
- **THEN** the chip shows "Work/Plan"

#### Scenario: Click the chip's note
- **GIVEN** the chip shows the active note "Ideas"
- **WHEN** the user clicks "Ideas" with Cmd/Ctrl held
- **THEN** the note opens in a new tab, and the chip stays

### Requirement: The user removes the active note from the context
The active-note chip SHALL have a close button. After it is used, messages SHALL NOT carry that note while it stays the active note, and the chip row SHALL offer a restore chip that names the note by its label as a link to the note, with a separate button that brings it back. A click on the label SHALL open the note and SHALL NOT restore it. When another note becomes active, its chip SHALL show as usual. The removal SHALL belong to the chat view and SHALL NOT be saved.

#### Scenario: Remove the note and ask twice
- **GIVEN** the active note is "Diary" and its chip shows
- **WHEN** the user clicks the chip's close button and sends two messages
- **THEN** neither message carries "Diary", and the chip row shows a restore chip for "Diary"

#### Scenario: Restore the note
- **GIVEN** the user removed the chip of the active note "Diary"
- **WHEN** the user clicks the restore chip's button and sends a message
- **THEN** the message carries "Diary"

#### Scenario: Open the removed note from the restore chip
- **GIVEN** the user removed the chip of the active note "Diary"
- **WHEN** the user clicks "Diary" on the restore chip with Cmd/Ctrl held
- **THEN** the note opens in a new tab
- **AND** the restore chip stays, and the next message does not carry "Diary"

#### Scenario: Another note becomes active
- **GIVEN** the user removed the chip of the active note "Diary"
- **WHEN** the user opens "Plan"
- **THEN** the chip row shows "Plan" as a normal chip

#### Scenario: The restore chip of a note with a shared name
- **GIVEN** the vault has `Work/Diary.md` and `Home/Diary.md`, and `Work/Diary.md` is active
- **WHEN** the user removes its chip
- **THEN** the restore chip names "Work/Diary" as a link to `Work/Diary`

### Requirement: Selected text can be sent to the chat
When text is selected in a note, the editor's context menu SHALL offer "Send to Copilot Chat". Choosing it SHALL open or focus the chat, show a selection chip in the chip row that names the source note by its label as a link to the note, with the start of the selected text, and put the focus into the chat input. A second selection sent this way SHALL replace the first. Without a selection the menu item SHALL NOT be shown.

#### Scenario: Send a selection with the chat closed
- **GIVEN** no chat view is open and the user selected a paragraph in "Meeting notes"
- **WHEN** the user right-clicks and chooses "Send to Copilot Chat"
- **THEN** the chat opens with a selection chip naming "Meeting notes" and showing the start of the paragraph, and the input has the focus

#### Scenario: No selection
- **WHEN** the user right-clicks in a note without selecting text
- **THEN** the context menu has no "Send to Copilot Chat" item

#### Scenario: A selection from one of two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`
- **WHEN** the user selects text in `Work/Plan.md` and chooses "Send to Copilot Chat"
- **THEN** the selection chip names "Work/Plan" as a link to `Work/Plan`
