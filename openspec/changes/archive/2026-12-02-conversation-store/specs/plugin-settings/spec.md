## MODIFIED Requirements

### Requirement: Saving plugin options keeps saved conversations
When the user changes an option in the settings tab, the plugin SHALL save it without removing or changing the saved conversations.

#### Scenario: Change an option with conversations saved
- **GIVEN** at least one conversation is saved
- **WHEN** the user changes any option in the settings tab
- **THEN** every conversation is still saved unchanged
- **AND** after restarting Obsidian the conversations are still there

#### Scenario: Change an option while the chat view is closed
- **GIVEN** conversations are saved and no chat view is open
- **WHEN** the user changes an option and then restarts Obsidian
- **THEN** the conversations are still there when the chat view is opened

### Requirement: Saved data carries a settings version
The plugin SHALL store `settingsVersion` (a whole number; this plugin writes version 5) with every save. Saved data without `settingsVersion`, or with a value that is not a whole number of 0 or more, SHALL count as version 0.

#### Scenario: The next save adds the version
- **GIVEN** the saved data has no `settingsVersion` and holds no conversations
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data holds `settingsVersion` 5, the changed option, and every other option as before

#### Scenario: A new setting with a default keeps the version
- **GIVEN** the saved data has `settingsVersion` 5 and no "Allowed folders" setting
- **WHEN** the plugin loads and the user changes "Allowed folders"
- **THEN** the saved data holds `settingsVersion` 5 and the new setting, and every other option and conversation as before

### Requirement: Older saved data is migrated when it loads
When the plugin loads saved data of an older version, it SHALL migrate it step by step to the current version without writing the data file, except for step 4 → 5; the next save writes it. Step 0 → 1 SHALL only add the version. Step 1 → 2 SHALL move the chat default model from the chat data to the plugin options, keeping its value. Step 2 → 3 SHALL turn each saved reply into a timeline of its text, with the note an older version appended (cancelled, error, stopped unexpectedly) as a notice.

#### Scenario: Data from a version before settings versions
- **GIVEN** the saved data has no `settingsVersion` and holds `cliPathOverride` on, a custom action and two conversations
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on, the custom action is listed and both conversations are there
- **AND** the data file holds the same options and action, and no conversation

#### Scenario: Data from a version before settings versions without conversations
- **GIVEN** the saved data has no `settingsVersion`, holds `cliPathOverride` on and no conversation
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on
- **AND** the data file has not been written

#### Scenario: The chat default model is carried over
- **GIVEN** the saved data has `settingsVersion` 1 and its chat data holds the chat default model `gpt-x`
- **WHEN** the plugin loads and the user starts a new conversation
- **THEN** "Default chat model" shows `gpt-x` and the new conversation uses `gpt-x`
- **AND** after the next save the saved data holds `defaultChatModel` `gpt-x` among the plugin options and no longer in the chat data

#### Scenario: Version 1 data without a chat default model
- **GIVEN** the saved data has `settingsVersion` 1 and its chat data has no chat default model
- **WHEN** the plugin loads
- **THEN** "Default chat model" is `auto`, and every other option and conversation is as saved

#### Scenario: A cancelled reply from version 2
- **GIVEN** the saved data has `settingsVersion` 2 and a reply whose text ends with the note "_Cancelled_"
- **WHEN** the plugin loads and the user opens that conversation
- **THEN** the reply shows its text without the note, and a cancelled notice below it

### Requirement: Data from a newer plugin version is not overwritten
When the saved `settingsVersion` is higher than the version this plugin writes, the plugin SHALL:
- load every option it can read, and use the default for any it cannot
- not write the data file for the rest of the session; changes still apply until Obsidian restarts
- show a notice that the settings were saved by a newer version of the plugin and that changes will not be saved
- load and save the conversations as usual, since they are not part of the data file

#### Scenario: Load data from a newer version
- **GIVEN** the saved data holds `settingsVersion` 6 and `cliPathOverride` on, and one conversation is saved
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on and the conversation is shown in the chat
- **AND** a notice says that the settings come from a newer version of the plugin and changes will not be saved

#### Scenario: Change an option after loading newer data
- **GIVEN** the plugin loaded saved data with `settingsVersion` 6
- **WHEN** the user changes an option in the settings tab and a chat reply completes
- **THEN** the option change applies in this session
- **AND** the data file is unchanged
- **AND** after a restart the reply is still there

### Requirement: Saved data that cannot be read is not overwritten
When the saved data cannot be read, for example because the data file is not valid JSON, the plugin SHALL load with the default of every option, SHALL NOT write the data file for the rest of the session, and SHALL show a notice that the settings could not be read and changes will not be saved. Conversations saved apart from the data file SHALL load and be saved as usual.

#### Scenario: Data file that is not valid JSON
- **GIVEN** the data file holds text that is not valid JSON, and two conversations are saved
- **WHEN** the plugin loads
- **THEN** the plugin loads with default options and the chat shows the current conversation
- **AND** a notice says the settings could not be read and changes will not be saved
- **AND** the data file is unchanged after the user changes an option

#### Scenario: Unreadable data file before the move
- **GIVEN** the data file holds text that is not valid JSON and the conversations were never moved out of it
- **WHEN** the plugin loads
- **THEN** the plugin loads with default options and the chat starts without saved conversations
- **AND** the data file is unchanged

### Requirement: An invalid saved chat option falls back on its own
When the plugin loads the saved chat data, a chat option of the wrong type SHALL be replaced by its default, while the other chat options keep their saved values. Chat data that is not an object SHALL load with default chat options. The conversations SHALL NOT be affected. The chat options are:
- automatic note context: on or off; default on

#### Scenario: Chat option with the wrong type
- **GIVEN** the saved chat data has automatic note context set to the text `"yes"`, and two conversations are saved
- **WHEN** the plugin loads
- **THEN** automatic note context is on and both conversations are loaded

#### Scenario: Chat data that is not an object
- **GIVEN** the saved chat data is the text `"broken"`, the plugin options are valid, and one conversation is saved
- **WHEN** the plugin loads and the user opens the chat
- **THEN** automatic note context is on and the chat shows the saved conversation
- **AND** the plugin options keep their saved values

### Requirement: Migration step 3 → 4 keeps the vault tools setting as the note-changes setting
When the plugin migrates saved data of version 3, the step to version 4 SHALL rename the vault tools setting to "Agents can change notes", keeping its value when it is on or off. Any other stored value SHALL be dropped, so the setting's default (off) applies. Like every step, it SHALL NOT write the data file; the next save writes it.

#### Scenario: Vault tools off in version 3
- **GIVEN** the saved data has `settingsVersion` 3, the vault tools setting off and no conversation
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is off, a new chat session can read notes, and the data file has not been written
- **AND** after the next save the saved data holds `settingsVersion` 5, the note-changes setting off and no vault tools setting, and every other option as before

#### Scenario: Vault tools on in version 3
- **GIVEN** the saved data has `settingsVersion` 3 and the vault tools setting on
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is on

#### Scenario: Version 3 data without a vault tools setting
- **GIVEN** the saved data has `settingsVersion` 3 and no vault tools setting, or one that is not on or off
- **WHEN** the plugin loads
- **THEN** "Agents can change notes" is off, and every other option and conversation is as saved

## ADDED Requirements

### Requirement: Migration step 4 → 5 moves the conversations out of the plugin data
On the first load of saved data of version 4 or lower that holds conversations, the plugin SHALL keep a copy of the data file as it was, save each conversation apart from the data file, read each back and compare it, and only then remove the conversations from the data file. The chat SHALL show the same conversations, with the same current one.

#### Scenario: Update with saved conversations
- **GIVEN** the saved data has `settingsVersion` 4, three conversations with replies that hold tool blocks, and the second is current
- **WHEN** the plugin loads after the update and the user opens the chat
- **THEN** the chat shows the second conversation with its replies and tool blocks as before
- **AND** the data file holds `settingsVersion` 5, every option as before and no conversation
- **AND** a copy of the data file as it was is kept beside it

#### Scenario: A conversation moved earlier and changed since
- **GIVEN** an earlier load moved a conversation and saved a newer reply in it, but the move did not finish, so the data file still holds the older copy
- **WHEN** the plugin loads again and the move finishes
- **THEN** the conversation shows the newer reply

#### Scenario: A malformed conversation is left out of the move
- **GIVEN** the saved data has `settingsVersion` 4 and three conversations, one of which has no messages list, and the current conversation is one of the valid ones
- **WHEN** the plugin loads after the update, the user opens the chat and a reply completes
- **THEN** the chat shows the current conversation with its messages, and the two valid conversations are saved apart from the data file
- **AND** the malformed conversation is not moved and not shown, and the copy of the data file kept beside it still holds it

### Requirement: A failed move keeps the conversations in the plugin data
When any step of the move fails, the plugin SHALL leave the data file as it was, show the conversations from it for this session, and try the move again on the next load. Options changed in this session SHALL be saved without removing the conversations from the data file.

#### Scenario: A conversation cannot be saved during the move
- **GIVEN** the saved data has `settingsVersion` 4 and two conversations, and saving the second one fails
- **WHEN** the plugin loads and the user opens the chat
- **THEN** both conversations are shown
- **AND** the data file still holds both conversations and `settingsVersion` 4
- **AND** after the user changes an option, the data file holds the new option and both conversations

#### Scenario: The next load finishes the move
- **GIVEN** an earlier load failed to move the conversations
- **WHEN** the plugin loads again and saving works
- **THEN** the conversations are moved and the data file no longer holds them

## REMOVED Requirements

### Requirement: A malformed saved conversation or message is dropped on its own
**Reason**: Conversations are no longer part of the plugin data. A conversation that cannot be read is now kept, not dropped, so it is not lost to a later save.
**Migration**: `conversation-history` requirements "A conversation that cannot be read is skipped and kept" and "A malformed saved message is dropped on its own".
