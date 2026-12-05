## MODIFIED Requirements

### Requirement: A conversation whose model is not offered falls back to the first model
When the catalog does not contain the current conversation's model, the picker SHALL select the first model in the catalog, store it as the conversation's model, and close the conversation's session. When the conversation has messages, the chat SHALL show a notice once that names the old and the new model. When the catalog does contain it, the conversation and its session SHALL stay as they are, and no notice SHALL show.

#### Scenario: Model no longer offered
- **GIVEN** the current conversation uses a model that the refreshed catalog does not contain
- **WHEN** the catalog loads
- **THEN** the conversation's model becomes the first model in the catalog and is saved
- **AND** the next message runs in a new session

#### Scenario: The user is told about the fallback
- **GIVEN** the conversation on screen has messages and uses model "gpt-old", which the catalog no longer offers, and the catalog's first model is "Auto"
- **WHEN** the catalog loads
- **THEN** a notice says "gpt-old is no longer offered. This conversation now uses Auto."
- **AND** when the same catalog loads again, no second notice shows

#### Scenario: A conversation without messages falls back silently
- **GIVEN** the user started a new conversation and sent nothing, and its model is not in the catalog
- **WHEN** the catalog loads
- **THEN** the conversation's model becomes the first model in the catalog, and no notice shows

#### Scenario: Model still offered
- **GIVEN** the current conversation uses model Auto and has a session
- **WHEN** a refreshed catalog that contains Auto loads
- **THEN** the conversation keeps Auto and its session, and no notice shows

## REMOVED Requirements

### Requirement: A tool call's path to a note that does not exist shows the note's label
**Reason**: Its card scenarios and the sentence on the note a card names describe code that can no longer run: since write-without-card no plugin tool opens an approval card. The path behaviour that still runs moves, unchanged, to "A tool call's note that does not exist yet shows its label".
**Migration**: None for users. A conversation saved with the card's note on a tool row still loads; the row shows the argument's own note as the new requirement says.

## ADDED Requirements

### Requirement: A tool call's note that does not exist yet shows its label
When a tool call's main argument is a path inside the vault folder to a note (`.md`) that does not exist, and the vault tools' scope allows that path, the row SHALL show the note's label as a link in the unresolved look, and a click on it SHALL NOT create the note. A create given a link SHALL show the link's note as text. Once the note exists, the row SHALL link to it the next time it is updated or drawn. The expanded arguments SHALL show the argument as written.

#### Scenario: A note the agent creates, while the call runs
- **GIVEN** the vault has no note named "New" and no `Ideas/New.md`
- **WHEN** the agent's call to create `Ideas/New.md` runs
- **THEN** the row shows "New" as a link in the unresolved look, without `.md`
- **AND** when the user clicks "New", the chat says that the note "New" was not found, and no note is created
- **AND** the expanded arguments show `Ideas/New.md`

#### Scenario: The note now exists
- **GIVEN** the row of a call that creates `Ideas/New.md` shows "New" in the unresolved look
- **WHEN** the call ends and the note was created
- **THEN** the row shows "New" as a link that opens `Ideas/New.md`

#### Scenario: The note was not created
- **GIVEN** the row of a call that creates `Ideas/New.md` shows "New" in the unresolved look
- **WHEN** the call fails and no note is created
- **THEN** the row still shows "New" in the unresolved look, and a click on it creates no note

#### Scenario: A link the agent creates
- **GIVEN** the vault has no note named "Ideas"
- **WHEN** the agent's call to create `[[Ideas]]` runs, and again if it fails
- **THEN** the row shows "Ideas" as text, not a link, without brackets
- **AND** the expanded arguments show `[[Ideas]]`

#### Scenario: The link's note now exists
- **GIVEN** the row of a create of `[[Ideas]]` shows "Ideas" as text
- **WHEN** the call ends and the note was created at `Inbox/Ideas.md`
- **THEN** the row shows "Ideas" as a link that opens `Inbox/Ideas.md`

#### Scenario: A link with a heading that is refused
- **GIVEN** the vault has no note named "Ideas"
- **WHEN** the agent creates `[[Ideas#Goals]]` and the call is refused
- **THEN** the row shows "Ideas" as text, not a link, without brackets
