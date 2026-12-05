## ADDED Requirements

### Requirement: An empty reply from an editor action changes nothing and says so
When an action or inline edit completes and its reply is empty after trimming whitespace, the plugin SHALL NOT change the note and SHALL NOT offer a diff, and SHALL show the notice "Copilot's reply was empty. Nothing changed." A failed, timed-out or cancelled run SHALL keep its own behaviour and SHALL NOT show this notice.

#### Scenario: An append action returns only whitespace
- **GIVEN** the user ran an append-mode action on a selected paragraph
- **WHEN** the action completes with a reply of only spaces and line breaks
- **THEN** the note is unchanged
- **AND** a notice says "Copilot's reply was empty. Nothing changed."

#### Scenario: A replace action returns nothing
- **GIVEN** the user ran a replace-mode action on a selected sentence
- **WHEN** the action completes with an empty reply
- **THEN** the sentence is unchanged, no diff is shown, and the same notice shows

#### Scenario: A cancelled action shows no empty-reply notice
- **GIVEN** an action is running and nothing has streamed yet
- **WHEN** the user cancels it
- **THEN** the note is unchanged and the empty-reply notice does not show
