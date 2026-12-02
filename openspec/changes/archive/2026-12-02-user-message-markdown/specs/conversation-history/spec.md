## MODIFIED Requirements

### Requirement: The chat reopens the current conversation
When the chat view opens and conversations are saved, it SHALL show the current conversation's messages in their order: the user's messages rendered as Markdown, and replies with their saved timeline, their text rendered as Markdown. Saved tool and sub-agent blocks SHALL expand like those of a live reply.

#### Scenario: Reopen after a restart
- **GIVEN** a conversation with two exchanges is the current conversation
- **WHEN** Obsidian restarts and the user opens the chat
- **THEN** the chat shows the four messages in the order they were sent, with the user's messages and the replies rendered as Markdown

#### Scenario: Close and reopen the chat
- **GIVEN** the chat shows a conversation
- **WHEN** the user closes the chat view and opens it again
- **THEN** the same conversation is shown

#### Scenario: Expand a saved tool block
- **GIVEN** the chat reopened a reply with a tool block
- **WHEN** the user clicks the block
- **THEN** it expands and shows the saved arguments and output
