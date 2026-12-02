# chat-controls Specification

## Purpose

Message-level actions on chat messages. Today these are the Copy and Insert buttons on completed replies; editing, resending, regenerating and deleting messages are planned.

## Requirements

### Requirement: A completed reply offers Copy and Insert
A completed chat reply SHALL offer a Copy button and an Insert button below it, also when the conversation is shown again after the chat reopens. The buttons SHALL be small icons without a text label, each with a name that assistive technology reads and a tooltip that names it. They SHALL be visible only while the pointer is over the reply or keyboard focus is inside it. A reply SHALL NOT offer them while it streams.

#### Scenario: Reply completes
- **WHEN** a reply finishes streaming and completes
- **THEN** Copy and Insert are offered below it

#### Scenario: Pointer over the reply
- **GIVEN** a completed reply
- **WHEN** the user moves the pointer over it
- **THEN** the Copy and Insert icons appear, and hovering one shows a tooltip "Copy" or "Insert into note"

#### Scenario: Pointer elsewhere
- **GIVEN** a completed reply and the pointer is not over it
- **THEN** its Copy and Insert icons are not visible

#### Scenario: Keyboard
- **GIVEN** a completed reply
- **WHEN** the user moves keyboard focus to its Copy button with Tab
- **THEN** the Copy and Insert icons are visible, and Enter on Copy copies the reply

#### Scenario: Reply still streaming
- **GIVEN** a reply is streaming
- **THEN** it offers no Copy or Insert button

#### Scenario: Restored conversation
- **GIVEN** a conversation with a completed reply is saved
- **WHEN** the chat opens after a restart
- **THEN** that reply offers Copy and Insert

### Requirement: Copy puts the reply on the clipboard
Clicking Copy SHALL put the reply's text, as Markdown source, on the system clipboard.

#### Scenario: Copy a reply with formatting
- **GIVEN** a completed reply contains a heading and a bulleted list
- **WHEN** the user clicks Copy
- **THEN** the clipboard holds the reply's Markdown source, including the heading and list markup

### Requirement: Insert puts the reply into an open note
Clicking Insert SHALL insert the reply's Markdown source into an open note at that note's cursor, on lines of its own. When no note is open, it SHALL insert nothing and show a notice reporting that no note is open.

#### Scenario: Insert into the open note
- **GIVEN** exactly one note is open and its cursor is at the end of a paragraph
- **WHEN** the user clicks Insert on a completed reply
- **THEN** the reply's Markdown source is inserted at the cursor, starting on a new line and followed by a line break

#### Scenario: No note open
- **GIVEN** no note is open
- **WHEN** the user clicks Insert
- **THEN** nothing is inserted and a notice reports that no note is open

### Requirement: Copy and Insert use only the reply's own text
Copy and Insert SHALL use the reply's text as Markdown source: the text the agent wrote, with separate parts joined by a blank line. They SHALL NOT include tool or sub-agent blocks, reasoning, or the reply's cancel, error or interrupted note. A reply that has no text of its own SHALL NOT show Copy or Insert.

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

### Requirement: A user message offers Edit
Each user message in the chat SHALL offer an Edit icon (a pencil) next to Copy, with the name and tooltip "Edit message", visible like Copy. It SHALL NOT be offered while a turn runs in the conversation in this chat view; it SHALL come back when the turn ends. Messages waiting in the queue SHALL keep their own Edit and SHALL stay queued.

#### Scenario: Idle conversation
- **GIVEN** a conversation with three completed turns and no turn running
- **WHEN** the user moves the pointer over the second user message
- **THEN** it shows Copy and Edit, and hovering Edit shows the tooltip "Edit message"

#### Scenario: A turn runs
- **GIVEN** a turn is running in the conversation on screen
- **THEN** no user message of that conversation offers Edit
- **AND** when the turn ends, Edit is offered again

#### Scenario: Restored conversation
- **GIVEN** a saved conversation with user messages
- **WHEN** the chat opens after a restart
- **THEN** each user message offers Edit

#### Scenario: Queued messages stay queued
- **GIVEN** a turn that did not complete holds two queued messages
- **WHEN** the user edits an earlier user message
- **THEN** the two messages are still in the queue, held

### Requirement: Edit asks before it removes messages
Edit SHALL always ask first in a dialog that says "Edit this message? It and the N messages after it are removed from this conversation, and Copilot forgets them. This cannot be undone.", where N is the number of later messages, and "The agent's note edits from these turns stay in your notes." It SHALL also say that the text in the input is replaced when the input holds text. The confirm button SHALL read "Remove and edit" in the warning style; Cancel or closing the dialog SHALL change nothing.

#### Scenario: Edit the middle message
- **GIVEN** a conversation with three turns (six messages)
- **WHEN** the user clicks Edit on the second user message
- **THEN** a dialog asks "Edit this message? It and the 3 messages after it are removed from this conversation, and Copilot forgets them. This cannot be undone." and says that the agent's note edits from these turns stay in the notes, with Cancel and a warning-style "Remove and edit"

#### Scenario: Edit the last message
- **GIVEN** a conversation whose last turn is complete
- **WHEN** the user clicks Edit on the last user message
- **THEN** the dialog asks, naming 1 message after it (its reply)

#### Scenario: A draft in the input
- **GIVEN** the input holds "half-typed idea"
- **WHEN** the user clicks Edit on a user message
- **THEN** the dialog also says that the text in the input is replaced

#### Scenario: Cancel
- **WHEN** the user clicks Cancel or closes the dialog
- **THEN** the conversation, the input and Copilot's session are unchanged

### Requirement: Edit rewinds Copilot's memory before it removes messages
After the user confirms, the plugin SHALL cut the conversation's Copilot session back to just before the edited message, resuming the session first when it is not open in this view. Only after Copilot confirms the cut SHALL it remove the message and every later one. A failed cut SHALL show "Could not edit this message: Copilot did not rewind the conversation"; Copilot not running SHALL show the usual "not running" text. Either way nothing changes.

#### Scenario: Edit the middle of three turns
- **GIVEN** a conversation of three turns in which the user said "My cat is Miso" in the second turn
- **WHEN** the user edits the second user message and confirms
- **THEN** the conversation shows only the first turn, and a later "What is my cat called?" gets a reply that does not know Miso

#### Scenario: The session is not open in this view
- **GIVEN** Obsidian restarted since the conversation's last turn
- **WHEN** the user edits one of its messages from the last session and confirms
- **THEN** the plugin resumes the session, cuts it, and removes the messages

#### Scenario: Copilot refuses the cut
- **GIVEN** the conversation's session is busy with a turn in another chat view
- **WHEN** the user edits a message and confirms
- **THEN** the notice "Could not edit this message: Copilot did not rewind the conversation" shows, and the conversation and the input are unchanged

#### Scenario: Copilot is not running
- **GIVEN** Copilot is not running
- **WHEN** the user edits a message and confirms
- **THEN** a notice says Copilot is not running, as for a sent message, and nothing changes

### Requirement: Edit puts the message's text into the input
After the messages are removed, the chat input SHALL hold the edited message's text exactly as typed, replacing any text it held, focused with the caret at the end. The text SHALL be sent only when the user sends it, like any new message: with the current model, the active note, the selection chip, the queue and prompt recall.

#### Scenario: Edit and send
- **GIVEN** the user edited the message "Summarise **this** note"
- **THEN** the input holds "Summarise **this** note", focused, the caret at the end
- **AND** when the user changes it and sends it, it runs as a new turn at the end of the shortened conversation

#### Scenario: Not sent by itself
- **GIVEN** the user edited a message
- **WHEN** the user switches to another conversation without sending
- **THEN** the edited conversation keeps only the messages before the edited one

### Requirement: Editing a message Copilot cannot rewind to resets Copilot's memory
A message saved before this feature, or sent in an earlier Copilot session of the conversation, SHALL still offer Edit. Its dialog SHALL say "Copilot's memory of this conversation is reset" instead of "Copilot forgets them". After the user confirms, the plugin SHALL remove the messages without a cut, and the next message SHALL run in a new Copilot session whose reply starts with the divider "Copilot no longer has the earlier turns of this conversation".

#### Scenario: A message from before this feature
- **GIVEN** a conversation saved by an earlier version of the plugin
- **WHEN** the user edits its second user message
- **THEN** the dialog says that Copilot's memory of this conversation is reset

#### Scenario: Confirm and send
- **GIVEN** the user confirmed editing such a message
- **WHEN** the user sends the edited text
- **THEN** it runs in a new Copilot session, and the reply starts with the red divider "Copilot no longer has the earlier turns of this conversation"

#### Scenario: Restart before sending
- **GIVEN** the user confirmed editing such a message and did not send anything
- **WHEN** Obsidian restarts and the user sends a message in that conversation
- **THEN** it runs in a new Copilot session, not in the old one
