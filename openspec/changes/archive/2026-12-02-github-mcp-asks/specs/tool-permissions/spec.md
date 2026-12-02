# Spec Delta

## MODIFIED Requirements

### Requirement: MCP tools ask first
Every call of an MCP tool in a chat session SHALL show a card, also when the server marks the tool as read-only, unless the user allowed that tool for the session. This SHALL hold for the MCP servers built into the Copilot CLI, such as its GitHub server, as for servers the user configured, and for calls made by sub-agents. Allow for this session SHALL cover that one tool of that server. Each call SHALL ask at most once.

#### Scenario: Allowed for the session
- **GIVEN** the user allowed the MCP tool `get_time` of server `time` for the session
- **WHEN** the agent calls `get_time` again
- **THEN** it runs without a card
- **AND** a call of another tool of server `time` shows a card

#### Scenario: A read of the built-in GitHub server
- **WHEN** the agent reads a file from a GitHub repository with the GitHub server's `get_file_contents` tool
- **THEN** a card shows the GitHub server's name, the tool's title, the main argument and a "read-only (server says)" label
- **AND** nothing is read from GitHub while the card waits

#### Scenario: A GitHub read is denied
- **GIVEN** a card for the GitHub server's `get_file_contents` is open
- **WHEN** the user clicks Deny
- **THEN** the call does not run, no file content reaches the agent, and the agent is told that the user denied the call

#### Scenario: A GitHub tool allowed for the session
- **GIVEN** the user clicked "Allow for this session" on a card for the GitHub server's `get_file_contents`
- **WHEN** the agent calls `get_file_contents` again in the same conversation
- **THEN** it runs without a card, with the line for a call a session approval covers
- **AND** a call of the GitHub server's `search_code` shows a card

#### Scenario: A GitHub read in a sub-agent
- **GIVEN** the user allowed a sub-agent to start
- **WHEN** that sub-agent, or a follow-up task the agent sends to it, reads a file with the GitHub server's `get_file_contents`
- **THEN** a card for that call shows inside the sub-agent's block, and the call does not run before the user answers

#### Scenario: A user server's tool asks once
- **WHEN** the agent calls a tool of an MCP server the user configured
- **THEN** exactly one card shows for that call, and after Allow once the tool runs once
