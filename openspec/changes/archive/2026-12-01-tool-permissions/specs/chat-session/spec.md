# Spec Delta

## MODIFIED Requirements

### Requirement: A chat turn ends after 5 minutes without activity
When the CLI has sent no event for a running turn for 5 minutes, the plugin SHALL stop the turn on the CLI and show an error in the message saying that Copilot did not respond for 5 minutes. While an approval card of the turn waits for the user, this limit SHALL be paused; when the last open card is answered, the 5 minutes SHALL start again.

#### Scenario: CLI stops responding
- **GIVEN** a chat turn is running
- **WHEN** no event arrives from the CLI for 5 minutes
- **THEN** the turn is stopped on the CLI
- **AND** the message keeps the text received so far and shows the inactivity error

#### Scenario: Slow but active reply
- **WHEN** the CLI sends at least one event every few minutes, for a total of more than 5 minutes
- **THEN** the turn is not stopped

#### Scenario: A card left open
- **GIVEN** an approval card of a running turn is open
- **WHEN** the user leaves it unanswered for 6 minutes and then allows the call
- **THEN** the turn was not stopped, and the call runs

#### Scenario: Silence after the card
- **GIVEN** the user answered the last open card
- **WHEN** no event arrives from the CLI for 5 minutes after the answer
- **THEN** the turn is stopped with the inactivity error

### Requirement: Cancel stops the chat turn on the CLI
When the user cancels a running chat turn, with the Stop button or with Escape in the chat input, the plugin SHALL deny every open approval card of the turn, stop the turn on the CLI, keep the text and the blocks received so far, show tool calls and sub-agents that were still running as stopped, mark the message as cancelled, and add nothing further to it.

#### Scenario: Cancel with the Stop button
- **GIVEN** a reply is streaming
- **WHEN** the user clicks Stop
- **THEN** the CLI is told to stop the turn
- **AND** the message keeps the text received so far, is marked as cancelled, and does not grow afterwards

#### Scenario: Cancel with Escape
- **GIVEN** a reply is streaming
- **WHEN** the user presses Escape in the chat input
- **THEN** the CLI is told to stop the turn
- **AND** the message keeps the text received so far, is marked as cancelled, and does not grow afterwards

#### Scenario: Cancel while a tool runs
- **GIVEN** a tool call of the reply is running
- **WHEN** the user cancels the turn
- **THEN** the tool's block shows it as stopped, the earlier blocks keep their status, and the message is marked as cancelled

#### Scenario: Cancel while a card is open
- **GIVEN** an approval card of the reply is open
- **WHEN** the user clicks Stop
- **THEN** the card's call is denied and does not run, the card shrinks to one line saying the turn was stopped, and the message is marked as cancelled

### Requirement: Closing the chat view ends its sessions
When a chat view closes, including when the plugin unloads, the plugin SHALL deny every open approval card of the view, close every session of that view and cancel a turn that is still running.

#### Scenario: Close the chat while a reply streams
- **GIVEN** a reply is streaming in a chat view
- **WHEN** the user closes that chat view
- **THEN** the view's sessions are closed and the running turn is cancelled

#### Scenario: Close the chat while a card is open
- **GIVEN** an approval card is open in a chat view
- **WHEN** the user closes that chat view
- **THEN** the card's call is denied and does not run, and the view's sessions are closed

### Requirement: A denied tool call shows as denied, with the reason
A tool call that was not allowed to run SHALL show as denied, not as failed, and its expanded view SHALL show the reason it was denied.

#### Scenario: A call the user denied
- **GIVEN** the user denied a web fetch with the comment "not needed"
- **WHEN** the user expands the fetch's block
- **THEN** the block shows the fetch as denied, with "not needed" as the reason

#### Scenario: A file read under the deny-all policy
- **GIVEN** chat does not offer the built-in file tools, and the deny-all rule now covers only requests for tools the plugin does not offer
- **WHEN** a request to read a file reaches the plugin anyway and is denied without a card
- **THEN** the reply shows the file read as denied
- **AND** expanding it shows that tools are not available in this plugin

## ADDED Requirements

### Requirement: Starting another conversation denies open approval cards
When the user starts a new conversation while an approval card of the current conversation is open, the plugin SHALL deny that card's call and cancel the running turn before the new conversation starts.

#### Scenario: New conversation while a card waits
- **GIVEN** an approval card is open in the current conversation
- **WHEN** the user starts a new conversation
- **THEN** the card's call is denied and does not run, the earlier turn is marked as cancelled, and the new conversation starts empty
