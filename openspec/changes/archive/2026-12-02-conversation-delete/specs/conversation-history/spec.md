## MODIFIED Requirements

### Requirement: The user starts a new conversation
The chat SHALL offer a "New conversation" button. Clicking it SHALL create an empty conversation, make it current, show it in place of the previous one, and save the conversations. The previous conversation SHALL stay in the saved data. When the current conversation has no messages, the chat SHALL keep it as the new conversation instead of adding another.

#### Scenario: Start a new conversation
- **GIVEN** the chat shows a conversation with messages
- **WHEN** the user clicks "New conversation"
- **THEN** the chat shows an empty conversation
- **AND** after a restart the chat shows the new conversation, and the saved data still holds the previous one

#### Scenario: The current conversation is still empty
- **GIVEN** the chat shows a conversation without messages
- **WHEN** the user clicks "New conversation"
- **THEN** the chat still shows that conversation, and no other conversation is saved

### Requirement: A conversation records the Copilot sessions it started
When the plugin starts a new Copilot session for a conversation, it SHALL save the session's id with the conversation and keep the ids of the conversation's earlier sessions, in the order they started. A resumed session SHALL NOT be recorded a second time. The plugin SHALL delete those sessions only when the conversation is deleted.

#### Scenario: A session that could not be resumed is followed by a second one
- **GIVEN** a conversation with one recorded session that the CLI no longer has
- **WHEN** the user sends a message in it and Obsidian restarts
- **THEN** the saved conversation holds the ids of both sessions, the old one first

#### Scenario: A resumed session is recorded once
- **GIVEN** a conversation with one recorded session
- **WHEN** the user changes its model, sends a message, restarts Obsidian and sends another message
- **THEN** the saved conversation still holds that one session id

## ADDED Requirements

### Requirement: The user deletes a conversation
Each conversation in the history SHALL offer a delete button, and the command "Delete current conversation" SHALL delete the conversation the chat view shows. Before deleting, the plugin SHALL ask in a dialog that names the conversation, with Cancel and a warning-style Delete button. A confirmed delete SHALL remove the conversation from the history and from the saved data. There SHALL be no undo.

#### Scenario: Delete from the history
- **GIVEN** the history lists the conversations "Pipeline review" and "Spark tuning"
- **WHEN** the user clicks the delete button of "Spark tuning" and confirms
- **THEN** the history lists only "Pipeline review"
- **AND** after a restart "Spark tuning" is still gone

#### Scenario: Cancel the delete
- **GIVEN** the delete dialog for a conversation is open
- **WHEN** the user clicks Cancel or presses Escape
- **THEN** the conversation stays, and nothing is saved

#### Scenario: Delete the current conversation by command
- **GIVEN** the chat shows a conversation with messages
- **WHEN** the user runs "Delete current conversation" and confirms
- **THEN** that conversation is deleted

### Requirement: A deleted conversation's Copilot sessions are deleted
When a conversation is deleted, the plugin SHALL delete every Copilot session the conversation recorded. A session the Copilot CLI no longer has SHALL count as deleted. When Copilot is not running, the conversation SHALL be deleted at once and its sessions SHALL be deleted after Copilot next starts, also after a restart of Obsidian. A session that could not be deleted SHALL be tried again after the next start, at most three times in all.

#### Scenario: Copilot is running
- **GIVEN** a conversation with two recorded sessions, and Copilot is running
- **WHEN** the user deletes the conversation
- **THEN** the Copilot CLI no longer has either session

#### Scenario: Copilot is not running
- **GIVEN** a conversation with a recorded session, and Copilot is stopped
- **WHEN** the user deletes the conversation and then restarts Obsidian
- **THEN** the conversation is gone at once, and its session is deleted once Copilot has started

#### Scenario: The session is already gone
- **GIVEN** a conversation whose recorded session the CLI no longer has
- **WHEN** the user deletes the conversation
- **THEN** the delete completes, and no later start tries that session again

### Requirement: Deleting the conversation on screen shows another
When the conversation a chat view shows is deleted, the view SHALL stop its running turn and close its session, as when switching away, and SHALL show the most recently used other conversation that has messages, or a new empty conversation when there is none. Every chat view that shows the deleted conversation SHALL do the same.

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

### Requirement: Empty conversations are removed at load
When the plugin loads, it SHALL remove saved conversations that have no messages, except the current conversation and conversations saved by a newer version.

#### Scenario: Empty conversations from earlier sessions
- **GIVEN** the saved data holds three conversations without messages, one of them current
- **WHEN** Obsidian restarts
- **THEN** only the current one of them is still saved

### Requirement: The backup of the old plugin data is removed after the move
When the plugin loads and the conversations have been moved out of the plugin data file, the plugin SHALL remove the backup `data.json.bak-v4` from the plugin folder. While the move has not finished, the backup SHALL be kept.

#### Scenario: The move finished on an earlier load
- **GIVEN** the plugin folder holds `data.json.bak-v4` and the conversations were moved
- **WHEN** Obsidian restarts
- **THEN** `data.json.bak-v4` is gone, and the conversations still show

#### Scenario: The move did not finish
- **GIVEN** the move of the conversations failed on this load
- **WHEN** the plugin loads
- **THEN** `data.json.bak-v4` is kept
