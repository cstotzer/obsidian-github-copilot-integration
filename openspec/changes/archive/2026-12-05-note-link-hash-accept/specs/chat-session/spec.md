# Spec Delta: chat-session

## MODIFIED Requirements

### Requirement: A heading of the note can be linked
When the text after `[[` holds a `#`, the note picker SHALL list, bounded and fuzzily matched, the headings of the note named before it, in order, if the vault tools may read it. A `#` typed at the name's end while notes are listed, or about to be, SHALL first make it the highlighted note's full path. A pick SHALL insert `[[Folder/Note#Heading|Label > Heading]]`, caret after `]]`. No note, no headings or `#^` SHALL open no list. Headings holding `[ ] | # ^`, and aliases, SHALL NOT be offered.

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
- **THEN** the input holds `[[Inbox#`, no list opens, and Enter sends the message as before

#### Scenario: # accepts the highlighted note
- **GIVEN** `Projects/Alpha/Plan.md` has the headings "Goals" and "Risks", it is the only note named "Plan", and "Auto pair brackets" is on
- **WHEN** the user types "[[pla", so the picker lists "Plan" highlighted and the input holds `[[pla]]`, and then types "#"
- **THEN** the input holds `[[Projects/Alpha/Plan#]]` with the caret after `#`, and the picker lists "Goals" and "Risks"
- **AND** picking "Risks" gives `[[Projects/Alpha/Plan#Risks|Plan > Risks]]`

#### Scenario: # typed before the list appears
- **GIVEN** `Projects/Alpha/Plan.md` has the headings "Goals" and "Risks", it is the first note ranked for "plan", and "Auto pair brackets" is off
- **WHEN** the user types "[[plan#" so fast that the picker has not yet listed notes for "plan" when "#" comes
- **THEN** the input holds `[[Projects/Alpha/Plan#` with the caret after `#`, and the picker lists "Goals" and "Risks"

#### Scenario: A moved highlight wins over the typed name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`, "Auto pair brackets" is off, and "[[plan" would resolve to `Work/Plan`
- **WHEN** the user types "[[plan", moves the highlight to "Home/Plan" and types "#"
- **THEN** the input holds `[[Home/Plan#` and the picker lists the headings of `Home/Plan`

#### Scenario: # after a note without headings
- **GIVEN** `Inbox.md` has no headings and "Auto pair brackets" is off
- **WHEN** the user types "[[inb", so the picker lists "Inbox" highlighted, and then types "#"
- **THEN** the input holds `[[Inbox#`, no list opens, and Backspace removes the `#`

#### Scenario: No notes listed keeps # as text
- **GIVEN** no note matches "zzq" and "Auto pair brackets" is off
- **WHEN** the user types "[[zzq#"
- **THEN** the input holds `[[zzq#` and no list opens

#### Scenario: # after an empty query is typed
- **GIVEN** "Auto pair brackets" is off
- **WHEN** the user types "[[#"
- **THEN** the input holds `[[#` and no note is chosen

#### Scenario: # in the middle of the name or in the label is typed
- **GIVEN** the input holds `[[plan]]`
- **WHEN** the user puts the caret between "pl" and "an" and types "#"
- **THEN** the input holds `[[pl#an]]`
- **AND** with the input holding `[[Projects/Alpha/Plan|Plan]]` and the caret after the label's "Pl", typing "#" gives `[[Projects/Alpha/Plan|Pl#an]]`

#### Scenario: Undo the # accept
- **GIVEN** "Auto pair brackets" is on and the user typed "[[pla" and then "#", so the input holds `[[Projects/Alpha/Plan#]]`
- **WHEN** the user presses Undo
- **THEN** the input holds `[[pla]]` with the caret before `]]`

#### Scenario: A composition does not accept a note
- **GIVEN** the picker lists notes for "[[pla" and the user is composing with an input method
- **WHEN** the composition produces "#"
- **THEN** the input holds `[[pla#` as composed and no note is accepted
