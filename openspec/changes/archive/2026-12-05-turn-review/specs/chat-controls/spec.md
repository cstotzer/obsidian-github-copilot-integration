## ADDED Requirements

### Requirement: The chat lists the conversation's changed notes above the input
While the shown conversation has open reviews, the chat view SHALL show a "Changed notes" block above the input: one row per note, by its label as a link, with Accept and Decline (warning style), and Accept all and Decline all for the whole list. The block SHALL be hidden when there is no open review, and SHALL update in every view that shows the conversation.

#### Scenario: Two notes changed
- **GIVEN** the agent edited `Projects/Plan.md` and created `Projects/Ideas.md` in the shown conversation
- **THEN** the block lists "Plan" and "Ideas", each with Accept and Decline, and offers Accept all and Decline all

#### Scenario: Nothing changed
- **WHEN** the shown conversation has no open review
- **THEN** no Changed notes block is shown

#### Scenario: Two views of one conversation
- **GIVEN** two chat views show the same conversation, which lists "Plan"
- **WHEN** the user accepts "Plan" in one view
- **THEN** neither view lists "Plan"

### Requirement: Accept and Decline in the block act on one note
Accept on a row SHALL accept that note's review, and Decline SHALL decline it, without a dialog. The row SHALL leave the block once its review is closed; a refused decline SHALL leave the row.

#### Scenario: Accept one note
- **GIVEN** the block lists "Plan" and "Ideas"
- **WHEN** the user clicks Accept on "Plan"
- **THEN** the block lists only "Ideas", and `Projects/Plan.md` is unchanged

#### Scenario: Decline one note
- **GIVEN** the block lists "Plan"
- **WHEN** the user clicks Decline on "Plan"
- **THEN** the agent's changes in `Projects/Plan.md` are reverted without a dialog, and "Plan" leaves the block

### Requirement: Accept all and Decline all act on every listed note
Accept all SHALL accept every open review of the conversation without a dialog. Decline all SHALL first ask in a dialog that says how many notes it reverts and that notes the agent created go to the trash, with Cancel and a warning-style confirm button; on confirm it SHALL decline each review, and one notice SHALL sum up the outcome.

#### Scenario: Decline all
- **GIVEN** the block lists three notes
- **WHEN** the user clicks Decline all and confirms
- **THEN** each review is declined, the block is hidden unless a decline was refused, and one notice sums up

#### Scenario: Cancel Decline all
- **WHEN** the user clicks Decline all and then Cancel
- **THEN** nothing changes

### Requirement: A note in the block opens at its first change
Clicking a note in the Changed notes block SHALL open it, also when it is not open in an editor, scrolled to the first line the agent changed in its current text; a note the agent created SHALL open at the top. Modifier clicks SHALL open it as Obsidian's links do. A click SHALL NOT create a note that no longer exists.

#### Scenario: A note that is not open
- **GIVEN** the agent changed line 120 of `Projects/Plan.md`, which no editor shows
- **WHEN** the user clicks "Plan" in the block
- **THEN** `Projects/Plan.md` opens with line 120 in view

## MODIFIED Requirements

### Requirement: Edit asks before it removes messages
Edit SHALL first ask in a dialog that says how many messages after the edited one are removed with it, that Copilot forgets them and that this cannot be undone, with Cancel and a warning-style confirm button. It SHALL ask every time. When the input holds text, the dialog SHALL say that the text will be replaced. It SHALL say that the agent's note edits from those turns stay in the notes and in Changed notes. Cancel SHALL change nothing.

#### Scenario: Edit the middle message of three
- **GIVEN** a conversation with three turns
- **WHEN** the user clicks Edit on the second user message
- **THEN** a dialog says that this message and the 3 messages after it are removed and that Copilot forgets them
- **AND** its confirm button uses the warning style

#### Scenario: A draft in the input
- **GIVEN** the input holds unsent text
- **WHEN** the user clicks Edit on a message
- **THEN** the dialog also says that the text in the input will be replaced

#### Scenario: Cancel
- **GIVEN** the edit dialog is open
- **WHEN** the user clicks Cancel or presses Escape
- **THEN** the conversation, the input and Copilot's session are unchanged
