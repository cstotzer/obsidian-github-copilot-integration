# Spec Delta

## MODIFIED Requirements

### Requirement: Chat sessions are told to suggest content, not change files
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian, that it provides suggestions, explanations and content the user can use, and that it never creates, modifies or saves files itself but provides modified content for the user to review and apply. When "Vault tools in chat" is on as the session is created, the message SHALL also say that it can read, list and search the user's notes with the vault tools.

#### Scenario: Ask for an edit
- **GIVEN** "Vault tools in chat" is off
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files, and names no vault tools

#### Scenario: Vault tools on
- **GIVEN** "Vault tools in chat" is on
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, and still to provide changed content for the user to apply instead of changing notes
