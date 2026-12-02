## ADDED Requirements

### Requirement: A conversation has a title
Every conversation SHALL have a title: the name the user gave it, or else the first line of its first message, cut to about 60 characters with an ellipsis when longer. A conversation without messages SHALL be titled "New conversation". Conversations saved before titles existed SHALL get a derived title without being changed. The given name SHALL be saved with the conversation and SHALL survive a restart.

#### Scenario: Title from the first message
- **GIVEN** a conversation whose first message is "Summarise the meeting notes from Monday" followed by a second line
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "Summarise the meeting notes from Monday"

#### Scenario: A long first line is cut
- **GIVEN** a conversation whose first message is one line of 200 characters
- **WHEN** the user looks at the conversation's title
- **THEN** the title shows the start of that line, about 60 characters, ending with an ellipsis

#### Scenario: An empty conversation
- **GIVEN** the user started a new conversation and sent nothing
- **WHEN** the user looks at the conversation's title
- **THEN** the title is "New conversation"

#### Scenario: A conversation saved by an earlier version
- **GIVEN** a conversation was saved before titles existed
- **WHEN** Obsidian restarts and the user opens the history
- **THEN** the conversation is listed with the first line of its first message as its title

### Requirement: The user finds an earlier conversation in the history
The chat SHALL offer a History button in its toolbar and the command "Open conversation history". Both SHALL open a list of the saved conversations that have messages, most recent activity first. Each entry SHALL show the title, when the conversation was last active, its number of messages and its model, and SHALL mark the conversation shown in this chat view. Typing SHALL keep only the conversations whose title contains every typed word, ignoring case.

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

### Requirement: The user switches to an earlier conversation
Picking a conversation in the history SHALL show it in the chat view in place of the current one, as the chat shows a reopened conversation, with its model in the model picker, make it the current conversation and save which conversation is current. The next message SHALL go into it. Picking the conversation already shown SHALL change nothing. Another open chat view SHALL keep showing its own conversation.

#### Scenario: Switch to an earlier conversation
- **GIVEN** the chat shows conversation "Plan the garden" and "Weekly review" is saved with four messages
- **WHEN** the user picks "Weekly review" in the history
- **THEN** the chat shows the four messages of "Weekly review" and its model
- **AND** a message sent next is added to "Weekly review"

#### Scenario: The switch survives a restart
- **GIVEN** the user switched to "Weekly review"
- **WHEN** Obsidian restarts and the user opens the chat
- **THEN** the chat shows "Weekly review"

#### Scenario: Two chat views
- **GIVEN** two chat views are open, both showing "Plan the garden"
- **WHEN** the user switches the first view to "Weekly review"
- **THEN** the second view still shows "Plan the garden"

### Requirement: The user renames a conversation
The chat toolbar SHALL show the current conversation's title. Clicking it, or running the command "Rename current conversation", SHALL open a dialog to edit the name. Saving SHALL give the conversation that name and save it; saving an empty name SHALL remove the given name, so the derived title shows again. Cancelling SHALL change nothing. Renaming SHALL NOT change the conversation's last activity.

#### Scenario: Rename a conversation
- **GIVEN** the chat shows a conversation titled "Summarise the meeting notes from Monday"
- **WHEN** the user clicks the title, enters "Meeting notes" and saves
- **THEN** the toolbar and the history show "Meeting notes"
- **AND** after a restart the conversation is still titled "Meeting notes"

#### Scenario: Remove the given name
- **GIVEN** a conversation is named "Meeting notes" and its first message is "Summarise the meeting notes from Monday"
- **WHEN** the user clears the name and saves
- **THEN** the title is "Summarise the meeting notes from Monday" again

#### Scenario: Cancel a rename
- **GIVEN** the rename dialog is open
- **WHEN** the user presses Escape
- **THEN** the title is unchanged and nothing is saved
