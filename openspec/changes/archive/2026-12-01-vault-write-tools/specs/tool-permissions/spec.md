# Spec Delta

## MODIFIED Requirements

### Requirement: Permission decisions are logged without arguments
Each decision SHALL be logged from `tool-permissions` at info. The line SHALL give the request's kind, the tool, the MCP server, the outcome, who decided (the user, a session approval, a rule or the hook) and how long the request waited. It SHALL NOT contain arguments or diffs. Arguments MAY be logged at debug, redacted and cut to 500 characters, except those of a plugin tool, which SHALL be logged as `[plugin tool: not logged]`.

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

#### Scenario: A plugin write refused before its card
- **WHEN** a plugin write is refused before its card
- **THEN** the `tool-permissions` decision line reads denied by rule with the reason `refused`, and holds neither the path nor the reason

## ADDED Requirements

### Requirement: A plugin write that cannot be done is denied without a card
When the plugin cannot prepare a plugin write tool's change before asking (for example a path outside the scope or a passage that does not match), the request SHALL be denied without a card. The feedback to the agent SHALL start with "Not a user decision: the plugin refused this call because", followed by the reason, and the call's block SHALL show as denied, with that feedback as the reason in its expanded view. If preparing throws an error, the request SHALL be denied and an error logged.

#### Scenario: Outside the allowed folders
- **GIVEN** "Allowed folders" holds `Projects`
- **WHEN** the agent edits `Journal/Today.md`
- **THEN** no card opens, the block shows as denied, expanding it shows that the note is outside the allowed folders, and nothing is written
- **AND** the agent's feedback starts with "Not a user decision: the plugin refused this call because"

#### Scenario: Preparing fails
- **WHEN** preparing a write throws an error
- **THEN** the call is denied without a card, and an error is logged

### Requirement: A card from a sub-agent names the sub-agent
An approval card for a call that a sub-agent made SHALL name that sub-agent, open and in its one line, besides showing inside the sub-agent's block. A saved reply SHALL keep the name in the one line.

#### Scenario: A sub-agent's write
- **GIVEN** the user allowed a sub-agent "Tidy notes" to start
- **WHEN** that sub-agent edits a note
- **THEN** the write's card shows inside the sub-agent's block and names "Tidy notes"
- **AND** after Allow once, its one line still names "Tidy notes"
