# Proposal

## Why

Product rule (Christoph, 2026-12-01): links to notes in the chat behave exactly like links in Obsidian. The agent writes plain `[[wikilinks]]`; Obsidian renders them, and they look and act as they do in reading view. Today this holds only partly:

- A reply's Markdown is rendered with `MarkdownRenderer.render(..., sourcePath '')`, but the chat view's click handler opens `a.internal-link` with `workspace.openLinkText` resolved from the *active note* (`linkSourcePath()`). Render and click use different source paths, so a link can open another note than the one it was rendered for. A saved conversation reopened later resolves against whatever note is active then.
- A link to a note that does not exist looks like any other link. `MarkdownRenderer.render` does not mark unresolved links (checked in Obsidian 1.15.1, with source path `''` and with a note's path); reading view adds `is-unresolved` in its own pipeline, which a plugin's render does not get.
- Embeds (`![[Note]]`) in a reply render, but clicking them does nothing.
- The user's own message is plain text (`promptEl.textContent`; chat-transcript-layout, design.md Decision 2: the user's text is plain, not Markdown), so `[[Plan]]` typed by the user is not a link at all.
- A tool block row shows a path argument as plain text (`…/notes/today.md`), also when it names a file in the vault (MCP tools today, the vault tools soon).
- The agent often names a note by its bare path (`` `Projects/Plan.md` ``) instead of a wikilink, so the reply has no link.

A first implementation (stashed as "note-links first attempt") linked bare paths, replaced links to missing notes with grey text that never creates a note, and normalized link targets. In the dev vault this read as a mix of links with and without `.md`, and grey text that stayed grey after the note was created. Christoph decided to follow Obsidian instead (2026-12-01).

## What Changes

Decisions (Christoph, 2026-12-01):

1. **Like Obsidian.** Note links in the chat look and act as in reading view: Obsidian renders them; a link to a missing note is shown unresolved (`is-unresolved`); clicking it creates the note, as in reading view.
2. **What is a note link:** what Obsidian renders as one: `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[Note#^block]]`, embeds `![[Note]]`, and in replies Markdown links to a vault note (`[x](Folder/My%20Note.md)`). Bare paths in a message, in prose or inline code, are **not** linked: no own link finder, no path detection in reply text.
3. **Getting links into replies:** one sentence in the chat system message asks the agent to name notes as `[[wikilinks]]` with their vault path.
4. **The user's message:** stays plain text (chat-transcript-layout Decision 2 holds). Its `[[wikilinks]]` become links of the same kind as in a reply (element, classes, click, hover, unresolved look); everything else shows as typed. `![[Note]]` there is a link, not an embed. It is not rendered through `MarkdownRenderer`.
5. **One source path:** links resolve from the vault root (`''`) for render, click and hover, in replies and user messages, live and reopened.
6. **Click and hover as in Obsidian:** a click opens the note in the current tab; Cmd/Ctrl-click or a middle click opens a new tab (`Keymap.isModEvent`); Cmd/Ctrl-hover shows Page preview (`hover-link`); a click on an embed opens its note.
7. **A note created later:** as in reading view. A link's look is set when the message is rendered and is current again on the next render (a reply re-renders while it streams; a conversation renders again when it is shown again). A click always acts on the vault as it is: a link shown unresolved whose note now exists opens that note.
8. **Tool rows:** a tool's path argument is a real path. When it names an existing file in the vault, the row and the expanded IN section link it. A click opens the file and does not expand the row. It never creates a file: a file removed since the row was drawn gives a notice.

What this means for the code (details in design.md):

- Replies keep `MarkdownRenderer.render` with source path `''`. After each render, links whose note does not exist get `is-unresolved`.
- A small pure wikilink finder in `src/core/chat/` splits the user's text into text, wikilink and code-span segments; the UI builds the same link element Obsidian renders.
- One click and hover handler on the messages container covers links and embeds, resolving from the vault root; tool-path links are opened only if the file exists.
- A path flag on tool items (`mainArgIsPath`) and a vault-path check for tool paths (relative and absolute inside the vault).
- The chat system message gets the sentence from decision 3.

**Out of scope (later):**

- Bare paths and note names in prose or inline code (decision 2). Decision 3 nudges the agent to write wikilinks instead.
- Markdown link syntax (`[x](Note.md)`) in the user's message: it stays as typed (only wikilinks and embeds link there).
- Updating a link's look while it is shown, when its note is created or deleted (decision 7; Obsidian's views do not do it either).
- Links in the chat input while typing: the CodeMirror input of the `vault-context` / chat-commands work.
- Links in reasoning text, todo items and approval-card headers: later, with their own owners.
- Tool rows of replies saved before this change: they do not record which argument is a path, so their rows stay plain text (design.md, Decision 6).

## Libraries

Obsidian's own API is used. No new dependency.

- **Picked:**
  - `MarkdownRenderer.render`, `MetadataCache.getFirstLinkpathDest`, `getLinkpath`, `Vault.getFileByPath`, `Workspace.openLinkText`, `Keymap.isModEvent`, the `hover-link` event, `FileSystemAdapter.getBasePath`, `normalizePath`.
  - A small pure wikilink tokenizer in core for the user's plain text.
- **Rejected:**
  - Rendering user messages through `MarkdownRenderer`: it turns the user's `*` and `#` into formatting, against decision 4. Building the link element ourselves gives the same element without that.
  - `markdown-it` with a wikilinks plugin, or `remark-wiki-link`: a second Markdown parser only to find `[[…]]` in plain text.
  - `registerMarkdownPostProcessor` to mark unresolved links: it runs for every note the user opens, not only the chat.
  - Re-checking shown links on `metadataCache` events: Obsidian's own views do not (decision 7).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - RENAMED and MODIFIED "Links in a reply open their note" → "Links to notes in the chat behave as in Obsidian": the user's and the agent's messages, wikilinks, embeds, Markdown links in replies; resolution from the vault root; new tab; hover preview.
  - ADDED "A link to a note that does not exist shows as unresolved": unresolved look, creating the note on click, the look as of render and the click as of now.
  - MODIFIED "Tool calls show as compact blocks that expand": a click on a link in a row opens it and does not expand or collapse the row.
  - MODIFIED "Chat sessions are told to suggest content, not change files": the system message also asks the agent to link the notes it mentions as wikilinks with their vault path.
  - ADDED "The user's message shows its wikilinks as links".
  - ADDED "A tool call's path to a vault file links to it".

## Settings and log output

- plugin-settings: no new or changed settings.
- diagnostics-logging: new log points of source `chat-session`. Note content is never logged; link text and paths only at debug. Details in design.md, Decision 9.
  - **debug:** a note link opened (kind, new tab, link text); a clicked tool path whose file no longer exists (path).
  - **error:** `openLinkText` rejects (link text, error); finding links in a user message throws (the message falls back to plain text); marking unresolved links in a reply throws (the block keeps Obsidian's render).

## Known gaps

- **Fixes:** the row "Links to notes in the chat work only partly" (added by this change's first proposal, `in progress (note-links)`). Its text is rewritten for the Obsidian rule (no bare paths, missing notes unresolved, not "never create").
- **Changes:** the row of links not covered: adds bare paths and names in prose or inline code, and Markdown links in the user's message; drops the macOS-case note (bare paths are gone; tool paths keep it, see design.md Decision 10).
- **Keeps:** the row for tool rows of replies saved before this change.

## Impact

- **Code:**
  - `src/core/chat/note-links.ts` (new: wikilink finder for plain text, tool-path candidates);
  - `src/core/chat/transcript/summary.ts`, `items.ts`, `reducer.ts` (a path flag on tool items);
  - `src/core/chat-session/session-manager.ts` (system message);
  - `src/ui/chat/note-links.ts` (new: link element, user text, marking unresolved links);
  - `src/ui/chat/context.ts`, `message-view.ts`, `markdown-stream.ts`, `renderers/blocks.ts`, `renderers/simple.ts`;
  - `src/chatView.ts` (resolver, the one click and hover handler);
  - `styles.css` (unresolved look in the user's message).
- **Tests:**
  - new: `tests/note-links.test.cjs`, `tests/note-links-dom.test.cjs`;
  - changed: `tests/chat-turns.test.cjs`, `tests/message-view.test.cjs`, `tests/transcript-view.test.cjs`, `tests/transcript-helpers.test.cjs`, `tests/transcript-reducer.test.cjs`, `tests/transcript-saved.test.cjs`, `tests/chat-session-manager.test.cjs`, `tests/helpers/fake-dom.cjs`.
- **Docs:** `docs/architecture.md`, `docs/known-gaps.md`.
- **Dependencies:** none.
- **Platforms:** only tool paths compare absolute paths: on Windows without case and with `\`; elsewhere exactly. Otherwise the same on Windows, macOS and Linux.
