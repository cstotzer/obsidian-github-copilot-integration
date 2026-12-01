# Spec Delta

## MODIFIED Requirements

### Requirement: Chat sessions are told how they may change notes
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian. With "Vault tools in chat" on when the session is created, it SHALL say that the agent reads notes with the vault tools, changes notes only with the vault write tools, each change approved by the user, and changes no files any other way. With the setting off, it SHALL say that the agent changes no files itself and gives modified content for the user to apply, and SHALL name no vault tools. With the setting on or off, it SHALL also tell the model that when it mentions a note in the vault, it links it as a wikilink with the note's vault path. With the setting on or off, it SHALL also tell the model that notes are Obsidian Flavored Markdown.

#### Scenario: Vault tools on
- **GIVEN** "Vault tools in chat" is on
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, and to change notes only with the vault write tools, each change approved by the user

#### Scenario: Ask for an edit
- **GIVEN** "Vault tools in chat" is off
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files, and names no vault tools

#### Scenario: Notes are named by links
- **WHEN** a chat session is created, with "Vault tools in chat" on or off
- **THEN** its system message tells the model to link notes only with Obsidian wikilinks and always with the note's name, since the chat has no current note: `[[Note]]`, `[[Folder/Note]]` when the name is ambiguous; to link a heading as `[[Note#Heading]]` with the heading text exactly as written in the note; to link a block as `[[Note#^block-id]]`; to give other link text as `[[Note|shown text]]`; never to write a Markdown link such as `[text](#anchor)` or `[text](Note.md)` for a note; and to link a heading or block only when it has seen that heading or block in the note's text

#### Scenario: Note content is Obsidian Flavored Markdown
- **WHEN** a chat session is created, with "Vault tools in chat" on or off
- **THEN** its system message tells the model that notes are Obsidian Flavored Markdown, for everything written into a note and for note content given in a reply; to put properties in YAML frontmatter at the very top between `---` lines, with `tags` and `aliases` as lists; to write tags as `#tag` or `#parent/child`; to embed with `![[Note]]`, `![[Note#Heading]]` or `![[image.png]]`; to write callouts as `> [!note] Title`; never to wrap a note's text in a code fence; and, when editing, to keep the note's existing conventions

## ADDED Requirements

### Requirement: A new chat session's system message is logged by kind, not text
When a chat session is created, the plugin SHALL log from `chat-session` at debug one line that names the conversation, the model, which system message the session got (`vault-tools` when it is the message with vault tools on, `no-vault-tools` when it is the message with vault tools off, `other` otherwise), the message's length in characters, and the number of plugin tools. The line SHALL NOT contain the system message's text.

#### Scenario: A session is created at level debug
- **GIVEN** "Log level" is debug
- **WHEN** a chat session is created with "Vault tools in chat" on
- **THEN** the log has one `chat-session` debug line "Session created" with the conversation, the model, `vault-tools`, the message's length and the tool count
- **AND** the log holds none of the system message's text

#### Scenario: Level info
- **GIVEN** "Log level" is info
- **WHEN** a chat session is created
- **THEN** the log has no "Session created" line
