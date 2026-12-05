# 0036. Agent note writes are reviewed per note, after they are written

- Status: Proposed (turn-review, 2026-12-05; Christoph accepts or changes it at gate P)
- Amends: [0034](0034-the-agent-sees-notes-only-as-full-folder-links.md) point 5 (the prompt hook carries per-turn context)
- Related: [0022](0022-plugin-tools-and-writes-against-an-approved-plan.md) (stands unchanged; see Consequences)
- Date: 2026-12-05
- Capabilities: vault-tools, chat-controls, chat-session; constrains tool-permissions (`write-without-card`) and the editor highlights (`change-highlights`)

## Context

Every applied agent write has its own Undo on its approval card's line (vault-undo). That Undo restores the text from before the write only while the note still holds exactly what the agent wrote. One keystroke in the note makes it refuse, and it has no view of a note across several writes or turns.

A user who works on notes together with the agent wants to look at the agent's changes in the note, keep what is good, drop the rest, and keep their own edits. Christoph accepted the plan in `drafts/agent-write-review.md` (PM repo) on 2026-12-05 ("Ok" to the plan and to questions A to C, all as recommended). The plan has three changes:

- `turn-review` (this ADR) adds the review;
- `write-without-card` drops the per-call approval card for writes;
- `change-highlights` marks the review's changes in the editor.

## Decision

1. **A review per note per conversation, after the write.** Each applied agent write opens a review of its note in the conversation it ran in, or adds to that conversation's open review of the note. A review spans turns and never blocks the next message. It keeps the note's text before its first write (or "created") and every write as a part (text before and after, tool call id, turn). Reviews live in memory.
2. **Accept and Decline per note, not per write.**
   - Accept closes the review and leaves the note as it is.
   - Decline reverts the review's writes newest first, each one a three-way merge onto the note's current text. Where the user edited a line the agent changed, the user's text stays. A line the user only added or removed next to the agent's change does not keep it.
   - Declining a created note moves it to the trash, and only while it holds exactly what the agent wrote. Otherwise the decline is refused.
   - Decline does not depend on "Allowed folders" or "Agents can change notes".
3. **The review set is the place to say no after a write.** The card's per-write Undo and the command "Undo last agent edit" go. The command "Decline agent changes in this note" replaces the command and keeps its id. The journal stays as the record of applied writes.
4. **Leaving a conversation accepts its open reviews.** Switching and a new conversation accept once no other chat view still shows the conversation; deleting it always accepts. A restart or a plugin reload drops reviews, and they count as accepted. Only the count survives the restart, so the next start can say so.
5. **The agent hears about declines through the prompt hook.** This amends ADR 0034 point 5. The `onUserPromptSubmitted` hook of a chat root prompt now adds the fixed link reminder and, when there is one, a per-turn block of declined notes. The core gives the block for each turn. The user's text, the transcript and the CLI's rewind points stay as typed. The block names notes by their links (ADR 0034 point 1) and holds no note text.
6. **Each part is keyed by its turn**, so a later change (`rewind-note-edits`) can decline exactly one turn's part with the same merge.

## Alternatives considered

- **Keep Undo per write and make it three-way.** It still forgets the note across writes, and it leaves the user with one button per passage. Christoph chose one review per note.
- **A review per turn, on the turn's reply.** It does not follow a note across turns, and the user would have to find the turn that last changed a note. Christoph chose the block above the input (draft, question A).
- **`@codemirror/merge`'s `unifiedMergeView` in the note.** It accepts and rejects per chunk, but its look is too strong (deleted-text blocks, backgrounds) and it is untested over Live Preview. It can be revisited for per-chunk Accept and Decline.
- **CriticMarkup in the note.** It changes the note's text (research 2026-12-02).
- **Persisting reviews across restarts.** That is a later change. The count is enough to tell the user.
- **The declined notes before the user's text,** as the undo notes did. The CLI would store them as the user's message, in the transcript of the resumed history and in the rewind points. The hook keeps them out (ADR 0034's reason for the reminder).

## Consequences

- **ADR 0022 stands unchanged.** It says nothing about undo; the per-write Undo, `undoLast` and the undo notes before the prompt were decided in vault-undo's design.md (Decisions 2 to 7), which this ADR replaces. Plugin tools, prepare before the card and writes against the approved plan stay until `write-without-card` amends ADR 0022.
- **ADR 0034:** point 1's "undo notes" become the declined-notes lines (same rule: notes by their link); point 4's "the undo journal … keep paths" still holds, as the journal stays; point 5 is amended by Decision 5 above.
- **`write-without-card` removes the approval card for writes.** The review then becomes the only place to say no, which is why a review must work without a card. It binds tool calls to the conversation on `tool-start`, not only on the card's `permission-request`.
- **`change-highlights` reads the review's parts** for the editor marks. Accept and Decline clear them.
- **ADR 0014's rule** that every button that discards something asks first applies to Decline all (it can revert several notes and trash created ones). The rule has an exception: Decline of one note does not ask, because it keeps the user's own edits and the user sees the note it names. Christoph accepted this at gate P on 2026-12-05.
- **`SessionOptions.linkReminder` becomes the fixed part of the hook's context**, and `promptContext` the per-turn part. A further per-turn need extends `promptContext`, not the hook. After every CLI or SDK update, `tests-integration/note-links.test.cjs` also checks that a per-turn block reaches the model and stays out of `user.message` and the rewind points.
- **A review does not survive a restart.** The known gap "Undo lasts only for the current Obsidian run" stays, reworded for reviews.
