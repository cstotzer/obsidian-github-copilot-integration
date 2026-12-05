## ADDED Requirements

### Requirement: Typing [[ in the chat input offers notes to link
Typing `[[` in the chat input SHALL open a bounded note picker of the Markdown notes the vault tools may read, matching the text after `[[` fuzzily on name and folder: names starting with it in dictionary order, other name matches best first, then folder-only. A row SHALL show the note's shortest unique label and, dimmed on a line below, its folder; never `.md`. A single `[` or a caret after `|` SHALL NOT open it. A note whose path holds `[`, `]`, `|`, `#` or `^` SHALL NOT be offered.

#### Scenario: The picker opens on [[
- **WHEN** the user types "Read [[pla"
- **THEN** a list of matching notes opens at the caret, best match first, and nothing is sent

#### Scenario: Name matches come before folder matches
- **GIVEN** the vault has `Concepts/Data Governance.md` and `Tools/Databases/MySQL.md`
- **WHEN** the user types "[[dat"
- **THEN** "Data Governance" is listed before "MySQL", which matches only through its folder

#### Scenario: A name that starts with the query comes first
- **GIVEN** the vault has `Concepts/Data Management/Data Governance.md`, `Guides/Data Governance Guide.md` and `Tools/Databases/Google BigQuery.md`
- **WHEN** the user types "[[data gov"
- **THEN** the picker lists "Data Governance", "Data Governance Guide" and "Google BigQuery", in that order

#### Scenario: Rows show the label and the folder
- **WHEN** the user types `[[` and the picker lists `Projects/Alpha/Plan.md` and `Inbox.md`
- **THEN** one row reads "Plan" with "Projects/Alpha" dimmed on a line below it, and one reads "Inbox" with no folder line
- **AND** no row shows `.md`

#### Scenario: Two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`
- **WHEN** the user types "[[plan"
- **THEN** the two rows read "Work/Plan" with "Work" dimmed below it and "Home/Plan" with "Home" dimmed below it

#### Scenario: A note outside Allowed folders is not offered
- **GIVEN** "Allowed folders" is `Projects` and the vault has `Private/Plan.md` and `Projects/Alpha/Plan.md`
- **WHEN** the user types "[[plan"
- **THEN** only the note in `Projects/Alpha` is listed

#### Scenario: A single bracket does not open the picker
- **WHEN** the user types "[x] done"
- **THEN** no picker opens

#### Scenario: Editing the label does not open the picker
- **GIVEN** the input holds `[[Projects/Alpha/Plan|Plan]]`
- **WHEN** the user types after the `|`
- **THEN** no picker opens

### Requirement: Picking a note inserts its canonical link
Picking a note in the note picker with Enter, Tab or a click SHALL replace the typed link, including a `]]` already after the caret, with `[[Folder/Note|Label]]`: the note's full path without `.md` and its shortest unique label, caret after `]]`. The input SHALL show this text as is, and the message SHALL be sent with it as typed. One Undo SHALL revert a pick.

#### Scenario: Pick a note
- **GIVEN** the vault has `Projects/Alpha/Plan.md` and no other note named "Plan", and "Auto pair brackets" is on
- **WHEN** the user types "Read [[pla", so the input holds "Read [[pla]]", and presses Enter
- **THEN** the input holds "Read [[Projects/Alpha/Plan|Plan]]" with the caret after `]]`, no extra `]]`, and nothing is sent

#### Scenario: Pick one of two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`, and "Auto pair brackets" is off
- **WHEN** the user types "[[plan" and picks "Home/Plan"
- **THEN** the input holds `[[Home/Plan|Home/Plan]]`

#### Scenario: Tab picks too
- **GIVEN** "Auto pair brackets" is on and the user typed "[[pla", so the input holds `[[pla]]`
- **WHEN** the picker is open with "Plan" selected and the user presses Tab
- **THEN** the input holds `[[Projects/Alpha/Plan|Plan]]` and the focus stays in the input

#### Scenario: An auto-paired ]] is replaced
- **GIVEN** the input holds `[[pla]]` with the caret before `]]`
- **WHEN** the user picks "Plan"
- **THEN** the input holds `[[Projects/Alpha/Plan|Plan]]` with the caret at the end, and no extra `]]`

#### Scenario: The link is sent as typed
- **GIVEN** the input holds "Summarize [[Projects/Alpha/Plan|Plan]]" from a pick
- **WHEN** the user presses Enter
- **THEN** the sent message shows "Summarize Plan" with "Plan" as a link to `Projects/Alpha/Plan`
- **AND** Up in the empty input brings back "Summarize [[Projects/Alpha/Plan|Plan]]"

#### Scenario: Undo a pick
- **GIVEN** "Auto pair brackets" is on, the user typed "[[pla", so the input held "[[pla]]", and picked "Plan"
- **WHEN** the user presses Undo
- **THEN** the input holds "[[pla]]" again with the caret before `]]`

### Requirement: A heading of the note can be linked
When the text after `[[` holds a `#`, the note picker SHALL list the headings of the note named before it (that full path, else the note Obsidian resolves the name to, if the vault tools may read it), in order, matched fuzzily on the text after `#`, a bounded number of them. Picking one SHALL insert `[[Folder/Note#Heading|Label > Heading]]`, caret after `]]`. No such note, no headings or `#^` SHALL open no list. Headings holding `[`, `]`, `|`, `#` or `^`, and aliases, SHALL NOT be offered.

#### Scenario: Link a heading
- **GIVEN** `Projects/Alpha/Plan.md` has the headings "Goals" and "Risks", and "Auto pair brackets" is on
- **WHEN** the user types "[[Projects/Alpha/Plan#ri", so the input holds `[[Projects/Alpha/Plan#ri]]`, and presses Enter
- **THEN** the input holds `[[Projects/Alpha/Plan#Risks|Plan > Risks]]`

#### Scenario: Headings after an inserted link
- **GIVEN** the input holds `[[Projects/Alpha/Plan|Plan]]`
- **WHEN** the user puts the caret after "Plan" before `|`, types "#" and picks "Goals"
- **THEN** the input holds `[[Projects/Alpha/Plan#Goals|Plan > Goals]]`

#### Scenario: A note without headings
- **GIVEN** `Inbox.md` has no headings and "Auto pair brackets" is off
- **WHEN** the user types "[[Inbox#"
- **THEN** no list opens, and Enter sends the message as before

### Requirement: Keys act on the note picker while it is open
While the note picker is open in the chat input, Enter and Tab SHALL pick the selected row, Up and Down SHALL move in the list, and Escape SHALL close it. None of them SHALL send or queue a message, take back the queue, recall a prompt or cancel a running turn. Enter that confirms a composition SHALL NOT pick. While the picker is closed, these keys SHALL behave as before.

#### Scenario: Enter while the note picker is open
- **GIVEN** "Auto pair brackets" is off, the input holds "Read [[Proj" and the note picker is open
- **WHEN** the user presses Enter
- **THEN** the selected note's link is inserted, nothing is sent or queued, and the input keeps the focus

#### Scenario: Escape closes the note picker first
- **GIVEN** a reply is streaming and the note picker is open in the chat input
- **WHEN** the user presses Escape
- **THEN** the picker closes, the input keeps its text, and the turn keeps running
- **AND** a second Escape stops the turn

#### Scenario: Up and Down while the note picker is open
- **GIVEN** a message is queued, earlier prompts exist and the note picker is open on the input's first line
- **WHEN** the user presses Down and then Up
- **THEN** the selection moves in the picker, the input's text does not change, and the message stays queued

#### Scenario: The keys after the picker closed
- **GIVEN** "Auto pair brackets" is off, the user closed the note picker with Escape and the input holds "Read [[Proj"
- **WHEN** the user presses Enter
- **THEN** "Read [[Proj" is sent as before

#### Scenario: A composition is not picked
- **GIVEN** the note picker is open and the user is composing "日本" with an input method
- **WHEN** the user presses Enter to confirm the composition
- **THEN** the input holds the composed text, no row is picked and nothing is sent

### Requirement: The chat input auto-pairs brackets as the editor does
While Obsidian's "Auto pair brackets" is on, typing `[`, `(`, `{` or a backtick in the chat input SHALL insert its closing partner after the caret; typing the closing character over it SHALL step past it, and Backspace in an empty pair SHALL delete both. Quotes SHALL never be paired. With the setting off nothing SHALL be paired; when it cannot be read, pairing SHALL be on. A changed setting SHALL apply when the input next gets the focus.

#### Scenario: Typing [[ with pairing on
- **GIVEN** "Auto pair brackets" is on
- **WHEN** the user types `[[` in the empty input
- **THEN** the input holds `[[]]` with the caret between the brackets, and the note picker is open

#### Scenario: Pairing off
- **GIVEN** "Auto pair brackets" is off
- **WHEN** the user types `(` and `[[`
- **THEN** the input holds `([[` and the note picker is open
- **AND** picking a note inserts the link with its closing `]]`

#### Scenario: Quotes are not paired
- **GIVEN** "Auto pair brackets" is on
- **WHEN** the user types a double quote
- **THEN** the input holds only that quote

#### Scenario: Backspace in an empty pair
- **GIVEN** "Auto pair brackets" is on and the user typed `(`, so the input holds `()`
- **WHEN** the user presses Backspace
- **THEN** the input is empty

### Requirement: The note picker is logged without note names
The plugin SHALL log from `chat-session` at debug when a link is inserted from the note picker, with its kind (`note` or `heading`) only. It SHALL log at warn when the notes for the picker cannot be listed (the picker then shows nothing), at most once until the vault or "Allowed folders" change, and when "Auto pair brackets" cannot be read, at most once per chat view. No line SHALL contain the input's text, a note's name, path or label, or a heading. Typing in the picker SHALL NOT log.

#### Scenario: A pick at level debug
- **GIVEN** "Log level" is debug
- **WHEN** the user picks a heading in the note picker
- **THEN** the log has one `chat-session` debug line that a link was inserted, with kind `heading`
- **AND** the line holds no note name, path, label or heading

#### Scenario: The setting cannot be read
- **GIVEN** Obsidian gives no value for "Auto pair brackets"
- **WHEN** the user opens the chat
- **THEN** brackets are paired, and the log has one `chat-session` warn line saying the setting could not be read
