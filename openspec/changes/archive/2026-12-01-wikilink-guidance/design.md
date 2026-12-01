# Design

## Context

The chat system message ends with one sentence (`CHAT_NOTE_LINKS_INSTRUCTION`, note-links) that asks for wikilinks with the note's vault path. It says nothing about headings, so the agent writes heading links as Markdown anchors (`[General Compute](#general compute)`), which point nowhere in the chat. The chat has no current note, so a heading link needs the note name in front of the `#`. The plugin renders links the way Obsidian does and must not rewrite them (product rule), so the fix is in the guidance.

## Goals / Non-Goals

**Goals**
- The sentence names Obsidian's link forms: `[[Note]]`, `[[Folder/Note]]` when ambiguous, `[[Note#Heading]]` with the heading text as written, `[[Note#^block-id]]`, `[[Note|shown text]]`; and forbids Markdown links to notes.
- Stay compact: the message is sent with every session.

**Non-Goals**
- Rewriting or repairing links in replies, or any change to link rendering or resolution (both out of scope; known-gaps row for the Markdown-anchor case is recorded as fixed by the guidance, not by repair).

## Decisions

**Decision 1: one constant, changed in place.** `CHAT_NOTE_LINKS_INSTRUCTION` stays the single source of the sentence. Both system messages already append it, so the vault-tools-on and vault-tools-off messages change together and the test that checks both messages keeps working.

**Decision 2: guidance, not a plugin fix.** The agent writes the link; the plugin does not detect or rewrite Markdown anchors in replies. Rewriting would be home-made link detection, which the product rule rules out.

**Decision 3: the heading text is taken from the note.** The sentence says "exactly as written in the note" and forbids slugs, lower-casing and hyphens, because Obsidian matches heading text, not a slug. The agent is also told to link a heading only after seeing it in the note, so it does not invent headings.

**Decision 4: no spec change beyond the scenario.** The requirement "Chat sessions are told how they may change notes" keeps its description; only its "Notes are named by links" scenario states the forms. The spec states the behaviour the model is told, not the wording of the sentence.

## Platform and architecture

Pure core string constant in `src/core/chat-session/`. No adapter, UI or Obsidian API is touched, so the folder rules of ADR 0011 hold. No platform differences.

## Logging

No log points. The change adds and removes no log output.

## Libraries

None.
