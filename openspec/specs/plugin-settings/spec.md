# plugin-settings Specification

## Purpose

Stores the plugin's settings and other persisted data, applies defaults and validation, and keeps saved data intact across saves, restarts and upgrades.

## Requirements

### Requirement: Saving plugin options keeps saved conversations
When the user changes an option in the settings tab, the plugin SHALL save it without removing or changing the saved conversations.

#### Scenario: Change an option with conversations saved
- **GIVEN** at least one conversation is saved
- **WHEN** the user changes any option in the settings tab
- **THEN** the saved data still contains every conversation unchanged
- **AND** after restarting Obsidian the conversations are still there

#### Scenario: Change an option while the chat view is closed
- **GIVEN** conversations are saved and no chat view is open
- **WHEN** the user changes an option and then restarts Obsidian
- **THEN** the conversations are still there when the chat view is opened

### Requirement: Saving conversations keeps plugin options
When the chat view saves conversations, the plugin SHALL keep all plugin options as they were last saved.

#### Scenario: Send a message after changing an option
- **GIVEN** the user changed an option in the settings tab
- **WHEN** a chat reply completes and the conversation is saved
- **THEN** the saved data contains the changed option

### Requirement: Overlapping saves are all kept
When a save starts while another save is still running, the plugin SHALL apply both, in the order they were started, so neither change is lost.

#### Scenario: Option change and conversation save at the same time
- **WHEN** a conversation save and a plugin option save are started before either has finished
- **THEN** the saved data contains both the new option value and the new conversation state

### Requirement: Plugin options start from their defaults
When the saved data is missing, empty or not an object, the plugin SHALL use the default of every plugin option, as each owning capability defines it.

#### Scenario: First start
- **GIVEN** the plugin has never saved data in this vault
- **WHEN** the plugin loads
- **THEN** every plugin option has its default value, for example `cliPathOverride` is off and `cliPath` is empty

#### Scenario: Unreadable data
- **GIVEN** the saved data is not an object, for example a plain string
- **WHEN** the plugin loads
- **THEN** every plugin option has its default value and the plugin loads normally

### Requirement: An invalid saved option falls back on its own
When the plugin loads, a saved plugin option whose value has the wrong type SHALL be replaced by its default, while every other option keeps its saved value. In a saved list option, each malformed entry SHALL be dropped and the valid entries kept.

#### Scenario: Wrong type for one option
- **GIVEN** the saved data has `cliPathOverride` set to the text `"yes"` and `cliPath` set to a valid file path
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is off and `cliPath` keeps the saved path

#### Scenario: One malformed entry in a list
- **GIVEN** a saved list option contains one entry that lacks a required field and two valid entries
- **WHEN** the plugin loads
- **THEN** the two valid entries are loaded and the malformed entry is not

### Requirement: Option changes are saved as they are made
Each change to a plugin option in the settings tab SHALL be saved right away, without a separate save step, and SHALL still be set after Obsidian restarts.

#### Scenario: Toggle an option and restart
- **WHEN** the user turns on "Use custom CLI path" in the settings tab and then restarts Obsidian
- **THEN** the option is still on, without the user having pressed any save button

#### Scenario: Type into a text option
- **WHEN** the user types a path into "Path to Copilot executable"
- **THEN** the saved data holds the typed path after each change

### Requirement: Saved data carries a settings version
The plugin SHALL store `settingsVersion` (a whole number; this plugin writes version 1) with every save. Saved data without `settingsVersion`, or with a value that is not a whole number of 0 or more, SHALL count as version 0.

#### Scenario: The next save adds the version
- **GIVEN** the saved data has no `settingsVersion`
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data holds `settingsVersion` 1, the changed option, and every other option and conversation as before

### Requirement: Older saved data is migrated when it loads
When the plugin loads saved data of an older version, it SHALL migrate it step by step to the current version, without writing the data file; the migrated data is written with the next save. The migration from version 0 to version 1 SHALL only add the version and keep every option and conversation as it was.

#### Scenario: Data from a version before settings versions
- **GIVEN** the saved data has no `settingsVersion` and holds `cliPathOverride` on, a custom action and two conversations
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on, the custom action is listed and both conversations are there
- **AND** the data file has not been written

### Requirement: Saved data the plugin does not know is kept
When the plugin saves, it SHALL keep every key in the saved data that it does not use, both at the top level and inside saved conversations, messages and actions. This way a plugin downgrade, or another tool that adds keys, loses nothing.

#### Scenario: Unknown top-level key
- **GIVEN** the saved data holds a key `futureOption` that this plugin version does not know
- **WHEN** the user changes an option in the settings tab
- **THEN** the saved data still holds `futureOption` with its value

#### Scenario: Unknown key in a conversation
- **GIVEN** a saved conversation holds a key this plugin version does not know
- **WHEN** a reply in that conversation completes and the conversation is saved
- **THEN** the saved conversation still holds that key with its value

### Requirement: Data from a newer plugin version is not overwritten
When the saved `settingsVersion` is higher than the version this plugin writes, the plugin SHALL:
- load every option and conversation it can read, and use the default for any it cannot
- not write the data file for the rest of the session; changes still apply until Obsidian restarts
- show a notice that the settings were saved by a newer version of the plugin and that changes will not be saved

#### Scenario: Load data from a newer version
- **GIVEN** the saved data holds `settingsVersion` 2, `cliPathOverride` on and one conversation
- **WHEN** the plugin loads
- **THEN** `cliPathOverride` is on and the conversation is shown in the chat
- **AND** a notice says that the settings come from a newer version of the plugin and changes will not be saved

#### Scenario: Change an option after loading newer data
- **GIVEN** the plugin loaded saved data with `settingsVersion` 2
- **WHEN** the user changes an option in the settings tab and a chat reply completes
- **THEN** the option change applies in this session
- **AND** the data file is unchanged

### Requirement: Saved data that cannot be read is not overwritten
When the saved data cannot be read, for example because the data file is not valid JSON, the plugin SHALL load with the default of every option and no conversations, SHALL NOT write the data file for the rest of the session, and SHALL show a notice that the settings could not be read and changes will not be saved.

#### Scenario: Data file that is not valid JSON
- **GIVEN** the data file holds text that is not valid JSON
- **WHEN** the plugin loads
- **THEN** the plugin loads with default options and the chat starts without saved conversations
- **AND** a notice says the settings could not be read and changes will not be saved
- **AND** the data file is unchanged after the user changes an option

### Requirement: A malformed saved conversation or message is dropped on its own
When the plugin loads the saved chat data, it SHALL drop each saved conversation that lacks a required field (id, messages, model, creation time, update time) or has one of the wrong type, and keep the other conversations. Within a conversation it SHALL drop each message that lacks a required field (id, role of user, assistant or system, text, time) or has one of the wrong type, and keep the other messages in their order.

#### Scenario: One malformed conversation
- **GIVEN** the saved chat data holds three conversations, one of which has no messages list, and the current conversation is one of the valid ones
- **WHEN** the plugin loads, the user opens the chat and a reply completes
- **THEN** the chat shows the current conversation with its messages
- **AND** the saved data holds the two valid conversations and not the malformed one

#### Scenario: One malformed message
- **GIVEN** the current conversation holds four messages, one of which has a role that is not user, assistant or system
- **WHEN** the user opens the chat
- **THEN** the chat shows the three valid messages in their order

### Requirement: An invalid saved chat option falls back on its own
When the plugin loads the saved chat data, a chat option of the wrong type SHALL be replaced by its default, while the other chat options and the conversations keep their saved values. Chat data that is not an object SHALL load as no conversations with default chat options. The chat options are:
- chat default model: a model id; default `auto`
- automatic note context: on or off; default on
- current conversation: a conversation id or none; default none

#### Scenario: Chat option with the wrong type
- **GIVEN** the saved chat data has automatic note context set to the text `"yes"` and two valid conversations
- **WHEN** the plugin loads
- **THEN** automatic note context is on and both conversations are loaded

#### Scenario: Chat data that is not an object
- **GIVEN** the saved chat data is the text `"broken"` and the plugin options are valid
- **WHEN** the plugin loads and the user opens the chat
- **THEN** the chat starts a new conversation with the model `auto`
- **AND** the plugin options keep their saved values

### Requirement: All chat views share the saved conversations
All open chat views SHALL work on the same saved conversations and chat options, so a save from one chat view keeps every change made in another. Each chat view SHALL keep showing and continuing its own current conversation. The conversation that is current after a restart SHALL be the one most recently started in any chat view.

#### Scenario: New conversation in one view, reply in another
- **GIVEN** two chat views are open and show the same conversation
- **WHEN** the user starts a new conversation in the first view, and then a reply completes in the second view
- **THEN** the saved data holds the new conversation and the second view's reply
- **AND** the second view still shows its conversation, and its next message goes to that conversation

#### Scenario: Restart after using two views
- **GIVEN** two chat views are open and the user started a new conversation in the first view
- **WHEN** the user restarts Obsidian and opens the chat
- **THEN** the chat shows the conversation started in the first view, and the saved data still holds every other conversation
