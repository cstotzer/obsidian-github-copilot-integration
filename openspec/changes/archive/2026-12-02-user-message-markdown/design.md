# Design

## Context

See proposal.md for why. Today (`release/1.5` after PR #28):

- A reply's text is rendered by `TextView` → `MarkdownStream` (`src/ui/chat/markdown-stream.ts`) → `RenderContext.renderMarkdown`, which the chat view wires to `MarkdownRenderer.render(app, markdown, el, '', view)` (`src/chatView.ts`). A failed render shows plain text with one warn per item; a successful one runs `markUnresolved()` (`src/ui/chat/note-links.ts`).
- The user's message is built by `MessageView` (`src/ui/chat/message-view.ts`) into `.copilot-message-prompt` (`white-space: pre-wrap`) with `appendPlainWithLinks()`, which splits the text with core `findWikilinks()` and builds Obsidian's link element for each wikilink. Its footer holds only the time; Copy and Insert exist only on replies (`MessageActions`).
- `UserView` (`src/ui/chat/renderers/simple.ts`) renders the reserved transcript item `UserItem` (sub-agent prompts, not produced by the reducer today) the same plain way.
- Saved conversations reopen through the same `MessageView`; the saved message holds the typed text only.

All code stays in `src/ui/chat/` (ADR 0011): this is Obsidian UI, no core or adapter change, no new port.

## Goals / Non-Goals

**Goals:**
- One render path for the user's message, live and reopened, with the reply's look.
- The typed text stays the only stored and sent form.

**Non-Goals:**
- No change to how replies render, to `MarkdownStream`, or to the link click and hover handlers.
- No Markdown in queued blocks or the input.

## Decisions

### Decision 1: Obsidian's `MarkdownRenderer`, through `RenderContext.renderMarkdown`

The user's message uses the same `ctx.renderMarkdown` as a reply. It gives the reply's look, wikilinks, callouts, embeds, tags, code highlighting and other plugins' post-processors, and links resolve from the vault root as for replies (note-links Decision 5).

Alternatives: `marked` or `markdown-it` (no wikilinks or callouts, a different look, a new bundled dependency) and extending the plain path with hand-made bold, italic and code (a second Markdown dialect to keep in step). Both rejected. No new library.

### Decision 2: One render, no streaming, in a new helper

A new `src/ui/chat/user-markdown.ts` exports `renderUserMessage(el, text, ctx, messageId): Promise<void>`:

1. `await ctx.renderMarkdown(text, el)`, then `markUnresolved(el, ctx, messageId)`.
2. On rejection: `el.empty()`, `appendPlainWithLinks(el, text, ctx, messageId)` (today's plain text with wikilinks as links), `el.addClass('copilot-md-plain')`, one warn (Decision 5). The promise resolves in both cases; nothing throws to the caller.

`MarkdownStream` is not used: a user message is complete when shown, so the closed/open block machinery and its timer add nothing. `MarkdownRenderer.render` builds the DOM synchronously before its promise settles, so the message has its height when `showMessage` scrolls (as for a reopened reply); the UI check found that embeds still grow the message later (Decision 7).

`MessageView` creates the prompt as `div.copilot-message-prompt.copilot-message-content.markdown-rendered` (the class `-prompt` stays for themes and tests; `markdown-rendered` gives note styles) and calls `void renderUserMessage(...)`. `UserView` uses the same helper for its element. Without `ctx.notes` (previews) the message is still rendered; only the unresolved look is skipped, as for replies. The `notes` comment in `context.ts` changes accordingly.

### Decision 3: CSS

`.copilot-message-prompt` loses `white-space: pre-wrap` (Markdown decides line breaks; the vault's "Strict line breaks" applies as in replies). The first and last child of the rendered prompt get no outer margin, so a one-line message keeps today's height on its background. The rule that gives `is-unresolved` links their look in `.copilot-message-prompt` and `.copilot-transcript-user` stays, because the plain fallback is not inside `.markdown-rendered`.

### Decision 4: Copy on the user's message copies the typed text

`MessageView` adds the Copy icon button (same `clickable-icon copilot-message-action-btn`, label "Copy") first in the user message's footer, calling `actions.copy(message.content)`, so the clipboard holds the text as typed. No Insert: inserting one's own prompt into a note is not asked for. Selecting rendered text and pressing Cmd/Ctrl+C copies what is shown, as in a reply.

### Decision 5: Log points

| Source | Level | When | Text | Details | Redaction |
|---|---|---|---|---|---|
| `chat-session` (`ctx.log`) | warn | `ctx.renderMarkdown` rejects for a user message | "User message could not be rendered as Markdown, showing plain text" | `{ message: <id> }`, the error | the message text is never logged |

The existing error "Note links could not be found in a message" (in the fallback's `appendPlainWithLinks`) is unchanged. No log on success; no other log point added or removed.

### Decision 6: What stays as typed

The stored `ChatMessage.content`, `PromptHistory`, `buildPromptWithContext`, the conversation title and the queued block's `item.text` keep reading the raw text; none of them change. Queued blocks (`QueuedMessagesView`) and the selection chip stay plain text.

### Decision 7: A view at the end stays there while a user message grows

Found in the UI check (task 3.2): embeds (images, notes) load after the message is shown, so the forced scroll of a sent message ended short of the bottom, and the reply's follow rule (`isNearBottom`) then no longer applied. The chat view (`src/chatView.ts`) now keeps a `pinned` flag: a scroll event sets it from `nextPinned()` (at the end: pinned; a move up away from the end: unpinned; anything else, such as growth or the browser's scroll anchoring, keeps it), and a forced or following `scrollToBottom` pins. One `ResizeObserver` watches the shown user messages; while pinned, a resize scrolls to the end. It is disconnected when the messages are redrawn and when the view closes. Without `ResizeObserver` (tests) nothing is watched.

Alternatives: rescroll after `renderUserMessage` resolves (too early: images and note embeds load later), or listen to `load` events of images (misses note embeds). Replies with embeds keep today's follow rule; extending the observer to them is possible later.

## Risks / Trade-offs

- [Text that only looks like Markdown is formatted: `# heading`, `1.` lists, `---`, `<tag>`] → accepted (Christoph): it renders as in a note; Copy and Up give back the typed text.
- [A note embed in a long user message makes the message tall] → accepted: the same as in a reply.
- [Other plugins' post-processors (Dataview, Mermaid) now run on user messages] → the same as for replies; their output is bound to the chat view's component and unloads with it.
- [The plain user text tests (note-links) change meaning] → their scenarios move to the new requirement; the plain path keeps its tests as the fallback.

## Migration Plan

None. Saved messages hold the typed text and render the new way when shown. Rollback is a revert.
