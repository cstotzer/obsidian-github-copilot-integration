## MODIFIED Requirements

### Requirement: An edited conversation is saved at once
When an edit or a regenerate removes messages, the plugin SHALL save the conversation at once, without the removed messages and before anything is sent again, and SHALL NOT change the Copilot sessions it recorded.

#### Scenario: Restart right after an edit
- **GIVEN** the user confirmed an edit that removed two messages and did not send the text
- **WHEN** Obsidian restarts and the user opens that conversation
- **THEN** the conversation shows without the two removed messages

#### Scenario: Save before the regenerated message is sent
- **GIVEN** the user clicked Regenerate on the last reply and Copilot forgot the turn
- **WHEN** the conversation is saved before the message is sent again
- **THEN** the saved conversation holds neither the old reply nor its user message, and its recorded sessions are unchanged
