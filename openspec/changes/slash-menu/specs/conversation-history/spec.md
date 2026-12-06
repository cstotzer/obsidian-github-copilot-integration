## MODIFIED Requirements

### Requirement: The user starts a new conversation
The chat SHALL offer a "New conversation" button. Clicking it SHALL create an empty conversation, make it current, show it in place of the previous one, and save the conversations. The previous conversation SHALL stay in the saved data. When the current conversation has no messages, the chat SHALL keep it as the new conversation instead of adding another. Command blocks (chat-commands) SHALL NOT count as messages here.

#### Scenario: Start a new conversation
- **GIVEN** the chat shows a conversation with messages
- **WHEN** the user clicks "New conversation"
- **THEN** the chat shows an empty conversation
- **AND** after a restart the chat shows the new conversation, and the saved data still holds the previous one

#### Scenario: The current conversation is still empty
- **GIVEN** the chat shows a conversation without messages
- **WHEN** the user clicks "New conversation"
- **THEN** the chat still shows that conversation, and no other conversation is saved

#### Scenario: A conversation with only a command block
- **GIVEN** the chat shows a conversation whose only content is a /help block
- **WHEN** the user clicks "New conversation"
- **THEN** the chat still shows that conversation with its /help block, and no other conversation is saved

### Requirement: Empty conversations are removed at load
When the plugin loads, it SHALL remove saved conversations that have no messages, command blocks not counted, except the current conversation and conversations saved by a newer version.

#### Scenario: Empty conversations from earlier sessions
- **GIVEN** the saved data holds three conversations without messages, one of them current
- **WHEN** Obsidian restarts
- **THEN** only the current one of them is still saved

#### Scenario: A conversation with only a command block
- **GIVEN** a saved conversation that is not current holds only a /help block
- **WHEN** Obsidian restarts
- **THEN** it is no longer saved

### Requirement: The retention limit measures age from a conversation's last activity
A conversation's last activity SHALL be the latest of: the end of its last reply, the last edit or regenerate that removed messages from it, and its newest message, even one whose reply never ended. Renaming a conversation and adding a command block (chat-commands) SHALL NOT count as activity.

#### Scenario: An edit counts as activity
- **GIVEN** the limit is 30 days, and a conversation's last reply was 40 days ago, but 10 days ago the user confirmed an edit in it that removed messages
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

#### Scenario: An interrupted reply counts as activity
- **GIVEN** the limit is 30 days, and a conversation's last finished reply was 40 days ago, but 10 days ago the user sent a message in it and Obsidian quit before the reply ended
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

#### Scenario: A command block is not activity
- **GIVEN** the limit is 30 days, and a conversation's last reply was 40 days ago, and 10 days ago the user ran `/help` in it
- **WHEN** Obsidian starts
- **THEN** the history no longer lists that conversation
