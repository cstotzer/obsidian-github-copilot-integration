## MODIFIED Requirements

### Requirement: A failed or cancelled editor action changes nothing
When an action or inline edit fails, reaches the inactivity limit, or is cancelled, the plugin SHALL NOT insert any text into the note and SHALL NOT offer a diff. A failure or inactivity SHALL show a notice with the reason, except a failure because Copilot returned no response, which SHALL show the empty-reply notice instead.

#### Scenario: Error after partial output
- **GIVEN** part of an action's reply has streamed
- **WHEN** the CLI reports an error
- **THEN** the note is unchanged, no diff is shown, and a notice shows the error

#### Scenario: Cancelled replace action
- **GIVEN** a replace-mode action is streaming
- **WHEN** the user cancels it
- **THEN** the selection is unchanged and no diff is shown

#### Scenario: Any other error keeps its reason
- **WHEN** an action fails with an error other than no response, for example because the model is unavailable
- **THEN** the note is unchanged and a notice shows "Copilot error:" followed by the reason

### Requirement: An empty reply from an editor action changes nothing and says so
When an action or inline edit completes with a reply that is empty after trimming whitespace, or fails because Copilot returned no response, the plugin SHALL NOT change the note and SHALL NOT offer a diff, and SHALL show a notice that the reply was empty and nothing changed. Any other failure, a timed-out or a cancelled run SHALL keep its own behaviour and SHALL NOT show this notice.

#### Scenario: An append action returns only whitespace
- **GIVEN** the user ran an append-mode action on a selected paragraph
- **WHEN** the action completes with a reply of only spaces and line breaks
- **THEN** the note is unchanged
- **AND** a notice says that the reply was empty and nothing changed

#### Scenario: A replace action returns nothing
- **GIVEN** the user ran a replace-mode action on a selected sentence
- **WHEN** the action completes with an empty reply
- **THEN** the sentence is unchanged, no diff is shown, and the same notice shows

#### Scenario: Copilot returns no response
- **GIVEN** the user ran an append-mode action on a selected paragraph
- **WHEN** the model returns no response and the CLI reports that as an error
- **THEN** the note is unchanged and the notice says that the reply was empty and nothing changed
- **AND** no notice tells the user to send a message again

#### Scenario: A cancelled action shows no empty-reply notice
- **GIVEN** an action is running and nothing has streamed yet
- **WHEN** the user cancels it
- **THEN** the note is unchanged and the empty-reply notice does not show
