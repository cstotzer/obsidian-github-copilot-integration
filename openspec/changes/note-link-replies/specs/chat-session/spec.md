## ADDED Requirements

### Requirement: Vault paths in a reply show as note links
In a reply, its reasoning and todo items, the chat SHALL show an existing note's vault path as a link with its shortest unique label: a `.md` path in prose, a path without `.md` or spaces in prose, a code span holding only a note path, an absolute path inside the vault, each also with a heading or block. Case SHALL not matter when exactly one note matches. Code blocks, URLs, labelled Markdown links, embeds and bare names SHALL stay unchanged. The saved conversation SHALL keep the agent's text.

#### Scenario: A path in prose
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and no other note named "Pipapo"
- **WHEN** a reply says "see Tools/File Formats/Pipapo.md for details"
- **THEN** the reply shows "see Pipapo for details", with "Pipapo" a link to `Tools/File Formats/Pipapo`
- **AND** clicking it opens `Tools/File Formats/Pipapo.md`

#### Scenario: A path with spaces in prose
- **GIVEN** the vault has `Projects/My Plan.md`
- **WHEN** a reply says "I updated Projects/My Plan.md."
- **THEN** the reply shows "I updated My Plan." with "My Plan" a link to `Projects/My Plan`

#### Scenario: A path in backticks
- **GIVEN** the vault has `Projects/Plan.md` and `Archive/Plan.md`
- **WHEN** a reply says "see `Projects/Plan.md`" and "see `Archive/Plan`"
- **THEN** the reply shows "Projects/Plan" and "Archive/Plan" as links, not as code

#### Scenario: A path without `.md` in prose
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** a reply says "see Projects/Plan for details"
- **THEN** the reply shows "see Plan for details", with "Plan" a link to `Projects/Plan`

#### Scenario: A path with spaces and without `.md` in prose
- **GIVEN** the vault has `Projects/My Plan.md`
- **WHEN** a reply says "see Projects/My Plan for details"
- **THEN** the text stays as written, without a link

#### Scenario: A path to a heading or a block
- **GIVEN** the vault has `Projects/Plan.md` and no other note named "Plan"
- **WHEN** a reply says "see `Projects/Plan.md#Goals`" and "see Projects/Plan.md#^step1."
- **THEN** the reply shows "Plan > Goals" and "Plan > ^step1" as links
- **AND** clicking "Plan > Goals" opens `Projects/Plan.md` at the heading "Goals"

#### Scenario: A path in another case than the note
- **GIVEN** the vault has `Projects/Plan.md` and no other note whose path differs from it only by case
- **WHEN** a reply says "see projects/plan.md"
- **THEN** the reply shows "Plan" as a link to `Projects/Plan`

#### Scenario: A path that matches two notes without regard to case
- **GIVEN** on Linux the vault has `Notes/plan.md` and `notes/Plan.md`
- **WHEN** a reply says "see NOTES/PLAN.md"
- **THEN** the text stays as written, without a link

#### Scenario: An absolute path inside the vault on macOS or Linux
- **GIVEN** on macOS or Linux the vault folder is `/Users/me/Vault` and has `Projects/Plan.md`
- **WHEN** a reply says "see `/Users/me/Vault/Projects/Plan.md`"
- **THEN** the reply shows "Plan" as a link to `Projects/Plan`

#### Scenario: An absolute path on Windows
- **GIVEN** on Windows the vault folder is `C:\Users\me\Vault` and has `Projects/Plan.md`
- **WHEN** a reply says "see c:\users\me\vault\Projects\Plan.md"
- **THEN** the reply shows "Plan" as a link to `Projects/Plan`

#### Scenario: A path outside the vault on macOS or Linux
- **GIVEN** on macOS or Linux the vault folder is `/Users/me/Vault`
- **WHEN** a reply says "see `/etc/hosts.md`"
- **THEN** the text stays as written

#### Scenario: A code block
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** a reply has a fenced code block holding `Projects/Plan.md`
- **THEN** the code block shows `Projects/Plan.md` unchanged

#### Scenario: Text that is left alone
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** a reply holds `https://example.com/Projects/Plan.md`, `[the plan](Projects/Plan.md)`, `![[Projects/Plan]]`, "see Plan" and the code span `cat Projects/Plan.md`
- **THEN** each shows as it would without this rule

#### Scenario: A path inside a table
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** a reply has a table with a cell holding `Projects/Plan.md`
- **THEN** the cell shows "Plan" as a link and the table keeps its columns

#### Scenario: While the reply streams
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** a reply streams "see Projects/Plan.md", then ".bak is the old one"
- **THEN** no part of "Projects/Plan.md.bak" is ever shown as a link
- **AND** when a reply streams "see Projects/Plan.md", then " now", "Plan" shows as a link once " now" has arrived

#### Scenario: Reasoning and todo items
- **GIVEN** the vault has `Projects/Plan.md`
- **WHEN** the reasoning text says "read Projects/Plan.md first" and a todo item is "Update `Projects/Plan.md`"
- **THEN** the expanded reasoning and the todo item show "Plan" as a link, and the rest stays plain text

#### Scenario: The saved conversation keeps the agent's text
- **GIVEN** a reply said "see `Projects/Plan.md`" and showed "Plan" as a link
- **WHEN** the conversation is saved and reopened
- **THEN** the saved reply holds "see `Projects/Plan.md`"
- **AND** the reopened reply shows "Plan" as a link

#### Scenario: The converter fails
- **WHEN** converting a reply's paths fails
- **THEN** the reply shows the agent's text unchanged and a warning is logged without the text

### Requirement: Paths to missing notes in a reply show as unresolved links
In a reply, its expanded reasoning and the todo list, the chat SHALL show a `.md` path inside the vault to a note that does not exist as an unresolved link named by its shortest unique label, without `.md`, when the path is a code span's only content or stands in prose without spaces.

#### Scenario: A path to a note that does not exist
- **GIVEN** the vault has no `Ideas/New.md` and no `Ideas/Other idea.md`
- **WHEN** a reply says "see Ideas/New.md" and "see `Ideas/Other idea.md`"
- **THEN** the reply shows "New" and "Other idea" as unresolved links, without `.md`
- **AND** each looks and acts as an unresolved note link the agent wrote

#### Scenario: A path to a missing note in reasoning or a todo item
- **GIVEN** the vault has no `Ideas/New.md`
- **WHEN** a todo item is "Write `Ideas/New.md`" and the user clicks "New"
- **THEN** "New" shows as an unresolved link, a notice says the note was not found, and no note is created

## MODIFIED Requirements

### Requirement: Links to notes in the chat behave as in Obsidian
A note link in a chat message, from the user or the agent, SHALL look and act as in Obsidian's reading view: wikilinks, embeds, and Markdown links to a vault note. Links SHALL resolve from the vault root, live and reopened, whatever note is active. Cmd/Ctrl-click or a middle click SHALL open a new tab. With page preview on, hovering SHALL show the preview as in Obsidian's own views. An agent's link to an existing note, unlabelled or labelled with its path, SHALL show its shortest unique label.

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

#### Scenario: An agent's full-folder link without a label
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and `Archive/Pipapo.md`
- **WHEN** a reply contains `[[Tools/File Formats/Pipapo]]` and `[[Archive/Pipapo]]`
- **THEN** the reply shows "File Formats/Pipapo" and "Archive/Pipapo", each a link to its own note

#### Scenario: An agent's link to a heading without a label
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and no other note named "Pipapo"
- **WHEN** a reply contains `[[Tools/File Formats/Pipapo#Goals]]`
- **THEN** the reply shows "Pipapo > Goals" as a link that opens the note at "Goals"

#### Scenario: An agent's link with its own label, or to a note that does not exist
- **GIVEN** the vault has `Projects/Plan.md` and no note "Ideas"
- **WHEN** a reply contains `[[Projects/Plan|the plan]]` and `[[Ideas]]`
- **THEN** the reply shows "the plan" and "Ideas" as before

#### Scenario: An agent's link without a label in a table
- **GIVEN** the vault has `Tools/File Formats/Pipapo.md` and no other note named "Pipapo"
- **WHEN** a reply has a table with a cell holding `[[Tools/File Formats/Pipapo]]`
- **THEN** the cell shows "Pipapo" as a link and the table keeps its columns

#### Scenario: A Markdown link labelled with its own path
- **GIVEN** the vault has `Projects/Plan.md` and no other note named "Plan"
- **WHEN** a reply contains `[Projects/Plan.md](Projects/Plan.md)` and `[the plan](Projects/Plan.md)`
- **THEN** the reply shows "Plan" for the first and "the plan" for the second, each a link that opens `Projects/Plan.md`
