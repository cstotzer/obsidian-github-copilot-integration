# conversation-history Specification

## Purpose

Saves chat conversations with the plugin data and restores them, so the user finds their conversation again after closing the chat or restarting Obsidian, and lets the user start a new conversation.

## Requirements

### Requirement: A conversation is saved when a reply ends
When a reply ends, whether it completed, failed or was cancelled, the plugin SHALL save the conversation with the plugin data: each message with its role, text and time, the conversation's model, and which conversation is current. A reply SHALL be saved with its timeline. The chat SHALL also save the conversations when the chat view closes.

#### Scenario: Completed reply survives a restart
- **GIVEN** the user sent a message and the reply completed
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the conversation shows the user's message and the reply

#### Scenario: Failed reply is saved too
- **GIVEN** a reply failed with an error after part of it streamed
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the conversation shows the user's message and the reply with the text received and the error

#### Scenario: Reply with a tool call
- **GIVEN** a reply called a tool that was denied, then completed
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the reply shows its text and the tool's block as denied, with its name and title

### Requirement: The chat reopens the current conversation
When the chat view opens and conversations are saved, it SHALL show the current conversation's messages in their order: the user's messages as plain text, and replies with their saved timeline, their text rendered as Markdown. Saved tool and sub-agent blocks SHALL expand like those of a live reply.

#### Scenario: Reopen after a restart
- **GIVEN** a conversation with two exchanges is the current conversation
- **WHEN** Obsidian restarts and the user opens the chat
- **THEN** the chat shows the four messages in the order they were sent, with the replies rendered as Markdown

#### Scenario: Close and reopen the chat
- **GIVEN** the chat shows a conversation
- **WHEN** the user closes the chat view and opens it again
- **THEN** the same conversation is shown

#### Scenario: Expand a saved tool block
- **GIVEN** the chat reopened a reply with a tool block
- **WHEN** the user clicks the block
- **THEN** it expands and shows the saved arguments and output

### Requirement: The first chat starts a conversation
When the chat view opens and no conversation is saved, it SHALL create a new, empty conversation, make it current and save it.

#### Scenario: First open in a vault
- **GIVEN** no conversation has been saved in this vault
- **WHEN** the user opens the chat
- **THEN** the chat shows an empty conversation
- **AND** the saved data holds that conversation as the current one

### Requirement: The user starts a new conversation
The chat SHALL offer a "New conversation" button. Clicking it SHALL create an empty conversation, make it current, show it in place of the previous one, and save the conversations. The previous conversation SHALL stay in the saved data.

#### Scenario: Start a new conversation
- **GIVEN** the chat shows a conversation with messages
- **WHEN** the user clicks "New conversation"
- **THEN** the chat shows an empty conversation
- **AND** after a restart the chat shows the new conversation, and the saved data still holds the previous one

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

### Requirement: A reply saved while it ran shows as interrupted
When the conversations are saved while a reply still runs, for example because the chat view closes or the plugin unloads, a later start SHALL show that reply as ended: its text rendered as Markdown, its running blocks as stopped, a note that the reply was interrupted, and Copy and Insert when it has text.

#### Scenario: Obsidian quits during a reply
- **GIVEN** a reply was streaming and had shown a paragraph and a running tool call
- **WHEN** Obsidian quits and starts again, and the user opens the chat
- **THEN** the reply shows the paragraph rendered as Markdown, the tool call as stopped, and a note that the reply was interrupted
- **AND** the reply shows Copy and Insert

### Requirement: Conversations saved by earlier versions still show
Conversations saved by an earlier version of the plugin SHALL show after the update: each reply as its text rendered as Markdown. A "Cancelled" or "Error" note that an earlier version added at the end of a reply's text SHALL show as the reply's note, not as part of its text.

#### Scenario: A reply from an earlier version
- **GIVEN** a conversation saved by an earlier version holds a completed reply
- **WHEN** the user updates the plugin and opens the chat
- **THEN** the reply shows its text rendered as Markdown

#### Scenario: A cancelled reply from an earlier version
- **GIVEN** an earlier version saved a cancelled reply as its text followed by the note "Cancelled"
- **WHEN** the user updates the plugin and opens the chat
- **THEN** the reply shows its text, and "Cancelled" as its note
- **AND** Copy puts only the text on the clipboard
