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

### Requirement: The user finds an earlier conversation in the history
The chat SHALL offer a History button in its toolbar and the command "Open conversation history". Both SHALL open a list of the saved conversations that have messages, most recent activity first. Each entry SHALL show the title, its last activity, its number of messages and its model, and SHALL mark the conversation shown in this chat view. Typing SHALL keep only conversations whose title holds every typed word, ignoring case. Command blocks (chat-commands) SHALL NOT count as messages.

#### Scenario: Open the history
- **GIVEN** three conversations with messages are saved, last active yesterday, today and last week
- **WHEN** the user clicks the History button
- **THEN** a list shows the three conversations, today's first and last week's last, each with its title, last activity, message count and model

#### Scenario: Filter by title
- **GIVEN** the history lists "Weekly review" and "Plan the garden"
- **WHEN** the user types "garden"
- **THEN** only "Plan the garden" is listed

#### Scenario: Empty conversations are not listed
- **GIVEN** the user started two new conversations and sent nothing in either
- **WHEN** the user opens the history
- **THEN** neither empty conversation is listed

#### Scenario: Open the history from the command palette
- **GIVEN** the chat view is open
- **WHEN** the user runs "Open conversation history"
- **THEN** the history list opens for that chat view

#### Scenario: A conversation with only a command block is not listed
- **GIVEN** the user started a new conversation and only ran `/help` in it
- **WHEN** the user opens the history
- **THEN** that conversation is not listed

#### Scenario: Command blocks are not counted
- **GIVEN** a conversation holds one prompt, its reply and a /help block
- **WHEN** the user opens the history
- **THEN** its entry shows 2 messages

### Requirement: Deleting the conversation on screen shows another
When the conversation a chat view shows is deleted, the view SHALL stop its running turn and close its session, as when switching away, and SHALL show the most recently used other conversation that has messages, command blocks (chat-commands) not counted, or a new empty conversation when there is none. Every chat view that shows the deleted conversation SHALL do the same.

#### Scenario: Delete the conversation on screen
- **GIVEN** the chat shows conversation A, and conversation B was used before it
- **WHEN** the user deletes A
- **THEN** the chat shows B

#### Scenario: Delete the last conversation
- **GIVEN** only one conversation with messages is saved, and the chat shows it
- **WHEN** the user deletes it
- **THEN** the chat shows a new empty conversation

#### Scenario: A reply is running
- **GIVEN** a reply is running in the conversation on screen
- **WHEN** the user deletes that conversation
- **THEN** the reply is stopped before the conversation is deleted

#### Scenario: A conversation with only a command block is not shown next
- **GIVEN** the chat shows conversation A, and the only other saved conversation holds only a /help block
- **WHEN** the user deletes A
- **THEN** the chat shows a new empty conversation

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
