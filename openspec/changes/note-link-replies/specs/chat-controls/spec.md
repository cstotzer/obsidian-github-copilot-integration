## MODIFIED Requirements

### Requirement: Copy and Insert use only the reply's own text
Copy and Insert SHALL use the reply's text as Markdown source: the text the agent wrote, with separate parts joined by a blank line, and with vault paths and links to notes as the reply shows them, each as a link to the note's full path with its label. They SHALL NOT include tool or sub-agent blocks, reasoning, or the reply's cancel, error or interrupted note. A reply that has no text of its own SHALL NOT show Copy or Insert.

#### Scenario: Reply with a tool call
- **GIVEN** a completed reply shows text, a tool block, then more text
- **WHEN** the user clicks Copy
- **THEN** the clipboard holds the two texts separated by a blank line, and nothing of the tool block

#### Scenario: Cancelled reply with text
- **GIVEN** a reply was cancelled after a paragraph streamed
- **WHEN** the user clicks Insert
- **THEN** only the paragraph is inserted, without the cancel note

#### Scenario: Reply with only a note
- **GIVEN** a reply was cancelled before any text arrived
- **THEN** it shows no Copy or Insert button

#### Scenario: Reply with a vault path
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and no other note named "Pipapo", and a completed reply says "see `Tools/File Formats/Pipapo.md`" and "[[Tools/File Formats/Pipapo]]"
- **WHEN** the user clicks Copy, or Insert into an open note
- **THEN** the text holds "see [[Tools/File Formats/Pipapo|Pipapo]]" and "[[Tools/File Formats/Pipapo|Pipapo]]"
- **AND** the saved reply still holds the agent's text

#### Scenario: Reply with a Markdown link labelled with its own path
- **GIVEN** the vault has `Projects/Plan.md` and no other note named "Plan", and a completed reply says "[Projects/Plan.md](Projects/Plan.md)" and "[the plan](Projects/Plan.md)"
- **WHEN** the user clicks Copy
- **THEN** the text holds "[[Projects/Plan|Plan]]" and "[the plan](Projects/Plan.md)"

#### Scenario: Reply with a code block
- **GIVEN** a completed reply has a fenced code block holding `Projects/Plan.md`
- **WHEN** the user clicks Copy
- **THEN** the code block is copied unchanged
