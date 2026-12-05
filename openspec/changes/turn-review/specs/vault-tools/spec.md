## ADDED Requirements

### Requirement: Each note the agent changed has one open review per conversation
An applied agent write SHALL open a review of its note in the conversation it ran in, or add to that conversation's open review of the note. A review SHALL span turns: later writes to the same note add to it until it is accepted or declined. A write in another conversation SHALL open that conversation's own review. Sending the next message SHALL NOT wait for any review.

#### Scenario: Two turns edit the same note
- **GIVEN** in one conversation the agent edited `Projects/Plan.md` in one turn
- **WHEN** the agent edits `Projects/Plan.md` again in the next turn
- **THEN** the conversation has one open review of `Projects/Plan.md`, holding both edits

#### Scenario: A write after a decline
- **GIVEN** the user declined the review of `Projects/Plan.md`
- **WHEN** the agent edits `Projects/Plan.md` again
- **THEN** a new review of `Projects/Plan.md` opens, starting from the note's text before that edit

#### Scenario: The next message is not blocked
- **GIVEN** the conversation has an open review
- **WHEN** the user sends a message
- **THEN** the message is sent and the review stays open

### Requirement: Accept closes a review and leaves the note as it is
Accepting a review SHALL close it and SHALL NOT change the note.

#### Scenario: Accept an edit
- **GIVEN** an open review of `Projects/Plan.md`
- **WHEN** the user accepts it
- **THEN** the review is closed and `Projects/Plan.md` keeps its current text

### Requirement: Decline reverts only the agent's changes the user did not touch
Declining a review of a note that existed before SHALL revert each change of the agent's writes in that review, newest first, on the note's text as it is at that moment, and SHALL keep every change the user made. Where the user edited a line the agent changed, the user's text SHALL stay. A line the user only added or removed next to a line the agent changed SHALL NOT keep the agent's change. A notice SHALL say the changes were declined and, when changes stayed, how many. The review SHALL close.

#### Scenario: The user edited another line
- **GIVEN** the agent changed "Status: draft" to "Status: final" in `Projects/Plan.md`, and the user then added a line "Owner: Kim" elsewhere in the note
- **WHEN** the user declines the review
- **THEN** the note holds "Status: draft" and still holds "Owner: Kim"

#### Scenario: The user added a line right below the agent's line
- **GIVEN** the agent changed "Status: draft" to "Status: final" in `Projects/Plan.md`, and the user then added a line "Owner: Kim" directly below it
- **WHEN** the user declines the review
- **THEN** the note holds "Status: draft" followed by "Owner: Kim", and the notice does not say that a change stayed

#### Scenario: The user edited the agent's line
- **GIVEN** the agent changed "Status: draft" to "Status: final", and the user then changed that line to "Status: final (checked)"
- **WHEN** the user declines the review
- **THEN** the line stays "Status: final (checked)", and the notice says one change stayed because the user had edited it

#### Scenario: A typed key during a decline
- **WHEN** the user declines a review while typing in the note
- **THEN** no typed character is lost

### Requirement: Decline of a note the agent created moves it to the trash
Declining a review that started with the agent creating the note SHALL move the note to the trash as Obsidian's "Deleted files" setting says, but only while the note holds exactly what the agent wrote. If the user edited it, the decline SHALL change nothing, SHALL show a notice that says so, and the review SHALL stay open.

#### Scenario: Decline a created note
- **GIVEN** the agent created `Projects/Ideas.md`
- **WHEN** the user declines its review
- **THEN** `Projects/Ideas.md` is in the trash and the review is closed

#### Scenario: Decline a created note the user edited
- **GIVEN** the agent created `Projects/Ideas.md`, and the user then typed in it
- **WHEN** the user declines its review
- **THEN** the note stays, a notice says it was not moved to the trash because the user edited it, and the review stays open

### Requirement: Decline does not depend on the scope or the note-changes setting
A decline SHALL NOT depend on "Allowed folders" or on "Agents can change notes". It only reverts the agent's own writes.

#### Scenario: The folder is no longer allowed
- **GIVEN** the agent edited `Projects/Plan.md`, and the user then set "Allowed folders" to `Journal` and turned "Agents can change notes" off
- **WHEN** the user declines the review of `Projects/Plan.md`
- **THEN** the agent's change is reverted

### Requirement: A review follows a renamed note and closes with a deleted one
When a note with an open review is renamed or moved, the review SHALL follow it to its new path. When the note is deleted, its open reviews SHALL close without a notice. A decline of a note that no longer exists SHALL change nothing, SHALL say so in a notice, and SHALL close the review.

#### Scenario: The note is renamed
- **GIVEN** an open review of `Projects/Plan.md`
- **WHEN** the user renames it to `Projects/Roadmap.md` and then declines the review
- **THEN** the agent's change is reverted in `Projects/Roadmap.md`

#### Scenario: The note is deleted
- **GIVEN** an open review of `Projects/Plan.md`
- **WHEN** the user deletes `Projects/Plan.md`
- **THEN** the conversation has no review of `Projects/Plan.md`

### Requirement: The command "Decline agent changes in this note"
The plugin SHALL offer the command "Decline agent changes in this note", without a default hotkey. It SHALL decline the open review of the note in the active editor, as the block's Decline does. When the note has open reviews in two conversations, it SHALL decline the one shown in the active chat view, else the one with the newest write. Without an active note or an open review, a notice SHALL say so.

#### Scenario: Decline from the command
- **GIVEN** the agent edited `Projects/Plan.md`, and `Projects/Plan.md` is the active note
- **WHEN** the user runs "Decline agent changes in this note"
- **THEN** the agent's change is reverted and its review is closed

#### Scenario: No open review
- **WHEN** the user runs the command on a note without an open review
- **THEN** a notice says the note has no agent changes to decline

### Requirement: A conversation's open reviews are accepted when the user leaves it
When the user switches a chat view to another conversation or starts a new conversation, and no other chat view still shows the conversation left, its open reviews SHALL be accepted. When the user deletes a conversation, its open reviews SHALL be accepted, also while another chat view shows it. Each time, a notice SHALL say how many notes were accepted.

#### Scenario: Switching conversations
- **GIVEN** the shown conversation has open reviews of two notes, and no other chat view shows it
- **WHEN** the user switches to another conversation
- **THEN** both reviews are accepted, and a notice says the agent's changes in 2 notes were accepted

#### Scenario: Another view still shows it
- **GIVEN** two chat views show the same conversation, which has an open review
- **WHEN** the user switches one of them to another conversation
- **THEN** the review stays open, and the other view still lists it

#### Scenario: Deleting a conversation another view shows
- **GIVEN** two chat views show the same conversation, which has an open review of `Projects/Plan.md`
- **WHEN** the user deletes that conversation
- **THEN** the review is accepted, `Projects/Plan.md` keeps its current text, and a notice says the agent's changes in "Plan" were accepted

### Requirement: Open reviews do not survive a restart
Open reviews SHALL last until Obsidian restarts or the plugin reloads, and then count as accepted. On the next start, when reviews were open at the end of the last run, a notice SHALL say how many were dropped and that their changes stay in the notes. Only that count SHALL be kept across the restart.

#### Scenario: Plugin reload with open reviews
- **GIVEN** three reviews are open
- **WHEN** the plugin reloads
- **THEN** a notice says that the agent's changes in 3 notes were kept because reviews end with a restart, and no review is open

### Requirement: The agent is told about a declined note with the next message
After a decline, the conversation's next user message SHALL tell the agent, as context the chat does not show, one line per declined note: its link from the vault root, that the user declined the changes, how many stayed for a partly kept note or that a created note is in the trash, and to read it again. No note text. Notes go once, in order; a refused decline sends none.

#### Scenario: Decline and ask
- **GIVEN** the user declined the review of `Animals/Sloths.md` in a conversation
- **WHEN** the user sends "What did you change in Sloths?" there
- **THEN** the agent gets, as context of that message, a line that the user declined its changes to `[[Animals/Sloths]]` and to read it again; the chat and the saved message show only the user's text
- **AND** the line does not contain `Animals/Sloths.md`

#### Scenario: Two declines in a row
- **GIVEN** the user declined `B.md`, then `A.md`, both in one conversation
- **WHEN** the user sends the next message there
- **THEN** the agent gets two lines, `B.md` first, and the message after that gets none

#### Scenario: A decline while a reply runs
- **GIVEN** a reply of the conversation is running
- **WHEN** the user declines a review of that conversation, and after the reply sends the next message
- **THEN** the line goes with that message, and the running reply got none

### Requirement: Reviews are logged without note content
Reviews SHALL be logged from `vault-tools`: at info when accepted or declined (path, number of changes, and what did it: button, all, command, leaving the conversation, restart), at info when a decline kept user-edited changes (path, count), at warn when a decline or trash is refused (path, reason), at error when it fails, with a notice. No log line SHALL contain note text.

#### Scenario: A decline that kept changes
- **WHEN** a decline from the block's button keeps 2 changes the user edited in `Projects/Plan.md`
- **THEN** the log has `vault-tools` info lines naming `Projects/Plan.md`, `button` and 2, and no text of the note

#### Scenario: A refused trash
- **WHEN** the decline of a created note is refused because the user edited it
- **THEN** the log has a `vault-tools` warn line naming the path and the reason

### Requirement: Review notices name the note by its label
Every review notice that names a note SHALL name it by its label as a link: while the note exists, a click opens it; once it no longer exists, the link SHALL show as unresolved, and a click SHALL NOT create the note but SHALL say that the note was not found. Whether the note exists SHALL be checked when the link is clicked.

#### Scenario: Decline an edit
- **WHEN** the user declines the review of `Projects/Plan.md`
- **THEN** a notice says the agent's changes in "Plan" were declined, with "Plan" as a link that opens the note

#### Scenario: Decline a created note
- **WHEN** the user declines the review of the created `Projects/Ideas.md`
- **THEN** a notice says "Ideas" was moved to the trash, with "Ideas" as a link in the unresolved look, and clicking it creates no note

## REMOVED Requirements

### Requirement: An applied agent write can be undone from its card
**Reason**: The per-write Undo only worked while the note held exactly the agent's text and forgot the note across writes. Decline per note (three-way, keeps the user's edits) replaces it (Christoph, 2026-12-05, drafts/agent-write-review.md). The card's line no longer offers Undo or shows "Undone".
**Migration**: Use Decline on the note in the Changed notes block above the chat input.

### Requirement: Undo does not depend on the scope or the note-changes setting
**Reason**: Undo is replaced by Decline.
**Migration**: "Decline does not depend on the scope or the note-changes setting" carries the rule over.

### Requirement: The command "Undo last agent edit" undoes the newest write
**Reason**: Christoph chose to replace the command (BRIEF thread, 2026-12-05 14:09Z, "1").
**Migration**: The command "Decline agent changes in this note" keeps the command id, so a hotkey set for the old command runs the new one.

### Requirement: Undo is refused when the note changed since the write
**Reason**: Decline does not refuse when the user typed in the note; it keeps the user's edits.
**Migration**: "Decline reverts only the agent's changes the user did not touch" and "Decline of a note the agent created moves it to the trash".

### Requirement: Undo lasts for the current Obsidian run
**Reason**: Undo is replaced by reviews, which also last for the current run.
**Migration**: "Open reviews do not survive a restart".

### Requirement: The agent is told about an undo with the next message
**Reason**: Undo notes went before the user's text; declined notes go as the turn's additional context, like the link reminder.
**Migration**: "The agent is told about a declined note with the next message".

### Requirement: Undo notes are sent once, in order, for applied undos only
**Reason**: Replaced together with the undo notes.
**Migration**: "The agent is told about a declined note with the next message" keeps once, in order, the running reply and the refused case.

### Requirement: Undo is logged without note content
**Reason**: Undo is replaced by Accept and Decline.
**Migration**: "Reviews are logged without note content".

### Requirement: Undo notices name the note by its label
**Reason**: Undo notices are replaced by review notices.
**Migration**: "Review notices name the note by its label".
