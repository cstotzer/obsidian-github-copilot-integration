## REMOVED Requirements

### Requirement: Chat sessions are told how they may change notes
**Reason**: Its scenarios are named after "Vault tools in chat" on and off; every chat session now has the vault read tools and the message depends on "Agents can change notes".
**Migration**: Replaced by "Chat sessions are told whether they may change notes" (ADDED below), which keeps the link and Obsidian Markdown scenarios unchanged.

### Requirement: A tool block shows how the call ended and why, whatever the route
**Reason**: Its scenario "Vault tools off" refused reads, which can no longer be refused for that reason.
**Migration**: Replaced by "A tool block shows how a call ended and why, whatever the route" (ADDED below), identical except that the scenario "Note changes off" refuses a write with "refused: note changes off".

### Requirement: A new chat session's system message is logged by kind, not text
**Reason**: Its kinds `vault-tools` and `no-vault-tools` and its scenario "Vault tools off at level debug" name the old setting.
**Migration**: Replaced by "A new chat session's system message is logged by its kind, not its text" (ADDED below), with the kinds `read-write` and `read-only`.

## ADDED Requirements

### Requirement: Chat sessions are told whether they may change notes
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian that reads, lists and searches notes with the vault tools, that notes are Obsidian Flavored Markdown, and that it links notes as wikilinks. With "Agents can change notes" on when the session is created, it SHALL say that the agent changes notes only with the vault write tools, each approved by the user. With it off, it SHALL say that the agent never creates, changes or saves files.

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
- **THEN** its system message tells the model to link notes only with Obsidian wikilinks and always with the note's name, since the chat has no current note: `[[Note]]`, `[[Folder/Note]]` when the name is ambiguous; to link a heading as `[[Note#Heading]]` with the heading text exactly as written in the note; to link a block as `[[Note#^block-id]]`; to give other link text as `[[Note|shown text]]`; never to write a Markdown link such as `[text](#anchor)` or `[text](Note.md)` for a note; and to link a heading or block only when it has seen that heading or block in the note's text

#### Scenario: Note content is Obsidian Flavored Markdown
- **WHEN** a chat session is created, with "Agents can change notes" on or off
- **THEN** its system message tells the model that notes are Obsidian Flavored Markdown, for everything written into a note and for note content given in a reply; to put properties in YAML frontmatter at the very top between `---` lines, with `tags` and `aliases` as lists; to write tags as `#tag` or `#parent/child`; to embed with `![[Note]]`, `![[Note#Heading]]` or `![[image.png]]`; to write callouts as `> [!note] Title`; never to wrap a note's text in a code fence; and, when editing, to keep the note's existing conventions

### Requirement: A tool block shows how a call ended and why, whatever the route
A finished tool call or sub-agent SHALL show how it ended: succeeded, failed, refused by the plugin, denied by the user, denied by policy, or cancelled. Its look SHALL depend only on that ending, never on how the ending was reported. Every ending other than succeeded SHALL show a short reason on its row, and the full text SHALL show only when the block is expanded.

#### Scenario: Succeeded
- **WHEN** a tool call succeeds
- **THEN** its block shows a green check and no reason

#### Scenario: A refused read and a refused write look the same
- **WHEN** the agent reads `.obsidian/app.json`, and then creates `.obsidian/Notes.md`
- **THEN** both blocks show a red cross, the read's row reads "refused: config", and the write's row reads "refused: config"
- **AND** neither block shows the denied icon

#### Scenario: A failed call
- **WHEN** an MCP tool call fails with a long error message
- **THEN** its block shows a red cross and the message's first line on its row, in the error colour
- **AND** expanding it shows the whole message

#### Scenario: Denied by the user
- **WHEN** the user denies a card with the comment "keep it"
- **THEN** the call's block shows the denied icon and "denied by you" on its row
- **AND** expanding it shows "keep it"

#### Scenario: Denied by policy
- **WHEN** a request the plugin does not offer is denied without a card
- **THEN** the call's block shows the denied icon and "not allowed: <reason>" on its row

#### Scenario: Cancelled with a card open
- **GIVEN** a card is open
- **WHEN** the user presses Stop
- **THEN** the call's block shows a muted marker and "cancelled: turn stopped", however the Copilot CLI reports the end of the call

#### Scenario: Cancelled by another conversation
- **GIVEN** a card is open
- **WHEN** the user starts a new conversation
- **THEN** the call's block in the earlier conversation shows "cancelled: conversation switched"

#### Scenario: A denied sub-agent start
- **WHEN** the user denies the card for starting a sub-agent
- **THEN** the call's block shows the denied icon and "denied by you"

#### Scenario: Note changes off
- **GIVEN** "Agents can change notes" was turned off while the conversation was open
- **WHEN** the agent edits a note
- **THEN** its block shows a red cross and "refused: note changes off", not the denied icon

#### Scenario: The full text shows once
- **WHEN** a call is refused
- **THEN** its collapsed row shows only the short reason
- **AND** expanding it shows the full refusal, without "The user rejected this tool call"

#### Scenario: Inside a sub-agent
- **WHEN** a tool call inside a sub-agent's block is refused
- **THEN** that block shows a red cross and "refused: <reason>", as it would outside the sub-agent

### Requirement: A new chat session's system message is logged by its kind, not its text
When a chat session is created, the plugin SHALL log from `chat-session` at debug one line with the conversation, the model, the kind of system message, its length in characters, the number of plugin tools, the names of the sub-agents the plugin defines for the session and the names of the built-in sub-agents it hides. The line SHALL NOT contain the system message's text or a sub-agent's prompt.

#### Scenario: A session is created at level debug
- **GIVEN** "Log level" is debug
- **WHEN** a chat session is created with "Agents can change notes" on
- **THEN** the log has one `chat-session` debug line "Session created" with the conversation, the model, `read-write`, the message's length, the tool count 5, the sub-agent `notes-explorer` and the hidden built-in `explore`
- **AND** the log holds none of the system message's text and none of the sub-agent's prompt

#### Scenario: Note changes off at level debug
- **GIVEN** "Log level" is debug
- **WHEN** a chat session is created with "Agents can change notes" off
- **THEN** the "Session created" line names `read-only`, the tool count 3, the sub-agent `notes-explorer` and the hidden built-in `explore`

#### Scenario: The kind of system message
- **WHEN** a chat session is created
- **THEN** the line names `read-write` when the session got the message with note changes on, `read-only` when it got the message with note changes off, and `other` otherwise

#### Scenario: Level info
- **GIVEN** "Log level" is info
- **WHEN** a chat session is created
- **THEN** the log has no "Session created" line
