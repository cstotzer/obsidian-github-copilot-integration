# vault-tools Specification

## Purpose

Gives Copilot agents in the chat scoped tools to read, search and change the vault's Markdown notes, so that every vault access goes through the plugin, stays inside the folders the user allows, and every change is approved by the user.

## Requirements

### Requirement: Chat agents read notes inside the scope without asking
A chat agent SHALL be able to read the text of a Markdown note inside the scope, either the whole note or a range of its lines. A read SHALL run without an approval card and SHALL show as a tool block in the reply that names the note. When a note is too long for one call, the agent SHALL get the first part and be told the total number of lines and from which line to read on.

#### Scenario: Read a note
- **GIVEN** the vault has the note `Projects/Plan.md`
- **WHEN** the agent reads `Projects/Plan.md`
- **THEN** it gets the note's text, no card opens, and the reply shows a tool block naming `Projects/Plan.md`

#### Scenario: Read a range of lines
- **WHEN** the agent reads lines 10 to 20 of a note with 300 lines
- **THEN** it gets those 11 lines and is told the note has 300 lines

#### Scenario: A very long note
- **WHEN** the agent reads a note longer than one call returns
- **THEN** it gets the first part, cut at the end of a line, and is told from which line to read on

### Requirement: Chat agents list a folder inside the scope
A chat agent SHALL be able to list a folder inside the scope, or the vault root. The list SHALL hold the folder's subfolders and Markdown notes, not its other files, and SHALL NOT include the config folder or `.trash`. A very long list SHALL be cut and say how many entries were left out. A list SHALL run without an approval card.

#### Scenario: List the vault root
- **GIVEN** no allowed folders are set
- **WHEN** the agent lists the vault root
- **THEN** it gets the root's folders and Markdown notes, without the config folder, `.trash` and non-Markdown files

#### Scenario: Allowed folders deeper in the tree
- **GIVEN** "Allowed folders" holds only `Projects/Work`
- **WHEN** the agent lists the vault root, then `Projects`
- **THEN** the root shows only `Projects/`, and `Projects` shows only `Work/`, without the notes beside them

### Requirement: Chat agents search notes inside the scope
A chat agent SHALL be able to search the Markdown notes inside the scope by text, by tag, or both, optionally inside one folder. A text search SHALL match the note's path and its content; path matches SHALL come first. A tag search SHALL match the tag and its nested tags. A search SHALL run without an approval card.

#### Scenario: Search by text
- **GIVEN** two notes contain "quarterly review"
- **WHEN** the agent searches for "quarterly review"
- **THEN** it gets both paths

#### Scenario: Search by tag
- **GIVEN** one note has the tag `#project/alpha` and another `#project`
- **WHEN** the agent searches for the tag `#project`
- **THEN** both notes are found

#### Scenario: No query and no tag
- **WHEN** the agent searches with neither a text nor a tag
- **THEN** the call fails and the agent is told to give a text, a tag or both

### Requirement: Search results are short and bounded
Each search result SHALL give the note's path and, for a content match, a short excerpt around the first match. The number of results SHALL be limited. A search that stops early because of its time limit SHALL say how many notes it searched.

#### Scenario: Excerpts
- **WHEN** a search matches the content of a note
- **THEN** the result gives the note's path and a one-line excerpt around the match

#### Scenario: A large vault
- **GIVEN** a vault whose notes take longer to scan than the search's time limit
- **WHEN** the agent searches for a text
- **THEN** it gets the results found so far and is told how many of the notes were searched

### Requirement: Vault tools reach only Markdown notes inside the scope
Every vault tool SHALL refuse a path that is absolute, that contains a `..` segment, that is in the vault's config folder or in `.trash`, that names a file that is not a Markdown note (for a note path), or that lies outside the allowed folders when allowed folders are set. Paths SHALL be compared after Obsidian's path normalization, with case as written. A refused call SHALL write nothing and read nothing outside the scope.

#### Scenario: The config folder
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the call fails, telling the agent that the config folder is not available to vault tools

#### Scenario: Leaving the vault
- **WHEN** the agent reads `../secrets.md` or `/etc/hosts`
- **THEN** the call fails, telling the agent that only paths inside the vault are allowed

#### Scenario: A file that is not a note
- **WHEN** the agent reads `Attachments/photo.png`
- **THEN** the call fails, telling the agent that vault tools read Markdown notes only

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent reads `Journal/2026-12-01.md`
- **THEN** the call fails, telling the agent that the note is outside the folders the user allows

### Requirement: A refused or failed vault tool call tells the agent why
A vault tool call that cannot be done SHALL fail with a message for the agent that names the reason, and the reply SHALL show the call's block as failed with a short reason. When the plugin refuses a call (scope, vault tools off), the message SHALL start with "Not a user decision: the plugin refused this call because", followed by the reason. The turn SHALL go on, and a failure inside the plugin SHALL NOT break the chat.

#### Scenario: A refusal is not the user's
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the message the agent gets starts with "Not a user decision: the plugin refused this call because" and names the config folder

#### Scenario: A note that does not exist
- **WHEN** the agent reads `Projects/Missing.md`, which does not exist
- **THEN** the call fails with "Note not found: Projects/Missing.md", the block shows as failed, and the reply continues

#### Scenario: An error inside the plugin
- **WHEN** reading a note throws an error inside the plugin
- **THEN** the call fails with a message that the tool failed inside the plugin, an error is logged, and the chat keeps accepting messages

### Requirement: The user turns vault tools on and off
The "Vault tools" section of the settings tab SHALL offer "Vault tools in chat" (on or off; default on). When it is off, new chat sessions SHALL get no vault tools, and calls of vault tools in sessions that were already open SHALL fail, telling the agent that the user turned vault tools off. When it is on again, new sessions SHALL get the tools. The change SHALL apply without a restart.

#### Scenario: Turned off
- **GIVEN** "Vault tools in chat" is off
- **WHEN** the user starts a new conversation and asks the agent to read a note
- **THEN** the agent has no vault tools and no note is read

#### Scenario: Turned off during a conversation
- **GIVEN** a conversation whose session has vault tools
- **WHEN** the user turns "Vault tools in chat" off and the agent then reads a note in that conversation
- **THEN** the call fails, telling the agent that vault tools are turned off

### Requirement: The user limits vault tools to allowed folders
The "Vault tools" section SHALL offer "Allowed folders": vault folders, one per line (default: empty, meaning the whole vault apart from the config folder and `.trash`). A folder SHALL count with everything below it. An entry that is absolute, contains `..`, or names the config folder or `.trash` SHALL be ignored and listed in the section with the reason. When every entry is ignored, no note SHALL be in the scope. A change SHALL apply from the next tool call on.

#### Scenario: One allowed folder
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent reads `Projects/Plan.md` and `Projects/2026/Q4.md`
- **THEN** both reads succeed

#### Scenario: Only ignored entries
- **GIVEN** "Allowed folders" holds only `../outside`
- **WHEN** the user looks at the section, and the agent reads any note
- **THEN** the section lists `../outside` as ignored, a warning under the field says that no folder is available to vault tools, and the read fails because no note is in the scope

### Requirement: Sub-agents use the vault tools like the agent that started them
A sub-agent that a chat agent starts SHALL get the same vault tools, with the same scope and the same setting. Its reads SHALL run without a card and show as tool blocks inside the sub-agent's block.

#### Scenario: A sub-agent reads a note
- **GIVEN** the user allowed a sub-agent start
- **WHEN** the sub-agent reads `Projects/Plan.md`
- **THEN** it gets the note's text without a card, and the read's block shows inside the sub-agent's block

### Requirement: Vault tool calls are logged without note content
Each read, list and search SHALL be logged from `vault-tools` at debug with the tool, the path or the query's length, the number of results and the duration. A refused path SHALL be logged at warn with the tool, the path and the rule that refused it. A failure inside a tool SHALL be logged at error. No log line SHALL contain note text or the text of a search query.

#### Scenario: A search at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent searches for "salary review"
- **THEN** the log has a `vault-tools` line with the query's length (13), the number of results and the duration, and the words "salary review" appear in no log line

#### Scenario: A refused path at warn
- **WHEN** the agent reads `.obsidian/app.json`
- **THEN** the log has a `vault-tools` warn line naming the tool, the path and the config-folder rule
