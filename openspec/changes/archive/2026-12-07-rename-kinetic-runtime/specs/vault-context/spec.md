## MODIFIED Requirements

### Requirement: Selected text can be sent to the chat
When text is selected in a note, the editor's context menu SHALL offer "Send to Kinetic chat". Choosing it SHALL open or focus the chat, show a selection chip in the chip row that names the source note by its label as a link to the note, with the start of the selected text, and put the focus into the chat input. A second selection sent this way SHALL replace the first. Without a selection the menu item SHALL NOT be shown.

#### Scenario: Send a selection with the chat closed
- **GIVEN** no chat view is open and the user selected a paragraph in "Meeting notes"
- **WHEN** the user right-clicks and chooses "Send to Kinetic chat"
- **THEN** the chat opens with a selection chip naming "Meeting notes" and showing the start of the paragraph, and the input has the focus

#### Scenario: No selection
- **WHEN** the user right-clicks in a note without selecting text
- **THEN** the context menu has no "Send to Kinetic chat" item

#### Scenario: A selection from one of two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`
- **WHEN** the user selects text in `Work/Plan.md` and chooses "Send to Kinetic chat"
- **THEN** the selection chip names "Work/Plan" as a link to `Work/Plan`

### Requirement: The selection chip goes with the next message
The next message the user sends SHALL carry the selection chip's text with its note's name, path and lines, after the active-note item and ahead of the user's text, and the chip SHALL then disappear. When the active note's own selection is the same text from the same note, the message SHALL carry it once. Dismissing the chip with its close button SHALL remove it without sending anything. When nothing is sent because Copilot is not connected, the chip SHALL stay.

#### Scenario: Ask about a selection
- **GIVEN** a selection chip holds a selected paragraph from "Meeting notes"
- **WHEN** the user sends "Rewrite this more briefly"
- **THEN** Copilot receives the paragraph with the note's name, followed by "Rewrite this more briefly"
- **AND** the selection chip disappears, and the following message carries no selection from it

#### Scenario: Dismiss the chip
- **GIVEN** a selection chip holds a selection
- **WHEN** the user clicks the chip's close button and then sends a message
- **THEN** the message carries no selection from that chip

#### Scenario: The same selection is still marked in the note
- **GIVEN** the user selected a paragraph in the active note "Plan", chose "Send to Kinetic chat", and the paragraph is still selected in the editor
- **WHEN** the user sends "Shorten this"
- **THEN** Copilot receives the paragraph once, not the full note

