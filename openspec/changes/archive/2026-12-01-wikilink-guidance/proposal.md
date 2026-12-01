# Proposal

## Why

Since note-links, the system message asks the agent to write wikilinks. It names only the note's vault path, so the agent links headings in the Markdown form instead: `[General Compute](#general compute)`. That anchor points nowhere in the chat. Obsidian's form is `[[Note#Heading]]`, with the heading text exactly as written in the note. The chat has no current note, so a heading link without a note name can never resolve. The fix is guidance in the system message; the plugin does not rewrite links (product rule: Obsidian renders links, no home-made link detection).

## What Changes

- The wikilink sentence of every chat system message (vault tools on and off) becomes guidance that spells out Obsidian's link forms: `[[Note]]`, `[[Folder/Note]]` when the name is ambiguous, `[[Note#Heading]]` with the heading text exactly as written, `[[Note#^block-id]]` for a block, `[[Note|shown text]]` for other text.
- The guidance says never to use Markdown links such as `[text](#anchor)` or `[text](Note.md)` for notes, and to link a heading or block only when it has been seen in the note's text.
- The scenario "Notes are named by links" of the requirement "Chat sessions are told how they may change notes" names the heading form.
- No change to link rendering, resolution, or replies: the plugin does not repair links the agent already wrote.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: the system-message requirement "Chat sessions are told how they may change notes" changes one scenario (the link guidance). No other requirement changes.

## Impact

- `src/core/chat-session/session-manager.ts`: the `CHAT_NOTE_LINKS_INSTRUCTION` constant, appended to both system messages.
- `tests/chat-session-manager.test.cjs`: assertions on the sentence and its position, and the literal copy of the default system message.
- `docs/known-gaps.md`: a new row for the heading-link gap, status fixed by this change.
- No settings, no log output, no new dependencies, no API or SDK change.
- Out of scope: rewriting or repairing links in replies; any change to how links render or resolve; links in the user's message or the chat input.
