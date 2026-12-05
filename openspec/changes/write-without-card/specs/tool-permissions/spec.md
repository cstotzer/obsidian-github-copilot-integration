## ADDED Requirements

### Requirement: Plugin write tools run without a card
A call of a plugin tool registered as a write tool, in a chat session or one of its sub-agents, SHALL be allowed by rule without an approval card and without a one-line approval below its block; the user reviews its result afterwards (vault-tools). It SHALL show as a tool block like any other call. In an editor action or inline edit, such a request SHALL be denied. Nothing SHALL offer "Allow for this session" for a write.

#### Scenario: A vault edit
- **GIVEN** "Agents can change notes" is on
- **WHEN** the agent edits a note with the vault edit tool
- **THEN** no card opens, no "Allowed …" line shows, and the reply shows the call's block
- **AND** a `tool-permissions` line logs the request as allowed by rule

#### Scenario: A sub-agent's write
- **GIVEN** the user allowed a sub-agent to start, and "Agents can change notes" is on
- **WHEN** the sub-agent creates a note with the vault create tool
- **THEN** no card opens, and the call's block shows inside the sub-agent's block

#### Scenario: An action session
- **WHEN** a permission request for a plugin write tool arrives from an editor action's session
- **THEN** it is denied without a card

### Requirement: Permission decisions are logged without arguments or note text
Each decision SHALL be logged from `tool-permissions` at info. The line SHALL give the request's kind, the tool, the MCP server, the outcome, who decided (the user, a session approval, a rule or the hook) and how long the request waited. It SHALL NOT contain arguments or note text. Arguments MAY be logged at debug, redacted and cut to 500 characters, except those of a plugin tool, which SHALL be logged as `[plugin tool: not logged]`.

#### Scenario: A denied fetch at info
- **GIVEN** "Log level" is info
- **WHEN** the user denies a web fetch after 4 seconds
- **THEN** the log has a `tool-permissions` line with kind `url`, the outcome denied, decided by the user, and about 4000 ms
- **AND** the line holds neither the URL nor the comment

#### Scenario: A call covered by a session approval
- **GIVEN** the user allowed an MCP tool for the session
- **WHEN** the agent calls that tool again
- **THEN** the log has a `tool-permissions` line for that call with the outcome allowed, decided by a session approval

#### Scenario: A plugin write's arguments at debug
- **GIVEN** "Log level" is debug
- **WHEN** the agent edits a note with the vault edit tool
- **THEN** the `tool-permissions` debug line for the request names the kind and the tool and holds `[plugin tool: not logged]`, and no text of the passage or the new text

#### Scenario: A plugin write allowed by rule
- **WHEN** the agent creates a note with the vault create tool
- **THEN** the `tool-permissions` decision line names kind `custom-tool` and `vault_create_note`, reads allowed by rule, and holds neither the path nor the note's text

### Requirement: An approval card from a sub-agent names the sub-agent
An approval card for a call that a sub-agent made SHALL name that sub-agent, open and in its one line, besides showing inside the sub-agent's block. A saved reply SHALL keep the name in the one line.

#### Scenario: A sub-agent's MCP call
- **GIVEN** the user allowed a sub-agent "Tidy notes" to start
- **WHEN** that sub-agent calls an MCP tool that asks
- **THEN** the call's card shows inside the sub-agent's block and names "Tidy notes"
- **AND** after Allow once, its one line still names "Tidy notes"

## REMOVED Requirements

### Requirement: Writes never get a session option
**Reason**: Plugin write tools no longer show a card at all while "Agents can change notes" is on (Christoph, 2026-12-05, drafts/agent-write-review.md); the built-in file and shell tools stay excluded. "Plugin write tools run without a card" says that nothing offers a session option for a write.
**Migration**: None. The user reviews the agent's writes per note in the Changed notes block (vault-tools).

### Requirement: A plugin write that cannot be done is denied without a card
**Reason**: A write is no longer prepared before a permission decision. A write that cannot be done (outside the allowed folders, a passage that does not occur once, a note that exists) now ends as a refused or failed tool result from the write tool itself, as vault-tools' "A refused or failed vault tool call tells the agent why" says.
**Migration**: None for the user: the block still shows "refused: <reason>", and the agent's message still starts with "Not a user decision: the plugin refused this call because".

### Requirement: Permission decisions are logged without arguments
**Reason**: Its last scenario, a plugin write refused before its card, no longer happens. Replaced by "Permission decisions are logged without arguments or note text", which keeps every other sentence and scenario and adds a write allowed by rule.
**Migration**: None.

### Requirement: A card from a sub-agent names the sub-agent
**Reason**: Its only example was a sub-agent's write card, which no longer exists. Replaced by "An approval card from a sub-agent names the sub-agent", the same rule with an MCP call as its example.
**Migration**: None.
