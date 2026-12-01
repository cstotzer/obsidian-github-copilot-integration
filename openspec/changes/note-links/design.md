# Design

## Context

See proposal.md, Why. Current state in the code (`main` at `d9f07b1`):

- **Replies.** `TextView` renders through `MarkdownStream` (`src/ui/chat/markdown-stream.ts`), which calls `RenderContext.renderMarkdown`. `src/chatView.ts` binds that to `MarkdownRenderer.render(app, md, el, '', this)`. Closed blocks render once, the open block every 100 ms, and the final render replaces them all. The tool diff preview (`renderers/blocks.ts`) also goes through `renderMarkdown`.
- **Click and hover.** `chatView.ts` registers `click`, `auxclick` (button 1) and `mouseover` on `messagesContainer`. `internalLinkOf` finds `a.internal-link`; `openInternalLink` calls `openLinkText(linktext, linkSourcePath(), Keymap.isModEvent(event))`; `previewInternalLink` triggers `hover-link`. `linkSourcePath()` is the active file's path. `main.ts` registers the hover source (`defaultMod: true`).
- **User messages.** `promptEl.textContent = message.content` (`message-view.ts`). `UserView` (`renderers/simple.ts`, sub-agent prompts in verbose) sets `item.text` the same way.
- **Tool rows.** `Row` in `renderers/blocks.ts` toggles the block on any click on the row. `toolSummary` (`src/core/chat/transcript/summary.ts`) shortens a path key's value; the key itself is not kept on the `ToolItem`. The expanded IN section shows `mainArg` in a `pre`.
- **System message.** `CHAT_SYSTEM_MESSAGE` in `src/core/chat-session/session-manager.ts`.

### What Obsidian does (checked in the dev vault, Obsidian 1.15.1, 2026-12-01)

Checked through `obsidian eval` with temporary notes (`nl-probe.md` linking `[[nl-probe-target]]`), removed afterwards.

1. **`MarkdownRenderer.render` output.** A wikilink becomes `a.internal-link` with `data-href` and `href` set to the link text as written (`Note#Heading`, `Note` for `[[Note|alias]]`, `Plan.md` for `[[Plan.md]]`), `target="_blank"` and `rel="noopener nofollow"`. The text is Obsidian's display (`alias`, `Note > Heading`). A Markdown link to a vault path becomes the same element with a **decoded** `data-href` (`Folder/My Note.md`). An embed becomes `span.internal-embed[src]`; a missing embed is `span.internal-embed.file-embed.mod-empty` reading "“X” is not created".
2. **No unresolved look from `MarkdownRenderer.render`.** It does not add `is-unresolved`, neither with source path `''` nor with a note's path. Reading view adds it in its own pipeline. Obsidian's `is-unresolved` style applies inside `.markdown-rendered` (opacity `--link-unresolved-opacity`, colour `--link-unresolved-color`, decoration `--link-unresolved-decoration-color`); outside it, the class has no effect.
3. **No click or hover handling.** A click on a link in `MarkdownRenderer.render` output outside a view's own handler does nothing (not even `preventDefault`). Obsidian's views handle clicks and hovers themselves; a plugin view must do the same (`openLinkText`, `hover-link`).
4. **A note created or deleted later.** When the target is created, `metadataCache` fires `resolve` for the linking note and `resolved` within milliseconds, and `getFirstLinkpathDest` finds the new note. But an open reading view keeps `is-unresolved` on the shown link (checked for 10 s), and an open live preview keeps its look too, after creation and after deletion. A fresh render (opening the note again) shows the current state. So Obsidian's views set a link's look at render time and do not update shown links on these events.

## Goals / Non-Goals

**Goals:**
- Note links in the chat look and act as in reading view (proposal decisions 1, 6, 7).
- One resolution rule (vault root) for rendering, opening and previewing.
- The parts that decide what is a link in the user's text are pure functions in core, unit-tested.

**Non-Goals:**
- No own link forms beyond what Obsidian renders: no bare paths, no path detection in reply text or inline code (proposal decision 2).
- No live update of a shown link's look (finding 4).
- No change to how `MarkdownStream` schedules rendering, to the saved form's limits, or to the hover source registration in `main.ts`.
- No new setting.

## Decisions

### 1. One source path: the vault root

`renderMarkdown` stays `MarkdownRenderer.render(app, md, el, '', this)`. Unresolved marking (Decision 3), click and hover (Decision 5) use `''` too. `linkSourcePath()` is removed. A chat message belongs to no note, so the vault root is the source path that gives the same result live and reopened, whatever note is active.

### 2. The resolver behind the render context

`RenderContext` gets an optional `notes?: NoteResolver` (`src/ui/chat/context.ts`):

```ts
interface NoteResolver {
  /** The vault path of the note a link text names, from the vault root (`#…` ignored), else null. */
  resolveNote(linktext: string): string | null;
  /** The vault path of the existing file a tool path names (Decision 6), else null. */
  vaultPathOf(path: string): string | null;
}
```

- **Implementation.** `chatView.ts` builds it: `metadataCache.getFirstLinkpathDest(getLinkpath(linktext), '')?.path ?? null`; `vaultPathOf` tries `vaultPathCandidates(path, basePath, platform)` (core, Decision 6) with `vault.getFileByPath`. `basePath` comes from the adapter's `getBasePath()` when it has one; the platform from `Platform.isWin`. It reads `this.app` on each call.
- **Without a resolver** (the settings preview and the like) messages render as today: no unresolved marking, user text plain.
- **Tests** pass a fake resolver over a list of vault paths (`tests/helpers/fake-notes.cjs`).

### 3. Replies: Obsidian's render, then the unresolved look

After each `ctx.renderMarkdown` that succeeds, `markUnresolved(el, ctx)` (`src/ui/chat/note-links.ts`) runs on the element just rendered: each `a.internal-link` whose `data-href` (else `href`) does not resolve through `resolveNote` gets `is-unresolved`; a resolving one loses it. External hrefs (`a.external-link`, or a scheme such as `https:`) are left alone. Embeds are left as Obsidian renders them (finding 1 covers the missing embed), and so are links inside an embed's content: Obsidian draws that content from the embedded note, not from the vault root. All links are resolved before any class changes, so a resolver that throws leaves the block as rendered.

- **Where.** The call sits in the UI layer right after the render: in `MarkdownStream.render` and after the tool diff preview's render. So the transcript tests can check it with a fake `renderMarkdown`.
- **Streaming.** The open block re-renders every 100 ms and is marked each time; that is one map lookup per link. The final render is marked once.
- **Look.** Reply blocks are inside `.markdown-rendered`, so Obsidian's own `is-unresolved` style applies (finding 2).
- **Rejected:** `registerMarkdownPostProcessor` (runs for every note view); keeping our own grey span for missing notes (the first attempt; not Obsidian's behaviour).

### 4. User messages: Obsidian's link element in plain text

`MessageView` (user role) and `UserView` build the text from `findWikilinks(text)` through `appendPlainWithLinks(el, text, ctx, messageId)`:

| Segment | Result |
|---|---|
| `text` | a text node |
| `link` (wikilink or embed) | `a.internal-link` as `MarkdownRenderer` makes it (finding 1): `data-href` and `href` = link text, `target="_blank"`, `rel="noopener nofollow"`, the display text; plus `is-unresolved` when `resolveNote` returns null. An embed gives the same link (decision 4) |
| `code` | a text node with the backticks as typed |

- **Display text** follows Obsidian: the alias when given, else the link text with each `#` shown as ` > ` (`Note > Heading`, `Note > ^block`).
- **Look.** The prompt is not `.markdown-rendered`, so `styles.css` gives `.copilot-message-prompt .internal-link.is-unresolved` the same three variables Obsidian uses (finding 2). The same rule covers `.copilot-transcript-user .internal-link.is-unresolved`: sub-agent prompts in verbose, built by `UserView` the same way. Resolved links already get Obsidian's link style there.
- **Kept as before.** No Markdown is interpreted; `white-space: pre-wrap` keeps line breaks. Without a resolver, or when `findWikilinks` throws, the text is set as `textContent` (the latter logged, Decision 9).
- **Not `MarkdownRenderer`:** rendering the whole message would format `*` and `#`, against decision 4. Building the one element ourselves is small and gives the same element, so this is clean without it.

`findWikilinks` (`src/core/chat/note-links.ts`, pure, ADR 0011):

```ts
type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'link'; embed: boolean; linktext: string; display: string; raw: string }
  | { kind: 'code'; raw: string };
function findWikilinks(text: string): Segment[];
```

- **Backtick spans:** a run of N backticks up to the next run of exactly N (CommonMark) is `code`; an unclosed run is text.
- **Wikilinks and embeds:** `!?\[\[([^\[\]|\n]+?)(\|([^\[\]\n]*))?\]\]` outside code spans. An empty link text is text.
- Markdown link syntax is text (proposal, out of scope).

### 5. One click and hover handler

The three `registerDomEvent` calls on `messagesContainer` stay; their handlers change.

- **`noteLinkOf(event)`:** `closest('a.internal-link')` first (a link inside an embed wins), then `closest('.internal-embed[src]')`. It returns the element, the link text (`data-href` / `src`, else `href`) and the kind: `tool-path` when the link has `data-tool-path`, `embed` for an embed, else `wikilink`.
- **`openNoteLink(event)`:**
  1. `preventDefault()`; no `stopPropagation` (the row handles its own case, Decision 6).
  2. Wikilink and embed: `openLinkText(linktext, '', Keymap.isModEvent(event))`. A missing note is created, as in reading view (proposal decision 1); a note created since render is found, so no duplicate (finding 4).
  3. Tool path: `vaultPathOf(linktext)`; when null, `new Notice('File not found: <path>')`, logged at debug, nothing opened; else `openLinkText(path, '', Keymap.isModEvent(event))`.
  4. `openLinkText` gets a `.catch` that logs at error.
  `auxclick` with button 1 does the same.
- **`previewNoteLink(event)`:** triggers `hover-link` with `source: VIEW_TYPE_COPILOT_CHAT`, `hoverParent: this`, `targetEl`, `linktext` and `sourcePath: ''`. Page preview decides whether to show it.
- **Unchanged:** `a.external-link` and other clicks fall through.

### 6. Tool rows

- **The path flag.** `toolSummary` returns `mainArgIsPath: true` when the main argument came from a `PATH_KEYS` key (`path`, `file_path`, `filePath`). The reducer copies it onto `ToolItem` as `mainArgIsPath?: true`. The saved form keeps it through the `...rest` spread in `saved.ts`; replies saved before this change have no flag and their rows stay text.
- **Vault paths.** `vaultPathCandidates(path, basePath, platform)` (core, pure): an absolute path (`/`, `\`, `X:`) must lie inside `basePath` (Windows: without case, `\` accepted), and the base is stripped; separators become `/`; `.` segments drop; a `..` segment gives none; a path without an extension also tries `.md`. Without a base path an absolute path gives none.
- **The row.** In `Row.set`, the element that shows the path (the summary when there is no title, else the `extra` span) becomes `a.internal-link[data-href=<vault path>][data-tool-path]` with the shortened text, when `item.mainArgIsPath` and `ctx.notes?.vaultPathOf(item.mainArg)` returns a path. Resolved again on each `update()`, so a file the tool creates links once the call ends. The row's `click` listener returns early when the target is inside `a.internal-link`.
- **The IN section** shows the full `mainArg` in the same link inside the `pre`.

### 7. System message

```ts
export const CHAT_NOTE_LINKS_INSTRUCTION =
  'When you mention a note in the vault, link it as a [[wikilink]] with the note\'s vault path, for example [[Projects/Plan]].';
```

`CHAT_SYSTEM_MESSAGE` ends with it. Its own constant, so `feat/vault-tools` can append it to both of its messages after the merge (Migration Plan).

### 8. A note created or deleted later

As in Obsidian (finding 4): the look is set at render. A reply's open block re-renders while it streams; a conversation renders again when it is shown again (switching conversations, reopening the view). A click acts on the vault as it is (Decision 5). No `metadataCache` listener.

- **Rejected:** re-marking shown links on `metadataCache` `resolved`. It would go beyond what Obsidian's views do and adds a listener per view.

### 9. Log points

Source `chat-session`. Note content is never logged; link text and paths only at debug. No new keys need redaction.

| Level | Where | What |
|---|---|---|
| debug | `openNoteLink` | `Note link opened` `{ kind: wikilink\|embed\|tool-path, newTab: boolean, linktext }` |
| debug | `openNoteLink` | `Tool path not found` `{ path }` |
| error | `openNoteLink` `.catch` | `Could not open note` `{ linktext }`, error |
| error | `appendPlainWithLinks` | `Note links could not be found in a message` `{ message: <id> }`, error; the text falls back to `textContent` |
| error | `markUnresolved` | `Unresolved links could not be marked` `{ message: <id> }`, error; the block keeps Obsidian's render |

Each gets a test with the recording log (`tests/helpers/recording-log.cjs`): source, level, text, and that no message text appears. **Warn:** none.

### 10. Where the code goes (ADR 0011)

| Layer | File | What |
|---|---|---|
| core | `src/core/chat/note-links.ts` (new) | `findWikilinks`, `vaultPathCandidates`, `isExternalHref` |
| core | `src/core/chat/transcript/summary.ts`, `items.ts`, `reducer.ts` | `mainArgIsPath` |
| core | `src/core/chat-session/session-manager.ts` | `CHAT_NOTE_LINKS_INSTRUCTION` |
| ui | `src/ui/chat/note-links.ts` (new) | `noteLinkEl`, `appendPlainWithLinks`, `markUnresolved` |
| ui | `src/ui/chat/context.ts` | `NoteResolver`, `RenderContext.notes` |
| ui | `message-view.ts`, `markdown-stream.ts`, `renderers/simple.ts`, `renderers/blocks.ts` | use them |
| wiring | `src/chatView.ts` | the resolver, the one click and hover handler; `linkSourcePath` removed |

- **No new port.** The resolver is a UI-layer object passed through `RenderContext`, as `renderMarkdown` and `setIcon` are.
- **No ADR.** The decisions concern chat-session only. Later link work (chat input, reasoning, todos, cards) is listed in `docs/known-gaps.md` and reuses this handler.
- **Test DOM.** `tests/helpers/fake-dom.cjs` gets text nodes, `closest`, `matches`, `querySelector(All)` for simple selectors, `hasAttribute`, `appendText` and detached `createEl`/`createSpan`.
- **From the first attempt** (stash "note-links first attempt"): the fake DOM, the fake resolver, `vaultPathCandidates` and its tests, `mainArgIsPath` with its tests, the tool-row link with its tests, the system-message constant with its test, the resolver in `chatView.ts`, and the handler's shape. Not taken: the path finder, `decorateNoteLinks`, the missing span and its style.

### 11. Platform differences

- **Windows.** `vaultPathCandidates` treats `X:\…`, `X:/…` and `\\server\…` as absolute and compares the base path without case, accepting `\`.
- **macOS and Linux.** The base path compare is exact. On macOS (case-insensitive by default) a tool path that differs in case from the vault folder does not link; tool paths come from the agent or the tool, which use the real path.
- Nothing here touches the CLI, the transport or discovery.

## Risks / Trade-offs

- [`MarkdownRenderer`'s DOM (`a.internal-link`, `data-href`, `.internal-embed[src]`) is not public API] → The same selectors are used by Obsidian's views and many plugins; checked in 1.15.1 (finding 1). If they change, links fall back to Obsidian's plain render.
- [A link shown unresolved stays so until the conversation is shown again] → As in Obsidian (finding 4); a click still opens the note, without a duplicate.
- [A click on an unresolved link creates a note] → Wanted (proposal decision 1). The note is created by Obsidian's own `openLinkText`, in the folder Obsidian's settings choose for new notes.
- [Clicks inside an embedded note's content] → A link inside the embed opens its own target, resolved from the vault root rather than from the embedded note. Rare in chat replies.
- [Tool paths of CLI built-ins usually lie in the plugin's working directory, not the vault (ADR 0009)] → They stay text. MCP and vault tools with vault paths link.
- [Merge with `feat/vault-tools`] → See Migration Plan.

## Open questions

Resolved (Christoph, 2026-12-01); none changes a requirement.

1. **Markdown links in the user's message:** stay plain text; only `[[wikilinks]]` and `![[embeds]]` link there (Decision 4). The user's message is plain text by design, and the rule's exception names wikilinks only. The known-gaps "not covered" row keeps listing it, so it can be picked up later.
2. **ADR:** none. The decisions stay inside chat-session (Decision 10).
3. **Tool paths on macOS that differ in case from the vault folder:** not linked, not flagged, no known-gaps row; tools report the real path (Decision 11).
4. **Hover preview on the user's own messages:** stays a human check (tasks 7.4). Task 4.2's tests check that the handler finds a user-message link the same way as a reply link. If 7.4 shows the preview failing only on user messages, the fix belongs to this change, before verify.



- **No data migration.** `mainArgIsPath` is optional; older saved items render as before.
- **Rollback.** Reverting restores the active-note resolution; no stored data depends on it.
- **Merge order (Christoph, 2026-12-01).** `note-links` merges into `release/1.5` first. Its delta modifies the system-message requirement under its current name, "Chat sessions are told to suggest content, not change files", and `CHAT_NOTE_LINKS_INSTRUCTION` ends the one `CHAT_SYSTEM_MESSAGE`. `feat/vault-tools` then merges `release/1.5` and resolves on its side:
  - **Requirement:** it keeps its renamed "Chat sessions are told how they may change notes", adds the wikilink sentence and a scenario to it in `openspec/specs/chat-session/spec.md` (and in its open change's delta, if it has one for that requirement).
  - **Code:** it keeps `CHAT_SYSTEM_MESSAGE`, `CHAT_SYSTEM_MESSAGE_VAULT_TOOLS` and `chatSystemMessage()`, and appends `CHAT_NOTE_LINKS_INSTRUCTION` to both; its system-message tests check the sentence in both.
  - **Everything else** (`chatView.ts`, `items.ts`, `blocks.ts`, chat tests, `docs/known-gaps.md`) is merged by hand. With `mainArgIsPath`, vault tool rows (`read_note` and the like, `path` argument) link their note; check it there in the dev vault.
