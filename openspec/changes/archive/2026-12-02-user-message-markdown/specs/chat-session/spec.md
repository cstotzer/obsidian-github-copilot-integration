## MODIFIED Requirements

### Requirement: Links to notes in the chat behave as in Obsidian
A note link in a chat message, from the user or the agent, SHALL look and act as in Obsidian's reading view: wikilinks, embeds, and Markdown links to a vault note. Links SHALL resolve from the vault root, live and reopened, whatever note is active. Cmd/Ctrl-click or a middle click SHALL open a new tab. With page preview on, hovering SHALL show the preview as in Obsidian's own views.

#### Scenario: Click a note link
- **GIVEN** a reply contains a link to the note "SQL Guide"
- **WHEN** the user clicks the link
- **THEN** the note "SQL Guide" opens in the current tab

#### Scenario: A link with an alias
- **GIVEN** a reply contains a link to the note "Projects/Plan" shown as "the plan"
- **THEN** the reply shows "the plan" as a link
- **AND** clicking it opens "Projects/Plan"

#### Scenario: A link to a heading or a block
- **GIVEN** a reply contains a link to the heading "Agenda" of the note "Meeting notes", and one to a block of that note
- **WHEN** the user clicks either link
- **THEN** "Meeting notes" opens at that heading or block

#### Scenario: An embedded note
- **GIVEN** a reply embeds the note "Plan"
- **WHEN** the user clicks the embed
- **THEN** the note "Plan" opens

#### Scenario: A Markdown link to a note in a reply
- **GIVEN** a reply contains a Markdown link to `Folder/My%20Note.md` and the vault has the note "Folder/My Note.md"
- **WHEN** the user clicks the link
- **THEN** "Folder/My Note.md" opens

#### Scenario: Open in a new tab
- **GIVEN** a message contains a link to a note
- **WHEN** the user clicks it with Cmd/Ctrl held, or with the middle mouse button
- **THEN** the note opens in a new tab

#### Scenario: Preview on hover
- **GIVEN** page preview is on and a message contains a link to a note
- **WHEN** the user hovers the link with Cmd/Ctrl held
- **THEN** the note's preview is shown

#### Scenario: A reopened conversation with another note active
- **GIVEN** a saved reply links "Plan", and the vault has both "Plan.md" and "Archive/Plan.md"
- **WHEN** the user reopens the conversation while a note in "Archive" is active and clicks the link
- **THEN** the same note opens as when the reply was first shown, resolved from the vault root and not from the active note

#### Scenario: An external link
- **GIVEN** a reply contains a link to `https://obsidian.md`
- **WHEN** the user clicks it
- **THEN** it behaves as an external link in Obsidian and opens no note

#### Scenario: A Markdown link to a note in the user's message
- **GIVEN** the vault has the note "Projects/Plan.md"
- **WHEN** the user sends "See [the plan](Projects/Plan.md)" and clicks "the plan"
- **THEN** "Projects/Plan.md" opens

## ADDED Requirements

### Requirement: The user's message is rendered as Markdown
The user's message SHALL be rendered as Obsidian Markdown with the same look as a reply's text: formatting, lists, code, tables, callouts, tags, note links and embeds. It SHALL be rendered once when shown, live and reopened. Links to notes that do not exist SHALL show as unresolved, as in a reply. When the message cannot be rendered, it SHALL show its text as typed, with its wikilinks as note links, and the chat SHALL keep working.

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

### Requirement: The user's message keeps the text as typed
Rendering SHALL NOT change the user's text: the saved conversation, the prompt sent to Copilot, prompt recall and the title of a new conversation SHALL use the text exactly as typed. The user's message SHALL offer Copy, which copies the text as typed. Queued messages SHALL still show their text as typed, without Markdown formatting.

#### Scenario: Recall a formatted prompt
- **GIVEN** the user sent "Use **bold** here"
- **WHEN** the user presses Up in the empty input
- **THEN** the input holds "Use **bold** here"

#### Scenario: Copy the user's message
- **GIVEN** the chat shows the user's message "Use **bold** here" rendered with "bold" in bold
- **WHEN** the user clicks Copy on that message
- **THEN** the clipboard holds "Use **bold** here"

#### Scenario: A queued message stays plain
- **GIVEN** a turn is running
- **WHEN** the user sends "Then **this**"
- **THEN** the queued block shows "Then **this**" as typed

## REMOVED Requirements

### Requirement: The user's message shows its wikilinks as links
**Reason**: The user's message is now rendered as Obsidian Markdown (Christoph, 2026-12-02); its wikilinks, aliases, missing notes and wikilinks in backticks are covered by "The user's message is rendered as Markdown", where an embed now shows the note instead of a link.
**Migration**: None needed; saved conversations keep their text and render the new way when shown.
