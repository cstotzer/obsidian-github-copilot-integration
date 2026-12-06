## ADDED Requirements

### Requirement: The chat input shows note links by their label
Each complete wikilink in the chat input, wherever its text came from, SHALL be shown as a note link that reads only its label: the text after `|`; else the note's name without its folder; with a heading, "Name > Heading"; never `.md`. A link SHALL NOT form while the caret is inside it. A link in a code span and an embed SHALL stay text. The text SHALL stay as typed for send, queue, Copy and Cut. Links SHALL open, open in a new tab and preview as other chat note links.

#### Scenario: A picked link shows its label
- **GIVEN** the vault has `Projects/Alpha/Plan.md` and no other note named "Plan"
- **WHEN** the user picks "Plan" in the note picker
- **THEN** the input shows the link "Plan" while its text holds `[[Projects/Alpha/Plan|Plan]]`

#### Scenario: A hand-typed link shows once it is complete
- **GIVEN** "Auto pair brackets" is on and the vault has `Inbox.md`
- **WHEN** the user types "[[Inbox", so the input holds `[[Inbox]]` with the caret before `]]`
- **THEN** the input shows `[[Inbox]]` as text, and the note picker is open
- **AND** when the user types "]]", which steps over the paired brackets, the input shows the link "Inbox"

#### Scenario: A hand-typed link without pairing
- **GIVEN** "Auto pair brackets" is off and the vault has `Inbox.md`
- **WHEN** the user types "[[Inbox]]"
- **THEN** the input shows the link "Inbox" after the last `]`

#### Scenario: A link without a label shows the note's name
- **WHEN** the input holds `see [[Projects/Alpha/Plan]]` with the caret at the end
- **THEN** the input shows "see Plan" with "Plan" as a link

#### Scenario: A heading link
- **WHEN** the user picks the heading "Goals" of `Projects/Alpha/Plan.md`
- **THEN** the input holds `[[Projects/Alpha/Plan#Goals|Plan > Goals]]` and shows the link "Plan > Goals"

#### Scenario: A link to a missing note
- **GIVEN** the vault has no note "Ideas"
- **WHEN** the input holds `[[Ideas]]` with the caret at the end
- **THEN** the input shows the link "Ideas" in the unresolved look

#### Scenario: A link to a note outside Allowed folders
- **GIVEN** "Allowed folders" is `Projects` and the vault has `Private/Plan.md`
- **WHEN** the input holds `[[Private/Plan|Plan]]` with the caret at the end
- **THEN** the input shows the link "Plan" in the unresolved look

#### Scenario: A link in inline code stays text
- **WHEN** the input holds "use `[[Plan]]` literally" with the caret at the end
- **THEN** the input shows "use `[[Plan]]` literally" as text, without a link

#### Scenario: An embed stays text
- **WHEN** the input holds `![[Plan]]` with the caret at the end
- **THEN** the input shows `![[Plan]]` as text

#### Scenario: A recalled prompt shows its links
- **GIVEN** the user sent "Summarize [[Projects/Alpha/Plan|Plan]]"
- **WHEN** the user presses Up in the empty input
- **THEN** the input shows "Summarize Plan" with "Plan" as a link
- **AND** the same holds for a message taken back from the queue with Up or Edit, and for a sent message put back by Edit

#### Scenario: Copy and Cut give the text as typed
- **GIVEN** the input shows "Read Plan" and holds "Read [[Projects/Alpha/Plan|Plan]]"
- **WHEN** the user selects all, copies, and pastes into a note
- **THEN** the note receives "Read [[Projects/Alpha/Plan|Plan]]"
- **AND** Cut gives the same text and leaves the input empty

#### Scenario: Click a link in the input
- **GIVEN** the input shows the link "Plan" to `Projects/Alpha/Plan.md`
- **WHEN** the user clicks it
- **THEN** `Projects/Alpha/Plan.md` opens in the current tab and the input keeps its text
- **AND** a click with Cmd/Ctrl held, or with the middle mouse button, opens it in a new tab

#### Scenario: Preview a link in the input
- **GIVEN** page preview is on and the input shows the link "Plan"
- **WHEN** the user hovers it with Cmd/Ctrl held
- **THEN** the note's preview is shown

#### Scenario: Click a link to a missing note in the input
- **GIVEN** the input shows the unresolved link "Ideas" for `[[Ideas]]`
- **WHEN** the user clicks it
- **THEN** a notice says the note was not found and no note is created

### Requirement: A note link in the chat input is edited as one unit
A note link shown in the chat input SHALL behave as one character while editing: the arrow keys, with or without Shift or word modifiers, SHALL move over it in one step, and neither the caret nor either end of a selection SHALL stop inside it. Backspace right after it and Delete right before it SHALL remove the whole link, and one Undo SHALL bring it back. Its text SHALL never be shown raw while it stays a link.

#### Scenario: The caret skips the link
- **GIVEN** the input shows "Read Plan now" holding "Read [[Projects/Alpha/Plan|Plan]] now", with the caret after "Read "
- **WHEN** the user presses Right
- **THEN** the caret is after the link, before " now"
- **AND** Left brings it back before the link

#### Scenario: Backspace removes the whole link
- **GIVEN** the input holds "Read [[Projects/Alpha/Plan|Plan]]" with the caret at the end
- **WHEN** the user presses Backspace
- **THEN** the input holds "Read "
- **AND** one Undo brings back "Read [[Projects/Alpha/Plan|Plan]]", shown as "Read Plan"

#### Scenario: Delete removes the whole link
- **GIVEN** the input holds "[[Inbox]] first" with the caret at the start
- **WHEN** the user presses Delete
- **THEN** the input holds " first"

#### Scenario: Two links side by side
- **GIVEN** the input holds `[[A]][[B]]` with the caret at the end
- **WHEN** the user presses Backspace
- **THEN** the input holds `[[A]]` and shows the link "A"

#### Scenario: A selection covers whole links
- **GIVEN** the input holds "Read [[Projects/Alpha/Plan|Plan]] now"
- **WHEN** the user extends a selection with Shift+Left from the end, or drags the mouse across part of the link
- **THEN** the selection ends before or after the link, never inside it
- **AND** typing over the selection replaces the whole link

#### Scenario: Up and Down still decide on text lines
- **GIVEN** the input holds "Read [[Projects/Alpha/Plan|Plan]]" on one line and earlier prompts exist
- **WHEN** the user presses Up with the caret after the link
- **THEN** the previous prompt is recalled, as on any first line

#### Scenario: A composition next to a link
- **GIVEN** the input shows the link "Plan" with the caret right after it
- **WHEN** the user composes "日本" with an input method
- **THEN** the input holds `[[Projects/Alpha/Plan|Plan]]日本`, the link still shows as "Plan", and the caret is after the composed text

## MODIFIED Requirements

### Requirement: Picking a note inserts its canonical link
Picking a note in the note picker with Enter, Tab or a click SHALL replace the typed link, including a `]]` already after the caret, with `[[Folder/Note|Label]]`: the note's full path without `.md` and its shortest unique label, caret after `]]`. The input SHALL show the inserted link by its label as a note link, and the message SHALL be sent with the text as typed. One Undo SHALL revert a pick.

#### Scenario: Pick a note
- **GIVEN** the vault has `Projects/Alpha/Plan.md` and no other note named "Plan", and "Auto pair brackets" is on
- **WHEN** the user types "Read [[pla", so the input holds "Read [[pla]]", and presses Enter
- **THEN** the input holds "Read [[Projects/Alpha/Plan|Plan]]" with the caret after `]]`, no extra `]]`, and nothing is sent
- **AND** the input shows "Read Plan" with "Plan" as a link; the folder, `[[`, `|` and `]]` are not visible

#### Scenario: Pick one of two notes with the same name
- **GIVEN** the vault has `Work/Plan.md` and `Home/Plan.md`, and "Auto pair brackets" is off
- **WHEN** the user types "[[plan" and picks "Home/Plan"
- **THEN** the input holds `[[Home/Plan|Home/Plan]]` and shows the link "Home/Plan"

#### Scenario: Tab picks too
- **GIVEN** "Auto pair brackets" is on and the user typed "[[pla", so the input holds `[[pla]]`
- **WHEN** the picker is open with "Plan" selected and the user presses Tab
- **THEN** the input holds `[[Projects/Alpha/Plan|Plan]]` and the focus stays in the input

#### Scenario: An auto-paired ]] is replaced
- **GIVEN** the input holds `[[pla]]` with the caret before `]]`
- **WHEN** the user picks "Plan"
- **THEN** the input holds `[[Projects/Alpha/Plan|Plan]]` with the caret at the end, and no extra `]]`

#### Scenario: The link is sent as typed
- **GIVEN** the input shows "Summarize Plan" and holds "Summarize [[Projects/Alpha/Plan|Plan]]" from a pick
- **WHEN** the user presses Enter
- **THEN** the message is sent with the text "Summarize [[Projects/Alpha/Plan|Plan]]"
- **AND** the sent message shows "Summarize Plan" with "Plan" as a link to `Projects/Alpha/Plan`
- **AND** Up in the empty input brings back "Summarize [[Projects/Alpha/Plan|Plan]]", shown as "Summarize Plan" with "Plan" as a link

#### Scenario: Undo a pick
- **GIVEN** "Auto pair brackets" is on, the user typed "[[pla", so the input held "[[pla]]", and picked "Plan"
- **WHEN** the user presses Undo
- **THEN** the input holds "[[pla]]" again with the caret before `]]`, shown as text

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
- **GIVEN** the vault has `Concepts/Data Management/Data Governance.md` and `Guides/Data Governance Guide.md`
- **WHEN** the user types "[[data gov"
- **THEN** the picker lists "Data Governance" before "Data Governance Guide"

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
- **GIVEN** "Auto pair brackets" is on and the user is still typing a link: they typed `[[Projects/Alpha/Plan|`, so the input holds `[[Projects/Alpha/Plan|]]` with the caret before `]]`
- **WHEN** the user types "Plan" after the `|`
- **THEN** no picker opens

### Requirement: A heading of the note can be linked
When the text after `[[` holds a `#`, the note picker SHALL list, bounded and fuzzily matched, the headings of the note named before it, in order, if the vault tools may read it. A `#` typed at the name's end while notes are listed, or about to be, SHALL first make it the highlighted note's full path. A pick SHALL insert `[[Folder/Note#Heading|Label > Heading]]`, caret after `]]`. No note, no headings or `#^` SHALL open no list. Headings holding `[ ] | # ^`, and aliases, SHALL NOT be offered.

#### Scenario: Link a heading
- **GIVEN** `Projects/Alpha/Plan.md` has the headings "Goals" and "Risks", and "Auto pair brackets" is on
- **WHEN** the user types "[[Projects/Alpha/Plan#ri", so the input holds `[[Projects/Alpha/Plan#ri]]`, and presses Enter
- **THEN** the input holds `[[Projects/Alpha/Plan#Risks|Plan > Risks]]`

#### Scenario: Headings after an inserted link
- **GIVEN** "Auto pair brackets" is on and the input shows the picked link "Plan", holding `[[Projects/Alpha/Plan|Plan]]`
- **WHEN** the user presses Backspace, types "[[pla", then "#", and picks "Goals"
- **THEN** the input holds `[[Projects/Alpha/Plan#Goals|Plan > Goals]]` and shows "Plan > Goals" as a link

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
- **GIVEN** the user is still typing a link: the input holds `[[plan]]` with the caret between "pl" and "an"
- **WHEN** the user types "#"
- **THEN** the input holds `[[pl#an]]`
- **AND** while the user is still typing a link, with the input holding `[[Projects/Alpha/Plan|Plan]]` and the caret after the label's "Pl", typing "#" gives `[[Projects/Alpha/Plan|Pl#an]]`

#### Scenario: Undo the # accept
- **GIVEN** "Auto pair brackets" is on and the user typed "[[pla" and then "#", so the input holds `[[Projects/Alpha/Plan#]]`
- **WHEN** the user presses Undo
- **THEN** the input holds `[[pla]]` with the caret before `]]`

#### Scenario: A composition does not accept a note
- **GIVEN** the picker lists notes for "[[pla" and the user is composing with an input method
- **WHEN** the composition produces "#"
- **THEN** the input holds `[[pla#` as composed and no note is accepted

### Requirement: The user's message is rendered as Markdown
The user's message SHALL be rendered as Obsidian Markdown with the same look as a reply's text: formatting, lists, code, tables, callouts, tags, note links and embeds. It SHALL be rendered once when shown, live and reopened. Links to missing notes, and to notes outside "Allowed folders", SHALL show as unresolved, as in the chat input. When the message cannot be rendered, it SHALL show its text as typed, with its wikilinks as note links, and the chat SHALL keep working.

#### Scenario: Formatting in the user's message
- **WHEN** the user sends "Compare **this** with:" followed by a list of two items
- **THEN** the message shows "this" in bold and the two items as a list, without the asterisks and dashes

#### Scenario: A code block in the user's message
- **WHEN** the user sends a message with a fenced code block in SQL
- **THEN** the message shows the code as a code block, highlighted as in a note

#### Scenario: A callout in the user's message
- **WHEN** the user sends "> [!note] Context" followed by a line of text
- **THEN** the message shows a note callout titled "Context" holding the text

#### Scenario: A wikilink in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "See [[Plan]]"
- **THEN** the message shows "Plan" as a link to the note "Plan"

#### Scenario: An alias in the user's message
- **WHEN** the user sends "Read [[Projects/Plan|the plan]]" and the vault has "Projects/Plan.md"
- **THEN** the message shows "the plan" as a link to "Projects/Plan"

#### Scenario: A link to a missing note in the user's message
- **GIVEN** the vault has no note "Ideas"
- **WHEN** the user sends "Maybe [[Ideas]]"
- **THEN** "Ideas" shows as an unresolved link, as in a reply

#### Scenario: A link to a note outside Allowed folders in the user's message
- **GIVEN** "Allowed folders" is `Projects` and the vault has `Private/Plan.md`
- **WHEN** the user sends "Read [[Private/Plan|Plan]]"
- **THEN** "Plan" shows as an unresolved link, as it did in the chat input
- **AND** clicking it opens `Private/Plan.md` and creates no note

#### Scenario: A wikilink in backticks
- **WHEN** the user sends "Type `[[Plan]]` to link"
- **THEN** "[[Plan]]" shows as inline code and is not a link

#### Scenario: An embed in the user's message
- **GIVEN** the vault has the note "Plan"
- **WHEN** the user sends "![[Plan]]"
- **THEN** the message shows the note "Plan" embedded, as a reply would

#### Scenario: A long message with embeds
- **GIVEN** the chat shows the end of the conversation
- **WHEN** the user sends a message of 45 lines with an image embed and a note embed
- **THEN** once the embeds have loaded and the reply is shown, the chat still shows the end of the conversation

#### Scenario: The message cannot be rendered
- **WHEN** rendering the user's message as Markdown fails
- **THEN** the message shows its text as typed, with its wikilinks as note links
- **AND** the log has a `chat-session` warning that names the message but holds none of its text
