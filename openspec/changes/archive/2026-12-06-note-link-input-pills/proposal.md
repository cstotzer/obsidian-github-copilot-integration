# Proposal: note-link-input-pills

## Why

After a pick from the `[[` note picker, the chat input shows the raw `[[Projects/Alpha/Plan|Plan]]`, so the folder path the rest of the chat hides is back in front of the user while they type. Everywhere else in the chat a note is a clickable link that reads only its label (ADR 0032). The input should do the same, while the text stays exactly as typed: it is what Copy gives and what the agent gets (ADR 0034).

**About the name.** The change keeps the name the known-gaps register gives it. Christoph decided in the BRIEF thread (2026-12-06, 08:35Z: "Why a pill here an not simply a link - that would be more natural") that the label is drawn as an ordinary note link, not a pill or chip. Every artifact of this change says "link".

## What Changes

- **Every complete wikilink in the chat input is drawn as a note link** that reads only its label: the text after `|`; without `|`, the note's name without its folder; with a heading, "Name > Heading". Never `.md`, `[[`, `|` or `]]`. This holds wherever the text came from: a pick, typing, paste, Up (recall), Up or Edit on a queued message, and Edit of a sent message.
- **The text stays as typed.** Nothing is stored beside it. Send, queue, Copy and Cut use the raw `[[Folder/Note|Label]]`; the agent's prompt is unchanged.
- **A link is one unit while editing.** Arrow keys move over it in one step, the caret never lands inside it, a selection never ends inside it, and Backspace (right after it) or Delete (right before it) removes it whole. One Undo brings it back. To change a link, the user deletes it and picks again.
- **A link forms once it is complete and the caret is not inside it.** While the user is still typing it (with auto-pairing, `[[pla` is already `[[pla]]`), it stays text, so the picker and the `#` accept work as today. A pick puts the caret after `]]`, so a picked link shows as a link at once.
- **A link in inline code or a code span stays text.** Embeds `![[…]]` stay text.
- **Clicks and hover act as on every other note link in the chat:** a click opens the note, Ctrl/Cmd-click or a middle click opens it in a new tab, hover shows the page preview. A link to a note that does not exist, or that lies outside "Allowed folders", has the unresolved look; a click on a missing note's link never creates it and shows a notice that the note was not found.
- **A sent user message's links look as they did in the input:** a link to an existing note outside "Allowed folders" shows as unresolved in the sent message too (today only a missing note does), so a link looks the same before and after Send. A click on it still opens the note. Agent replies and tool rows keep today's rule (design.md Decision 14, accepted by Christoph at gate P instead of recording a gap).
- **Picker scenarios that relied on moving the caret back into a finished link** ("Headings after an inserted link", `#` in the label, "Editing the label does not open the picker") are rewritten for a link that is still being typed, or for deleting and picking again.

**Out of scope:** `@` mentions and context chips (`note-mentions`); editing a link in place (a popover, a raw-text toggle, Live Preview style, which was considered and rejected because it shows the folder path again); inputs other than the chat input (Edit's message editor is the same input, so it is in); embeds, block links, frontmatter aliases and Markdown links `[text](path)`; the picker's rows, ranking and `#` accept beyond what Q2 needs; the Escape-moves-focus gap.

**Settings (plugin-settings):** none added or changed. **Log output (diagnostics-logging):** none added or changed. Drawing a link is view work and does not log; opening a note from a link goes through the existing "Note link opened" debug line (source `chat-session`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - ADDED "The chat input shows note links by their label" and "A note link in the chat input is edited as one unit".
  - MODIFIED "Picking a note inserts its canonical link" (the input shows the inserted link by its label; the message is still sent as typed).
  - MODIFIED "A heading of the note can be linked" and "Typing [[ in the chat input offers notes to link" (scenarios that moved the caret back into a finished link).
  - MODIFIED "The user's message is rendered as Markdown" (a link to a note outside "Allowed folders" shows as unresolved, as in the input).

## Known gaps

- **Fixes:** "The chat input shows the inserted link as raw text, `[[Folder/Note|Label]]`, not as a label pill; the agent gets it as typed." New status: fixed (drawn as a note link, not a pill, per Christoph 2026-12-06; the agent still gets the text as typed).
- **Partly fixes:** "Note links not covered by note-links: … links in the chat input while typing … stay plain text." New status: partly fixed (complete links in the chat input are links; a link still being typed, embeds and links in other inputs stay text).

## Impact

- `src/core/chat/note-links.ts`: a pure finder of the input's drawn links with their offsets and labels (reuses `findWikilinks`).
- New `src/ui/chat/input-note-links.ts`: the CodeMirror state field, link widget, atomic ranges, selection filter and Backspace/Delete commands.
- `src/ui/chat/chat-input.ts`: a new optional `links` option wires them in; `src/ui/chat/chat-view.ts` passes the resolver and registers the open, new-tab and preview handlers on the input, as for the chips.
- `src/ui/chat/context.ts`: `NoteResolver` gains `noteInScope(path)`; `src/ui/chat/note-actions.ts` implements it.
- `src/ui/chat/note-links.ts` and `src/ui/chat/user-markdown.ts`: one helper for the unresolved look (missing, or outside the vault tools' scope), used by the input and the sent user message.
- `styles.css`: the link's look inside the input.
- `docs/architecture.md`: the input's link drawing next to the note picker entry.
- Tests: `tests/note-links.test.cjs`, a new `tests/input-note-links.test.cjs`, `tests/chat-input.test.cjs`, `tests/chat-view-wiring.test.cjs`, `tests/note-links-dom.test.cjs`, `tests/user-markdown.test.cjs`.
- No new library: `@codemirror/view` and `@codemirror/state` are already externals. One ADR (0038), accepted at gate P. No setting, no migration.
