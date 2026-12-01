# Spec Delta

## MODIFIED Requirements

### Requirement: An action runs in its own session
Each run of an action or inline edit SHALL create a new Copilot session with the action's system prompt and model and send it one request: the action's prompt followed by the selected text. The session SHALL be offered no tools, and any tool request from it SHALL be denied without a card. The session SHALL be closed once the reply has ended, before the result is applied. It SHALL NOT share a session with the chat or with another action run.

#### Scenario: Action on a selection
- **GIVEN** the user selected a paragraph
- **WHEN** the user runs an action
- **THEN** a new session with the action's system prompt receives the action's prompt followed by the paragraph
- **AND** the session is closed once the reply has ended

#### Scenario: Two runs of the same action
- **WHEN** the user runs the same action twice, one after the other
- **THEN** each run uses its own new session, and the second does not know the first

#### Scenario: An action that asks for a tool
- **WHEN** the user runs an action or inline edit whose prompt asks the agent to fetch a page or run a command
- **THEN** no tool runs and no approval card is shown, and the result is the agent's reply without the tool
