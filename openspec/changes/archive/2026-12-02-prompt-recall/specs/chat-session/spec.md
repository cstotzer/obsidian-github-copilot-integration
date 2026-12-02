# chat-session delta (prompt-recall)

## ADDED Requirements

### Requirement: Up and Down recall earlier prompts
With no message queued, the caret on the input's first line and no text selected, Up SHALL replace the input with the next older prompt the user sent, from any saved conversation, newest first. With the caret on the last line, Down SHALL step back towards newer prompts, and past the newest SHALL bring back the unsent draft. Up after the oldest SHALL do nothing. Editing a recalled prompt SHALL make it the draft. Elsewhere in the input, Up and Down SHALL keep their normal behaviour.

#### Scenario: Recall after a restart
- **GIVEN** the user sent "Summarize this note" and then restarted Obsidian
- **WHEN** the user opens the chat and presses Up in the empty input
- **THEN** the input holds "Summarize this note"

#### Scenario: Step back to older prompts
- **GIVEN** the user sent "One", then "Two", then "Three"
- **WHEN** the user presses Up three times in the empty input
- **THEN** the input holds "Three", then "Two", then "One"
- **AND** a fourth Up leaves "One" in the input

#### Scenario: The draft comes back
- **GIVEN** the user typed "Half a thought" without sending it, and earlier prompts exist
- **WHEN** the user presses Up twice and then Down twice
- **THEN** the input holds "Half a thought" again

#### Scenario: Editing a recalled prompt makes it the draft
- **GIVEN** the user recalled "Summarize this note" with Up
- **WHEN** the user changes it to "Summarize this note in German" and presses Down
- **THEN** the input still holds "Summarize this note in German"
- **AND** the next Up recalls the newest prompt, and Down past it brings back "Summarize this note in German"

#### Scenario: Up on a middle line moves the caret
- **GIVEN** earlier prompts exist and the input holds three lines
- **WHEN** the user presses Up with the caret on the second line
- **THEN** the caret moves to the first line and the input's text does not change

#### Scenario: The queue comes back before history
- **GIVEN** earlier prompts exist and "Queued one" is queued while a reply streams
- **WHEN** the user presses Up in the empty input
- **THEN** the input holds "Queued one", and no message is queued
- **AND** the next Up, with the caret on the first line, recalls the newest earlier prompt, and Down past it brings back "Queued one"

#### Scenario: Repeated prompts are recalled once
- **GIVEN** the user sent "Continue" three times in a row, after "Start"
- **WHEN** the user presses Up twice in the empty input
- **THEN** the input holds "Continue", then "Start"
