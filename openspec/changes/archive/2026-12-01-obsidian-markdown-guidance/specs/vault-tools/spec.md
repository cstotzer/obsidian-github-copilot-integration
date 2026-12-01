# Spec Delta

## ADDED Requirements

### Requirement: The write tools describe note text as Obsidian Flavored Markdown
The tool definitions of `vault_create_note` and `vault_edit_note` SHALL say that the note text is Obsidian Flavored Markdown. Their `content` and `new_text` parameter descriptions SHALL say the same and SHALL say that the text is not wrapped in a code fence, so every caller of the write tools, including sub-agents, sees the note format.

#### Scenario: The write tool definitions
- **WHEN** the vault tools are offered to a chat session
- **THEN** the description of `vault_create_note` and of `vault_edit_note` says Obsidian Flavored Markdown
- **AND** the `content` description of `vault_create_note` and the `new_text` description of `vault_edit_note` say Obsidian Flavored Markdown and not in a code fence
