## MODIFIED Requirements

### Requirement: Chat sessions are told whether they may change notes
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian that reads, lists and searches notes with the vault tools, that notes are Obsidian Flavored Markdown, and that every note it mentions is written as a wikilink. With "Agents can change notes" on when the session is created, it SHALL say that the agent changes notes only with the vault write tools, each approved by the user. With it off, it SHALL say that the agent never creates, changes or saves files.

#### Scenario: Note changes on
- **GIVEN** "Agents can change notes" is on
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, and to change notes only with the vault write tools, each change approved by the user

#### Scenario: Ask for an edit
- **GIVEN** "Agents can change notes" is off
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, that it never creates, changes or saves files, and to give the changed content in its reply for the user to apply
- **AND** it names no vault write tool

#### Scenario: Notes are named by links
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** its system message tells the model, without a condition, to write every note it mentions anywhere in its reply as an Obsidian wikilink with the note's full path from the vault root and without `.md`, exactly as the vault tools give it, with the example `[[Projects/Plan]]`; never as a vault path, never as a bare note name and never inside backticks or code
- **AND** to link a heading as `[[Folder/Note#Heading]]` with the heading text exactly as written in the note; to link a block as `[[Folder/Note#^block-id]]`; to give other link text as `[[Folder/Note|shown text]]`, but not inside a table; never to write a Markdown link such as `[text](#anchor)` or `[text](Note.md)` for a note; to link a heading or block only when it has seen that heading or block in the note's text; and to write folders as paths

#### Scenario: The Notes Explorer gets the same rule
- **WHEN** a chat session is created
- **THEN** the Notes Explorer sub-agent's prompt holds the same link rule as the system message

#### Scenario: Note content is Obsidian Flavored Markdown
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** its system message tells the model that notes are Obsidian Flavored Markdown, for everything written into a note and for note content given in a reply; to put properties in YAML frontmatter at the very top between `---` lines, with `tags` and `aliases` as lists; to write tags as `#tag` or `#parent/child`; to embed with full-folder links such as `![[Projects/Plan]]`, `![[Projects/Plan#Goals]]` or `![[image.png]]`, with no bare `![[Note]]` example; to write callouts as `> [!note] Title`; never to wrap a note's text in a code fence; and, when editing, to keep the note's existing conventions

## ADDED Requirements

### Requirement: Each chat turn reminds the agent to link notes
Every chat turn SHALL reach the agent with one short reminder line, separate from the user's text and in line with the system message, to write every note it mentions as its wikilink, never as a path or in backticks. A sub-agent's prompt, an editor action and an inline edit SHALL NOT get it. The user's text SHALL reach the agent unchanged, the reminder SHALL never be shown to the user, and a failure to add it SHALL NOT fail the turn.

#### Scenario: A chat message
- **WHEN** the user sends "Which notes mention the budget?" in a chat
- **THEN** the agent gets the reminder with that message, and the user's text as typed

#### Scenario: Nothing of the reminder is shown
- **GIVEN** the user sent "Which notes mention the budget?" and the turn completed
- **WHEN** the user looks at the transcript, reopens the saved conversation, presses Up in the empty input, or clicks Edit on that message
- **THEN** each shows only "Which notes mention the budget?"

#### Scenario: Note changes on or off, Edit and Regenerate
- **WHEN** the user sends a message with "Agents can change notes" on or off, edits a sent message, or regenerates a reply
- **THEN** the turn that runs gets the reminder

#### Scenario: A resumed conversation
- **GIVEN** a conversation whose Copilot session was resumed after Obsidian restarted
- **WHEN** the user sends a message in it
- **THEN** the agent gets the reminder with that message

#### Scenario: A sub-agent
- **GIVEN** the user allowed the start of a Notes Explorer sub-agent
- **WHEN** the sub-agent gets its prompt
- **THEN** no reminder is added to it

#### Scenario: An editor action
- **WHEN** the user runs an editor action or an inline edit on a selection
- **THEN** its prompt gets no reminder

#### Scenario: The reminder cannot be added
- **WHEN** adding the reminder fails inside the plugin
- **THEN** the turn runs with the user's text and no reminder, and a warning is logged

### Requirement: The link reminder is logged without its text
For each chat turn that got the link reminder, the plugin SHALL log from `chat-session` at debug one line naming the session, without the reminder's text or the user's text. A failure to add the reminder SHALL be logged from `chat-session` at warn with the session and the error, without the user's text.

#### Scenario: A turn at level debug
- **GIVEN** "Log level" is debug
- **WHEN** the user sends a message in a chat
- **THEN** the log has one `chat-session` debug line "Link reminder added" with the session id
- **AND** the log holds neither the reminder's text nor the message's text

#### Scenario: Level info
- **GIVEN** "Log level" is info
- **WHEN** the user sends a message in a chat
- **THEN** the log has no "Link reminder added" line

#### Scenario: The reminder fails
- **WHEN** adding the reminder throws inside the plugin
- **THEN** the log has a `chat-session` warning with the session id and the error, and no user text
