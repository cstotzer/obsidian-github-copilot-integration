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
- **THEN** a notice names gpt-old as no longer offered and Auto as the model the conversation now uses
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

### Requirement: Paths to missing notes in a reply show as unresolved links
**Reason**: One scenario's name said "card" though it is about an undo notice. Strict validation refuses a scenario rename inside a MODIFIED block, so the requirement moves, unchanged apart from that scenario's name, to "A path to a missing note in a reply shows as an unresolved link".
**Migration**: None.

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

### Requirement: A path to a missing note in a reply shows as an unresolved link
In a reply, its expanded reasoning and the todo list, the chat SHALL show a `.md` path inside the vault to a note that does not exist as an unresolved link named by its shortest unique label, without `.md`, when the path is a code span's only content or stands in prose without spaces. A click on such a link SHALL create the note and open it, as a click on an unresolved link in a reply does, in the reply, the reasoning and the todo list alike.

#### Scenario: A path to a note that does not exist
- **GIVEN** the vault has no `Ideas/New.md` and no `Ideas/Other idea.md`
- **WHEN** a reply says "see Ideas/New.md" and "see `Ideas/Other idea.md`"
- **THEN** the reply shows "New" and "Other idea" as unresolved links, without `.md`
- **AND** each looks and acts as an unresolved note link the agent wrote

#### Scenario: A path to a missing note in reasoning or a todo item
- **GIVEN** the vault has no `Ideas/New.md`
- **WHEN** a todo item is "Write `Ideas/New.md`" and the user clicks "New"
- **THEN** "New" shows as an unresolved link, and the click creates `Ideas/New.md` and opens it, as the same link in a reply would

#### Scenario: The note was created after the todo item was shown
- **GIVEN** a todo item shows "New" as an unresolved link to `Ideas/New`
- **WHEN** `Ideas/New.md` is created and the user then clicks "New"
- **THEN** the existing note opens and no second note is created

#### Scenario: A missing note in an undo notice still is not created
- **GIVEN** an undo notice names "Ideas", which no longer exists
- **WHEN** the user clicks "Ideas"
- **THEN** a notice says that the note was not found, and no note is created
