## ADDED Requirements

### Requirement: Note research in sub-agents uses the vault tools
A chat session created with "Vault tools in chat" on SHALL offer the agent a "Notes Explorer" sub-agent that has only the vault tools that read, list and search notes, runs on the conversation's model, and links the notes it used as wikilinks. The agent SHALL be able to pick it without the user naming it. With the setting off, it SHALL NOT be offered. No chat session SHALL offer the built-in `explore` sub-agent. Starting the Notes Explorer SHALL ask first, like every sub-agent start.

#### Scenario: Offered with vault tools on
- **GIVEN** "Vault tools in chat" is on
- **WHEN** a chat session is created
- **THEN** the agent is offered the Notes Explorer sub-agent, whose only tools are the vault tools that read a note, list a folder and search notes

#### Scenario: Not offered with vault tools off
- **GIVEN** "Vault tools in chat" is off
- **WHEN** a chat session is created
- **THEN** the agent is not offered the Notes Explorer sub-agent

#### Scenario: The Notes Explorer cannot write
- **GIVEN** the user allowed the start of a Notes Explorer sub-agent
- **WHEN** it is asked to change a note
- **THEN** it has no tool that creates or edits a note, no write card appears, and the note is unchanged

#### Scenario: `explore` is not offered
- **WHEN** a chat session is created, with "Vault tools in chat" on or off
- **THEN** the built-in `explore` sub-agent is not among the sub-agents the agent is offered

#### Scenario: A sub-agent asked about notes reads them through the vault tools
- **GIVEN** "Vault tools in chat" is on and `Projects/Plan.md` mentions a code word
- **WHEN** the user asks the agent to use a sub-agent to find which note mentions the code word, without naming a sub-agent
- **THEN** a card asks to start the sub-agent
- **AND** after the user allows it, the reply shows a "Notes Explorer" sub-agent block with vault tool calls inside it and no card for them
- **AND** the reply names the note as `[[Projects/Plan]]`
