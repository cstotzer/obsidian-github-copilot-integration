## ADDED Requirements

### Requirement: Conversations without a reply for longer than the limit are deleted
The plugin SHALL offer the setting "Delete conversations after", with the values Never, 30, 90, 180 and 365 days without a reply, default 90 days. When the plugin loads, and right after the setting changes, it SHALL delete every conversation whose last activity is older than the limit, as a confirmed Delete does, without a notice. With Never it SHALL delete none. It SHALL NOT run on a timer.

#### Scenario: An old conversation is deleted at load
- **GIVEN** the limit is 90 days, and a conversation that is not current had its last reply 120 days ago and recorded one Copilot session
- **WHEN** Obsidian starts
- **THEN** the history no longer lists that conversation, and after a restart it is still gone
- **AND** its Copilot session is deleted once Copilot is running

#### Scenario: A recent conversation is kept
- **GIVEN** the limit is 90 days, and a conversation had its last reply 30 days ago
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

#### Scenario: Never keeps every conversation
- **GIVEN** the limit is Never, and a conversation had its last reply two years ago
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

#### Scenario: The default applies to a vault that never set it
- **GIVEN** the saved settings do not hold "Delete conversations after", and a conversation that is not current had its last reply 100 days ago
- **WHEN** Obsidian starts with this version for the first time
- **THEN** "Delete conversations after" shows 90 days, and that conversation is deleted without a dialog

#### Scenario: Raising the limit deletes nothing
- **GIVEN** the limit is 90 days
- **WHEN** the user sets it to 365 days
- **THEN** no conversation is deleted and no dialog is shown

#### Scenario: A run is logged without content
- **GIVEN** the limit is 90 days, and two conversations are older than that
- **WHEN** Obsidian starts
- **THEN** the log holds one info line that names two deleted conversations and the limit of 90 days, and no title or message text
- **AND** a start with no conversation older than the limit adds no such line

### Requirement: The retention limit measures age from a conversation's last activity
A conversation's last activity SHALL be the latest of: the end of its last reply, the last edit or regenerate that removed messages from it, and its newest message, even one whose reply never ended. Renaming a conversation SHALL NOT count as activity.

#### Scenario: An edit counts as activity
- **GIVEN** the limit is 30 days, and a conversation's last reply was 40 days ago, but 10 days ago the user confirmed an edit in it that removed messages
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

#### Scenario: An interrupted reply counts as activity
- **GIVEN** the limit is 30 days, and a conversation's last finished reply was 40 days ago, but 10 days ago the user sent a message in it and Obsidian quit before the reply ended
- **WHEN** Obsidian starts
- **THEN** the history still lists that conversation

### Requirement: The retention limit is skipped on unreadable, newer or unmoved settings
The retention limit SHALL NOT delete any conversation at load when the plugin's saved settings could not be read or were saved by a newer version of the plugin, or when the move of conversations out of the settings file has not finished. When the user changes the limit while the plugin cannot save its settings, it SHALL NOT delete any conversation, and the setting SHALL show the saved value again.

#### Scenario: The settings file cannot be read
- **GIVEN** the plugin's saved settings file cannot be read, and a conversation that is not current had its last reply 200 days ago
- **WHEN** Obsidian starts
- **THEN** no conversation is deleted, and the history still lists that conversation

#### Scenario: The settings were saved by a newer version
- **GIVEN** the plugin's saved settings were written by a newer version of the plugin, and a conversation that is not current had its last reply 200 days ago
- **WHEN** Obsidian starts
- **THEN** no conversation is deleted, and the history still lists that conversation

#### Scenario: The move of conversations out of the settings file has not finished
- **GIVEN** the settings file still holds conversations that the move to the conversations folder could not finish, and a conversation that is not current had its last reply 200 days ago
- **WHEN** Obsidian starts
- **THEN** no conversation is deleted, and the history still lists that conversation

#### Scenario: The limit is changed while the settings cannot be saved
- **GIVEN** the plugin's saved settings were written by a newer version of the plugin, the limit shows Never, and a conversation not on screen had its last reply 200 days ago
- **WHEN** the user sets the limit to 30 days
- **THEN** no dialog is shown, no conversation is deleted, and the setting shows Never again

### Requirement: The retention limit spares conversations in use and ones it cannot write
The retention limit SHALL NOT delete the conversation a chat view shows, a conversation with a running reply, or the saved current conversation, however old it is. It SHALL NOT delete or change a conversation that could not be read or that a newer version of the plugin saved.

#### Scenario: The conversation on screen is older than the limit
- **GIVEN** the chat shows a conversation whose last reply was 200 days ago
- **WHEN** the user sets the limit to 90 days
- **THEN** the chat still shows that conversation, and the history still lists it

#### Scenario: The current conversation at load
- **GIVEN** the limit is 90 days, and the saved current conversation had its last reply 200 days ago
- **WHEN** Obsidian starts and the user opens the chat
- **THEN** the chat shows that conversation

#### Scenario: A conversation from a newer version
- **GIVEN** the limit is 30 days, and a conversation saved by a newer version of the plugin had its last reply 60 days ago
- **WHEN** Obsidian starts
- **THEN** that conversation's file is unchanged on disk

#### Scenario: A conversation that cannot be read
- **GIVEN** the limit is 30 days, and a conversation file was damaged by hand 60 days ago
- **WHEN** Obsidian starts
- **THEN** that file is unchanged on disk

### Requirement: Lowering the retention limit asks first
When the user picks a value of "Delete conversations after" that would delete conversations that exist now, the plugin SHALL ask first in a dialog that says how many conversations will be deleted, with Cancel and a warning-style Delete button. Delete SHALL save the value and delete them. Cancel SHALL keep the old value and show it in the setting. When the value would delete none, the plugin SHALL save it without a dialog.

#### Scenario: Lower the limit with old conversations
- **GIVEN** the limit is Never, and three conversations not on screen had their last reply more than 180 days ago
- **WHEN** the user sets the limit to 180 days
- **THEN** a dialog says that 3 conversations will be deleted
- **AND** after the user confirms, the history no longer lists the three conversations and the setting shows 180 days

#### Scenario: Cancel the dialog
- **GIVEN** the dialog asks whether to delete conversations after the user lowered the limit from 365 to 30 days
- **WHEN** the user clicks Cancel or presses Escape
- **THEN** the setting shows 365 days, no conversation is deleted, and after a restart the limit is still 365 days

#### Scenario: Lower the limit with nothing to delete
- **GIVEN** the limit is 365 days, and every conversation had a reply in the last 30 days
- **WHEN** the user sets the limit to 30 days
- **THEN** no dialog is shown, and the limit is saved as 30 days
