# Spec Delta

## MODIFIED Requirements

### Requirement: Chat sessions are told how they may change notes
Every chat session SHALL get a system message saying that it is an assistant inside Obsidian. With "Vault tools in chat" on when the session is created, it SHALL say that the agent reads notes with the vault tools, changes notes only with the vault write tools, each change approved by the user, and changes no files any other way. With the setting off, it SHALL say that the agent changes no files itself and gives modified content for the user to apply, and SHALL name no vault tools. With the setting on or off, it SHALL also tell the model that when it mentions a note in the vault, it links it as a wikilink with the note's vault path.

#### Scenario: Vault tools on
- **GIVEN** "Vault tools in chat" is on
- **WHEN** a chat session is created
- **THEN** its system message tells the model that it can read, list and search notes with the vault tools, and to change notes only with the vault write tools, each change approved by the user

#### Scenario: Ask for an edit
- **GIVEN** "Vault tools in chat" is off
- **WHEN** a chat session is created
- **THEN** its system message tells the model to provide the changed content for the user to apply instead of changing files, and names no vault tools

#### Scenario: Notes are named by links
- **WHEN** a chat session is created, with "Vault tools in chat" on or off
- **THEN** its system message tells the model to link notes only with Obsidian wikilinks and always with the note's name, since the chat has no current note: `[[Note]]`, `[[Folder/Note]]` when the name is ambiguous; to link a heading as `[[Note#Heading]]` with the heading text exactly as written in the note; to link a block as `[[Note#^block-id]]`; to give other link text as `[[Note|shown text]]`; never to write a Markdown link such as `[text](#anchor)` or `[text](Note.md)` for a note; and to link a heading or block only when it has seen that heading or block in the note's text
