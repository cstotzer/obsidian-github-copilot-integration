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
