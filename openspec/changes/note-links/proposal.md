# Proposal

## Why

Product rule (Christoph, 2026-12-01): whenever a chat message, from the user or from the agent, refers to a note by a link, that link is clickable in the transcript and opens the note. Today this holds only partly:

- A reply's Markdown is rendered with `MarkdownRenderer.render(..., sourcePath '')`, but the chat view's click handler opens `a.internal-link` with `workspace.openLinkText` resolved from the *active note* (`linkSourcePath()`). Render and click use different source paths, so the "unresolved" look and the opened note can disagree. A saved conversation reopened later resolves against whatever note is active then.
- Embeds (`![[Note]]`) in a reply render, but clicking them does nothing.
- The user's own message is plain text (`promptEl.textContent`; chat-transcript-layout, design.md Decision 2: the user's text is plain, not Markdown), so `[[Plan]]` typed by the user is not a link at all.
- A tool block row shows a path argument as plain text (`…/notes/today.md`), also when it names a vault note (MCP tools today, the vault tools soon).
- The agent often names a note by its bare path, as `` `Projects/Plan.md` `` or in plain prose, instead of linking it. That path refers to a note in the vault but is not clickable.
- `openLinkText` creates the note when the target does not exist, so a click on a link to a missing note creates an empty note.

## What Changes

Decisions (taken by Christoph, 2026-12-01):

1. **What counts as a note link:**
   - wikilinks `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[Note#^block]]`;
   - embeds `![[Note]]`;
   - Markdown links to a vault path `[text](Folder/Note.md)`, also URL-encoded (`My%20Note.md`);
   - a bare vault path in a message: inline code whose whole content is the path, or a path token in prose, with or without `.md`;
   - a tool row's path argument.

   Bare paths and tool paths count only when they name an existing vault file. External links (`http:`, `https:`, `obsidian:`, `mailto:`) keep their default behaviour. Fenced code blocks stay text. Absolute paths count only when they are inside the vault folder.
2. **User messages stay plain text** (chat-transcript-layout Decision 2 holds): no Markdown formatting, but the link forms above become links inside the plain text. They are not rendered through `MarkdownRenderer`.
3. **One source path everywhere:** links resolve from the vault root (`''`) for render, click and hover, in replies and user messages, live and reopened. This replaces "resolved from the active note" in the requirement.
4. **Click behaviour as in Obsidian:**
   - a click opens the note in the current tab;
   - Cmd/Ctrl-click or a middle click opens it in a new tab (`Keymap.isModEvent`);
   - hovering with Cmd/Ctrl shows Page preview (`hover-link`, the existing `registerHoverLinkSource`);
   - a click on a link inside a tool row opens the note and does not expand or collapse the row.
5. **Only existing notes are links:** a link form whose target does not resolve to an existing vault file is not rendered as a link. It shows as its display text, dimmed, with the title "Note not found". It is not clickable and never creates a note. In replies, unresolved `a.internal-link` elements from `MarkdownRenderer` are replaced the same way.
6. **Nudge the agent:** one sentence is added to the chat system message: when it mentions a note in the vault, it links it as a `[[wikilink]]` with the note's vault path.

What this means for the code (details in design.md):

- A pure link finder in `src/core/chat/` splits plain text into text, link, code-span and path segments.
- A note resolver behind the render context resolves link text and paths from the vault root and checks that the file exists.
- The user's message is built from those segments. It stays plain text, with links to existing notes.
- Replies are rendered with the vault root as source path. After rendering, unresolved links and embeds become dimmed text, and bare vault paths become links.
- One click and hover handler on the messages container covers links and embeds. Before opening, it checks again that the target exists: a link whose target was removed since rendering shows a notice and creates nothing.
- A tool row's path argument (in the row and in the expanded IN section) links to its note.
- The chat system message gets the sentence from decision 6.

**Out of scope (later):**

- Note names without a path in plain prose ("see Meeting notes"): too ambiguous to link. Decision 6 nudges the agent to link them.
- Links in the chat input while typing: the CodeMirror input of the `vault-context` / chat-commands work.
- Links in reasoning text, todo items and approval-card headers: later, with their own owners.
- Fuzzy matching of paths (a wrong case, a missing folder): only exact vault paths link.
- Tool rows of replies saved before this change: they do not record which argument is a path, so their rows stay plain text (design.md, Decision 7).

## Libraries

Obsidian's own API is used. No new dependency.

- **Picked:**
  - Obsidian's resolver and workspace API: `MetadataCache.getFirstLinkpathDest`, `getLinkpath`, `parseLinktext`, `Vault.getFileByPath`, `Workspace.openLinkText`, `Keymap.isModEvent`, the `hover-link` event, `FileSystemAdapter.getBasePath`, `normalizePath`.
  - A small pure tokenizer in core for the user's plain text and for text nodes.
- **Rejected:**
  - `linkify-it`: finds URLs and emails, not wikilinks or vault paths.
  - `markdown-it` with a wikilinks plugin, or `remark-wiki-link`: a second Markdown parser next to Obsidian's, only to find link tokens in plain text.
  - Rendering user messages through `MarkdownRenderer`: it is built in, but it turns the user's `*` and `#` into formatting, against decision 2.
  - Obsidian's `MarkdownPostProcessor` registration (`registerMarkdownPostProcessor`): it runs for every note the user opens, not only the chat. The chat post-processes its own render output instead.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - RENAMED and MODIFIED "Links in a reply open their note" → "Links to notes in the chat open their note". It covers the user's and the agent's messages, wikilinks, embeds, Markdown links to vault paths, bare vault paths and tool-row paths. It covers resolution from the vault root, a new tab, hover preview, and targets that do not exist (not links, never create a note).
  - MODIFIED "Tool calls show as compact blocks that expand": a click on a note link in a row opens the note, it does not expand or collapse the row.
  - MODIFIED "Chat sessions are told to suggest content, not change files": the system message also asks the agent to link the notes it mentions as wikilinks with their vault path.

## Settings and log output

- plugin-settings: no new or changed settings.
- diagnostics-logging: new log points of source `chat-session`. Note content is never logged; link text is logged only at debug.
  - **debug:** a note link opened (kind, new tab, target path); per rendered message, the number of links made and of unresolved targets shown as text; a clicked link whose target no longer exists (link text).
  - **error:** `openLinkText` rejects (target path, error); the link finder throws on a message (the message falls back to plain text).

  Details in design.md, Decision 9.

## Known gaps

- **Fixes:** none of the listed rows. Links are not in `docs/known-gaps.md` today. The gaps above were found while proposing this change, so this change adds them as one row, marked `in progress (note-links)`.
- **Adds:** one row for what stays open (note names without a path in prose, links in the chat input, reasoning, todo items and approval-card headers), and one for tool rows of replies saved before this change.

## Impact

- **Code:**
  - `src/core/chat/note-links.ts` (new: link finder, path rules);
  - `src/core/chat/transcript/summary.ts`, `items.ts`, `saved.ts`, `reducer.ts` (a path flag on tool items);
  - `src/core/chat-session/session-manager.ts` (system message);
  - `src/ui/chat/note-links.ts` (new: DOM building and post-processing);
  - `src/ui/chat/context.ts`, `message-view.ts`, `renderers/blocks.ts`, `renderers/simple.ts`;
  - `src/chatView.ts` (resolver, render source path, the one click and hover handler).
- **Tests:**
  - new: `tests/note-links.test.cjs`, `tests/note-links-dom.test.cjs`;
  - changed: `tests/chat-turns.test.cjs`, `tests/message-view.test.cjs`, `tests/transcript-view.test.cjs`, `tests/transcript-helpers.test.cjs`, `tests/chat-session-manager.test.cjs`.
- **Docs:** `docs/architecture.md`, `docs/known-gaps.md`.
- **Dependencies:** none.
- **Platforms:** absolute paths are compared with separators normalized. On Windows the comparison ignores case and accepts `\`. Behaviour is otherwise the same on Windows, macOS and Linux.
