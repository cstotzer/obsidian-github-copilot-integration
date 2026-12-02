# Spec Delta

## ADDED Requirements

### Requirement: A tool block shows how the call ended and why, whatever the route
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

#### Scenario: Vault tools off
- **GIVEN** "Vault tools in chat" was turned off while the conversation was open
- **WHEN** the agent reads a note, and then edits a note
- **THEN** both blocks show a red cross and "refused: vault tools off"

#### Scenario: The full text shows once
- **WHEN** a call is refused
- **THEN** its collapsed row shows only the short reason
- **AND** expanding it shows the full refusal, without "The user rejected this tool call"

#### Scenario: Inside a sub-agent
- **WHEN** a tool call inside a sub-agent's block is refused
- **THEN** that block shows a red cross and "refused: <reason>", as it would outside the sub-agent

## MODIFIED Requirements

### Requirement: Tool calls show as compact blocks that expand
Each tool call SHALL show as one row with its state (running, or how it ended), its name, its title or an argument summary, the MCP server for an MCP tool, its short reason when it did not succeed, and its duration once it ends. Clicking the row, outside a link in it, SHALL expand it to show the arguments, main argument first, and the output or the full reason. Output longer than the display limit SHALL be cut and offer "Show all"; a diff SHALL show as a diff.

#### Scenario: A running tool
- **WHEN** the agent starts a tool call
- **THEN** a row with a running status, the tool's name and its title appears in the reply

#### Scenario: Expand a finished call
- **GIVEN** a tool call has succeeded
- **WHEN** the user clicks its row
- **THEN** the row expands and shows the call's arguments and its output
- **AND** clicking the row again collapses it

#### Scenario: Long output
- **GIVEN** an expanded tool call whose output is longer than the display limit
- **THEN** the output is cut and a "Show all" control is shown
- **AND** clicking "Show all" shows the whole output

#### Scenario: An MCP tool
- **WHEN** the agent calls a tool of an MCP server
- **THEN** the row names the MCP server next to the tool

#### Scenario: A click on a link in the row
- **GIVEN** a collapsed tool row whose path links to a file
- **WHEN** the user clicks the link
- **THEN** the file opens and the row stays collapsed

### Requirement: A denied tool call shows as denied, with the reason
A tool call that the user or the policy did not allow to run SHALL show as denied, not as failed, with who denied it on its row and the reason when expanded. A call the plugin refused SHALL show as refused, not as denied.

#### Scenario: A call the user denied
- **GIVEN** the user denied a web fetch with the comment "not needed"
- **WHEN** the user expands the fetch's block
- **THEN** the block shows the fetch as denied by the user, with "not needed" as the reason

#### Scenario: A file read under the deny-all policy
- **GIVEN** chat does not offer the built-in file tools, and the deny-all rule now covers only requests for tools the plugin does not offer
- **WHEN** a request to read a file reaches the plugin anyway and is denied without a card
- **THEN** the reply shows the file read as denied, with "not allowed: <reason>" on its row
- **AND** expanding it shows that tools are not available in this plugin

### Requirement: Sub-agent work is grouped under its sub-agent
When the agent hands work to a sub-agent, the reply SHALL show one block for the sub-agent with its name, its status and its duration, and the sub-agent's own text and tool calls SHALL show nested inside that block, not in the main timeline. A sub-agent that did not succeed SHALL show its short reason on its row, as a tool call does.

#### Scenario: A delegated task
- **WHEN** the agent starts a sub-agent that writes a short answer
- **THEN** the reply shows a block with the sub-agent's name and a running status
- **AND** the sub-agent's answer shows inside that block when it arrives
- **AND** the block shows the sub-agent as finished, with its duration, when it ends

#### Scenario: A sub-agent that fails
- **WHEN** a sub-agent ends with an error
- **THEN** its block shows it as failed, with the error's first line on its row
- **AND** expanding it shows the whole error
