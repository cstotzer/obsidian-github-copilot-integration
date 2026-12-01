# Spec Delta

## MODIFIED Requirements

### Requirement: A saved reply keeps its timeline in compact form
A saved reply SHALL keep its text, its notes, and its tool and sub-agent blocks with name, title, status, how each ended and its short reason, summary, arguments and output. Arguments, output and the full reason longer than the saved limit SHALL be cut, and the block SHALL say that the rest was not saved. Reasoning SHALL NOT be saved. A block saved without how it ended SHALL keep its look, except a sub-agent's error, which moves onto its row.

#### Scenario: Long tool output
- **GIVEN** a reply's tool call returned output longer than the saved limit
- **WHEN** the conversation is saved and the chat is opened after a restart
- **THEN** the tool's block shows the output up to the limit and says that the rest was not saved

#### Scenario: Reasoning is not kept
- **GIVEN** a reply showed reasoning
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the reply shows no reasoning line

#### Scenario: How a call ended is kept
- **GIVEN** a reply holds a refused write and a call the user denied with a comment
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the write's block shows a red cross and "refused: <reason>", and the denied call's block shows "denied by you" with the comment when expanded

#### Scenario: A reply saved by an earlier version
- **GIVEN** a reply was saved by a version without endings, with a denied and a failed tool call
- **WHEN** the user opens the chat
- **THEN** the denied call shows the denied icon and the failed call a red cross, as before

#### Scenario: A failed sub-agent saved by an earlier version
- **GIVEN** a reply was saved by a version without endings, with a sub-agent that failed with a multi-line error
- **WHEN** the user opens the chat
- **THEN** the sub-agent's block shows a red cross and the error's first line on its row, with no line below the row
- **AND** expanding it shows the whole error
