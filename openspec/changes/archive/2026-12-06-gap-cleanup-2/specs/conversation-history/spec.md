## MODIFIED Requirements

### Requirement: A reply saved while it ran shows as interrupted
When the conversations are saved while a reply still runs and the reply cannot be saved again once it has ended, for example because Obsidian quits during the reply, a later start SHALL show that reply as ended: its text rendered as Markdown, its running blocks as stopped, a note that the reply was interrupted, and Copy and Insert when it has text. A reply whose chat view was closed SHALL show as cancelled instead.

#### Scenario: Obsidian quits during a reply
- **GIVEN** a reply was streaming and had shown a paragraph and a running tool call
- **WHEN** Obsidian quits and starts again, and the user opens the chat
- **THEN** the reply shows the paragraph rendered as Markdown, the tool call as stopped, and a note that the reply was interrupted
- **AND** the reply shows Copy and Insert

#### Scenario: The chat view was closed during a reply
- **GIVEN** a reply was streaming in a chat view and had shown a paragraph
- **WHEN** the user closes that chat view and opens the chat again
- **THEN** the reply shows the paragraph and the note "Cancelled", not that it was interrupted
