# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Chat sessions are told to suggest content, not change files`
- TO: `### Requirement: Chat sessions are told how they may change notes`

## MODIFIED Requirements

### Requirement: Chat sessions are told how they may change notes
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian. With "Vault tools in chat" on when the session is created, it SHALL say that the agent reads notes with the vault tools, changes notes only with the vault write tools, each change approved by the user, and changes no files any other way. With the setting off, it SHALL say that the agent changes no files itself and gives modified content for the user to apply, and SHALL name no vault tools.

#### Scenario: Vault tools on
- **GIVEN** "Vault tools in chat" is on
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, and to change notes only with the vault write tools, each change approved by the user

#### Scenario: Ask for an edit
- **GIVEN** "Vault tools in chat" is off
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files, and names no vault tools
