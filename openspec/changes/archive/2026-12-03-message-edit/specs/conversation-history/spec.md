# Spec Delta: conversation-history

## ADDED Requirements

### Requirement: An edited conversation is saved at once and shown in every chat view
When the user edits a message, the plugin SHALL save the shortened conversation at once, without waiting for a reply. Every other chat view showing that conversation SHALL show the shortened conversation. The conversation SHALL keep the Copilot sessions it recorded.

#### Scenario: Restart right after an edit
- **GIVEN** the user edited the second of three user messages and sent nothing
- **WHEN** Obsidian restarts and the conversation opens
- **THEN** it shows only the first turn

#### Scenario: A second chat view
- **GIVEN** two chat views show the same conversation
- **WHEN** the user edits a message in one of them
- **THEN** the other view shows the shortened conversation too

#### Scenario: Sessions are kept
- **GIVEN** a conversation that recorded one Copilot session
- **WHEN** the user edits one of its messages and later deletes the conversation
- **THEN** that session is deleted with it, as for any conversation
