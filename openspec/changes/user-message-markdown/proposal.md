# Proposal

## Why

The user's own messages show as plain text: `**bold**`, lists, code blocks, tables, callouts and Markdown links show as typed; only `[[wikilinks]]` become note links (note-links). Replies are rendered as Obsidian Markdown, so a prompt and its answer look like two different worlds, and a pasted code block or table is hard to read. Christoph asked (2026-12-02) for the user's messages to be formatted as Obsidian Markdown too, like the agent's replies.

## What Changes

Decisions (Christoph accepted the draft's picks, 2026-12-02):

1. **Rendered as a reply is.** The user's message is rendered as Obsidian Markdown with the same renderer and look as a reply's text: formatting, lists, code with highlighting, tables, callouts, tags, wikilinks, Markdown links to notes, embeds. It is rendered once when shown (it does not stream). Links to missing notes keep the unresolved look.
2. **Fallback.** When rendering fails, the message shows as today: plain text with its wikilinks as note links, and one warning in the log.
3. **Embeds render** as in a reply (`![[Plan]]` shows the note, `![[img.png]]` the image). Until now an embed in the user's message was a link.
4. **The typed text stays the source.** The saved message, prompt recall (Up), the prompt sent to Copilot and the title of a new conversation keep the text exactly as typed. Nothing is escaped or rewritten.
5. **Copy on the user's message.** The user's message gets the quiet Copy icon in its footer, which copies the text as typed. No Insert.
6. **Unchanged:** queued messages and their selection label stay plain text; the selection chip is unchanged. No setting turns this off. Line breaks follow the vault's "Strict line breaks" setting, as in replies.

This reverses the rule "the user's text is plain, not Markdown" of the archived changes chat-transcript-layout (class table) and note-links (Decision 4). No ADR records that rule, so none is superseded.

**Out of scope:**

- Markdown in the chat input while typing (a CodeMirror input is separate work).
- Markdown in queued messages.
- An option to show the user's messages as plain text.
- Escaping text that only looks like Markdown (`# …`, `1.`, `<tag>`): it renders as it would in a note; the typed text stays available through Copy and Up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: "The user's message shows its wikilinks as links" becomes "The user's message is rendered as Markdown" (with fallback, embeds, Copy of the typed text, queued messages unchanged); "Links to notes in the chat behave as in Obsidian" no longer limits Markdown links to replies.
- `conversation-history`: "The chat reopens the current conversation" shows the user's messages rendered as Markdown, not as plain text.

## Impact

- Code: `src/ui/chat/message-view.ts` (user message render and Copy), `src/ui/chat/note-links.ts` (plain path kept as fallback), `src/ui/chat/renderers/simple.ts` (`UserView`, reserved for sub-agent prompts, same helper), a small render helper in `src/ui/chat/`, `styles.css`.
- Settings (plugin-settings): none added or changed.
- Log output (diagnostics-logging): one new `chat-session` warn when a user message cannot be rendered as Markdown (message id and error, no text).
- Dependencies: none (Obsidian's `MarkdownRenderer`, already used).
- Known gaps: none known fixed or found yet; the apply session records any it finds in `tasks.md`.
