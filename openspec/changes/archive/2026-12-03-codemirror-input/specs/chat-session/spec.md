## ADDED Requirements

### Requirement: Enter that confirms a composition does not send
While text is being composed with an input method in the chat input, Enter SHALL only confirm the composed text and SHALL NOT send or queue anything.

#### Scenario: Enter confirms a composition
- **GIVEN** the user is typing "日本" with a Japanese input method and the text is still being composed
- **WHEN** the user presses Enter to confirm the composition
- **THEN** the input holds "日本" and nothing is sent or queued
- **AND** a second Enter sends "日本"

#### Scenario: A dead key does not send
- **GIVEN** the user starts an "ä" with a dead key in the chat input
- **WHEN** the user finishes the character and presses Enter
- **THEN** the message sent holds "ä"

### Requirement: The chat input supports undo and redo
Undo in the chat input SHALL revert the user's last edit of its text, and Redo SHALL apply it again, with the platform's usual keys. Text the plugin puts into the input SHALL start a fresh undo history, so Undo SHALL NOT bring back a sent or queued message nor the text the plugin replaced. Undo and Redo in the chat input SHALL NOT change any note.

#### Scenario: Undo typing
- **GIVEN** the input holds "Summarize"
- **WHEN** the user types " this note" and presses Undo (Cmd+Z on macOS, Ctrl+Z elsewhere)
- **THEN** the input holds "Summarize" again
- **AND** Redo (Cmd+Shift+Z on macOS, Ctrl+Y or Ctrl+Shift+Z elsewhere) brings back "Summarize this note"

#### Scenario: Undo after a send
- **GIVEN** the user sent "Summarize this note" and the input is empty
- **WHEN** the user presses Undo in the input
- **THEN** the input stays empty and nothing is sent

#### Scenario: Undo after a queued message
- **GIVEN** a reply is streaming and the user queued "Then list the tasks"
- **WHEN** the user presses Undo in the empty input
- **THEN** the input stays empty and the message stays queued

#### Scenario: Undo after a recall, Edit or take-back
- **GIVEN** the input is empty and the user recalled "Summarize this note" with Up
- **WHEN** the user types " in German" and presses Undo until the text stops changing
- **THEN** the input holds "Summarize this note", not the empty draft
- **AND** the same holds for the text of an edited message and for messages taken back from the queue

#### Scenario: Undo does not touch the open note
- **GIVEN** a note is open in an editor and the chat input has the focus
- **WHEN** the user types in the chat input and presses Undo
- **THEN** only the chat input changes, and the note is unchanged
