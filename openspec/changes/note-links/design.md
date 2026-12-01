# Design

## Context

See proposal.md, Why. Current state in the code (`release/1.5` at `d9f07b1`):

- **Replies.**
  - `TextView` renders through `MarkdownStream` (`src/ui/chat/markdown-stream.ts`). It calls `RenderContext.renderMarkdown`, which `src/chatView.ts` binds to `MarkdownRenderer.render(app, md, el, '', this)`.
  - Closed blocks render once and the open block every 100 ms. The final render replaces all of them.
  - The tool diff preview (`renderers/blocks.ts`) also goes through `renderMarkdown`.
- **Click and hover.** `chatView.ts` registers `click`, `auxclick` (button 1) and `mouseover` on `messagesContainer`.
  - `internalLinkOf` finds `a.internal-link` and reads `data-href`.
  - `openInternalLink` calls `openLinkText(linktext, linkSourcePath(), Keymap.isModEvent(event))`.
  - `previewInternalLink` triggers `hover-link`.
  - `linkSourcePath()` is the active file's path.
  - `main.ts` registers the hover source (`defaultMod: true`).
- **User messages.** The user's message is `promptEl.textContent = message.content` (`message-view.ts`). `UserView` (`renderers/simple.ts`) sets `item.text` the same way: sub-agent prompts in verbose.
- **Tool rows.** A tool row (`Row` in `renderers/blocks.ts`) has one `click` listener on the row element that toggles the block. The summary comes from `toolSummary` (`src/core/chat/transcript/summary.ts`): a path key's value is shortened with `shortenPath`. The key itself is not kept on the `ToolItem`. The expanded IN section shows `mainArg` in a `pre`.
- **System message.** `CHAT_SYSTEM_MESSAGE` lives in `src/core/chat-session/session-manager.ts`.
- **Obsidian behaviour this design relies on:**
  - `openLinkText` creates a note when the target does not resolve.
  - `MarkdownRenderer` renders an unresolved wikilink as `a.internal-link.is-unresolved`, and an embed as `span.internal-embed[src]`. It renders a Markdown link to a vault path as `a.internal-link` whose `data-href` is the raw (possibly URL-encoded) target.
- **Test DOM.** The tests' fake DOM (`tests/helpers/fake-dom.cjs`) has elements but no text nodes.

## Goals / Non-Goals

**Goals:**
- One resolution rule (vault root) for rendering, opening and previewing.
- The decisions about what is a link are pure functions in core, unit-tested per form. The DOM work in `src/ui/chat/` only applies them.
- Opening never creates a note.

**Non-Goals:**
- No change to how `MarkdownStream` schedules rendering, and no change to the saved form's limits.
- No new setting. No link styling beyond Obsidian's own `internal-link` look and one class for missing targets.
- No change to the hover source registration in `main.ts`.

## Decisions

### 1. Link forms and their resolution

| Form | Example | Link text resolved | Display text |
|---|---|---|---|
| Wikilink | `[[Note]]` | `Note` | `Note` |
| Alias | `[[Note\|alias]]` | `Note` | `alias` |
| Heading | `[[Note#Heading]]` | `Note#Heading` (path part `Note`) | `Note > Heading` (Obsidian's own rendering in replies). User text shows the raw `Note#Heading` |
| Block | `[[Note#^block]]` | `Note#^block` (path part `Note`) | as heading |
| Embed | `![[Note]]` | `Note` | replies: Obsidian's embed. User text: `Note` as a link, not an embed: user text stays plain (decided by Christoph, 2026-12-01) |
| Markdown link | `[text](Folder/My%20Note.md)` | `decodeURI(target)`, falling back to the raw target if decoding throws | `text` |
| Inline code path | `` `Folder/Note.md` `` | the code's whole trimmed content, through `vaultPathOf` | the code, kept as `code` |
| Prose path | `Folder/Note`, `Note.md`, `/abs/vault/Folder/Note.md` | the token, through `vaultPathOf` | the token |
| Tool path | `{ "path": "notes/today.md" }` | the main argument, through `vaultPathOf` | the shortened path (row), the full path (IN) |

**Link-form resolution.** Wikilink, alias, heading, block, embed and Markdown link: `resolveNote(linktext)`, which is `metadataCache.getFirstLinkpathDest(getLinkpath(linktext), '')?.path ?? null`. The source path is always `''` (proposal decision 3). `getLinkpath` strips the `#…` subpath; the subpath stays in the `data-href`, so `openLinkText` jumps to the heading or block.

**Bare-path resolution.** Inline code, prose and tool paths: `vaultPathOf(path)` returns a vault path or null.
1. If the path is absolute (it starts with `/`, `\` or a drive letter `X:`), it must lie inside `FileSystemAdapter.getBasePath()`. Otherwise the result is null. The base path is stripped.
2. Separators become `/`. `normalizePath` is applied.
3. `vault.getFileByPath(p)` is tried, then `p + '.md'` when `p` has no extension. The result is the first `TFile` found, else null. Folders never match.

The pure part (absolute test, base path stripping, separators, the candidate list) is `vaultPathCandidates(path, basePath, platform)` in core. Only the existence check touches Obsidian.

**External links.** An `href` with a scheme (`http:`, `https:`, `obsidian:`, `mailto:`, any `^[a-z][a-z0-9+.-]*:`) is never treated as a note link. `MarkdownRenderer` gives these `a.external-link`, and the click handler leaves them to Obsidian's default.

### 2. The link finder in core

`src/core/chat/note-links.ts` (pure, ADR 0011):

```ts
type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'link'; form: 'wikilink' | 'embed' | 'markdown'; linktext: string; display: string; raw: string }
  | { kind: 'code'; code: string; raw: string }          // a backtick span: never a wikilink, maybe a path
  | { kind: 'path'; path: string; raw: string };        // a path token candidate
function findNoteLinks(text: string): Segment[];
function pathTokens(text: string): Segment[];          // used on reply text nodes: only 'text' and 'path'
function vaultPathCandidates(path: string, basePath: string | null, platform: 'win32' | 'other'): string[];
function isExternalHref(href: string): boolean;
```

**Rules of `findNoteLinks`:**
- **Backtick spans.** Runs of N backticks up to the next run of exactly N backticks (CommonMark) are `code` segments. No link is found inside them. An unclosed backtick run is text.
- **Wikilinks and embeds.** `!?\[\[([^\[\]|\n]+?)(\|([^\[\]\n]*))?\]\]`. The display text is the alias when given, else the link text.
- **Markdown links.** `\[([^\]\n]*)\]\(([^)\s]+)\)` whose target is not external. A target in `<…>` with spaces is supported.
- **Paths.** The remaining text is split by `pathTokens`.

**Rules of `pathTokens`:**
- A token is a maximal run of non-whitespace characters. Spaces end a token, so a path with spaces links only inside backticks or as a Markdown link.
- Leading `(`, `[`, `"`, `'`, `“`, `‘` and trailing `.`, `,`, `;`, `:`, `!`, `?`, `)`, `]`, `"`, `'`, `”`, `’`, `…` are stripped from the token. They stay text.
- The stripped token is a candidate when:
  - it contains `/` or `\`, or ends in `.md`;
  - it is not external, so it has no `://` and no scheme;
  - it is not only separators;
  - it does not start with `[[`.
- Whether it becomes a link is decided by `vaultPathOf`. A candidate that does not resolve stays plain text, not dimmed (proposal decision 5 applies to link forms only).

`findNoteLinks` does not resolve anything. It is unit-tested per form (`tests/note-links.test.cjs`): alias, heading, block, embed, encoded spaces, code spans with 1 and 2 backticks, an unclosed backtick, external URLs, punctuation at the end, `.md` optional, absolute paths with `/` and with `C:\`, and Windows case-insensitive base path stripping.

**Rejected alternative:** finding paths by matching against the vault's file list. That is fuzzy, slow on large vaults, and makes "Plan" in prose ambiguous. It is out of scope.

### 3. The note resolver behind the render context

`RenderContext` gets an optional `notes?: NoteResolver` (`src/ui/chat/context.ts`):

```ts
interface NoteResolver {
  resolveNote(linktext: string): string | null;   // vault path of an existing file, from the vault root
  vaultPathOf(path: string): string | null;       // a bare path or tool path, Decision 1
}
```

- **Implementation.** `chatView.ts` builds it from `app.metadataCache`, `app.vault` and `FileSystemAdapter.getBasePath()`. The platform comes from `Platform.isWin`. It is in the UI layer because it uses Obsidian; the rules come from core.
- **Tests.** Tests pass a fake resolver over a list of vault paths.
- **Without a resolver.** The settings preview and the like get no `notes`. Messages then render as today, without the post-processing in Decision 5.

### 4. User messages

`MessageView` (and `UserView` for sub-agent prompts) builds the prompt from `findNoteLinks(message.content)` through `appendPlainWithLinks(el, text, ctx)` in `src/ui/chat/note-links.ts`.

| Segment | Result |
|---|---|
| `text` | a text node |
| `link` that resolves | `a.internal-link` with `data-href` = link text, `href` = link text, the display text, and `data-link-kind` set to the form |
| `link` that does not resolve | `span.copilot-note-link-missing` with `title="Note not found"` and the display text |
| `code` whose content resolves through `vaultPathOf` | the opening backticks as a text node, then `a.internal-link[data-href=<vault path>][data-link-kind=bare-path]` with the content as text (no `code` element), then the closing backticks as a text node. The user's text stays exactly as typed; only the path inside the backticks is a link (Christoph, 2026-12-01). Replies differ: there Obsidian renders the code without backticks, and the link wraps the `code` element (Decision 5) |
| `code` that does not resolve | a text node with `raw`, the backticks as typed |
| `path` that resolves | `a.internal-link[data-href=<vault path>][data-link-kind=bare-path]` with `raw` as text |
| `path` that does not resolve | a text node |

**Kept as before.** No Markdown is interpreted, and `white-space: pre-wrap` on `.copilot-message-prompt` keeps line breaks. If `findNoteLinks` throws, the prompt is set as `textContent` and the error is logged (Decision 9).

### 5. Replies: one source path, post-processing after render

- **Source path.** `renderMarkdown` in `chatView.ts` stays `MarkdownRenderer.render(app, md, el, '', this)`: the source path is already `''`. It is then followed by `decorateNoteLinks(el, ctx.notes)` (`src/ui/chat/note-links.ts`). `linkSourcePath()` is removed; click and hover use `''`.
- **`decorateNoteLinks` runs on the element that was just rendered** (each closed block, the open block, the final render, the diff preview):
  1. Each `a.internal-link`: the link text is `data-href` (else `href`), URL-decoded per Decision 1 for Markdown links. When `resolveNote` returns null, it is replaced with `span.copilot-note-link-missing[title="Note not found"]` holding its text. Otherwise `data-href` is set to the decoded link text, and `data-link-kind` to `markdown` when the raw `data-href` was URL-encoded or ends in `.md`, else `wikilink`. `MarkdownRenderer` does not mark which syntax a link came from; the kind is only used in the debug log, so this guess is enough.
  2. Each `.internal-embed[src]` whose `src` does not resolve is replaced the same way. A resolved one keeps Obsidian's embed and gets `data-link-kind=embed`.
  3. Each `code` not inside `pre` and not inside `a`: when its trimmed text resolves through `vaultPathOf`, it is wrapped in `a.internal-link[data-href=<vault path>][data-link-kind=bare-path]`. It keeps its code look; Obsidian shows no backticks.
  4. Text nodes not inside `code`, `pre`, `a`, `.internal-embed`, `.math` or `.copilot-note-link-missing` are split by `pathTokens`. Candidates that resolve become `a.internal-link[data-link-kind=bare-path]`.
- **Streaming.** While a reply streams, the open block is re-rendered every 100 ms and decorated each time. Decoration is linear in the block's text nodes. The cost is one `getFirstLinkpathDest` or `getFileByPath` per candidate, which are both map lookups in Obsidian.
- **Rejected alternative:** a `registerMarkdownPostProcessor`. It runs for every note view, not only the chat, and cannot tell chat renders apart cleanly.

### 6. One click and hover handler

The three `registerDomEvent` calls on `messagesContainer` stay. Their handlers change:

- **Finding the link.** `noteLinkOf(event)` looks for `closest('a.internal-link')` first (a link inside an embed wins), then `closest('.internal-embed[src]')`. The link text is `data-href` / `src`, and the kind is `data-link-kind`.
- **`openNoteLink(event)`:**
  1. `preventDefault()`. It does **not** call `stopPropagation`, since the row handles its own case (Decision 7).
  2. It checks the target again with `resolveNote`, or with `vaultPathOf` for `bare-path` and `tool-path`. When the target is gone, it shows `new Notice('Note not found: <display text>')`, logs at debug, and opens nothing.
  3. Otherwise it calls `openLinkText(linktext, '', Keymap.isModEvent(event))`, with a `.catch` that logs at error.

  `auxclick` with button 1 does the same.
- **`previewNoteLink(event)`.** It triggers `hover-link` with `sourcePath: ''`. Missing spans are not links, so they get no preview.
- **Unchanged.** `a.external-link` and other clicks fall through untouched.

### 7. Tool rows

- **The path flag.** `toolSummary` returns `mainArgIsPath: true` when the main argument came from a `PATH_KEYS` key. The reducer copies it onto `ToolItem` as `mainArgIsPath?: true`.
- **Saving.** The saved form keeps it through the existing `...rest` spread in `saved.ts`, so there is no new saved-form field to validate. Replies saved before this change have no flag, so their rows stay text (proposal, out of scope).
- **The row.** In `Row.set`, the element that shows the path becomes a link when `item.mainArgIsPath` and `ctx.notes?.vaultPathOf(item.mainArg)` returns a path. That element is the summary when there is no title, else the `extra` span. The link is `a.internal-link[data-href=<vault path>][data-link-kind=tool-path]`, and its text is the shortened path as now. The row's `click` listener returns early when `event.target.closest('a.internal-link')` is set. So a click on the link opens the note through the container handler and does not toggle.
- **The IN section.** It shows the full `mainArg` inside `pre`, wrapped in the same link.
- **Resolving again.** The row is resolved again on each `update()`, so a note created by the tool itself becomes a link when the call ends.

### 8. System message

The sentence goes in its own constant, so it can be appended to every chat system message (also the vault-tools message on `feat/vault-tools` after the merge):

```ts
export const CHAT_NOTE_LINKS_INSTRUCTION =
  'When you mention a note in the vault, link it as a [[wikilink]] with the note\'s vault path, for example [[Projects/Plan]].';
```

`CHAT_SYSTEM_MESSAGE` ends with it. A test checks that the session's system message contains it.

### 9. Log points

All log points have source `chat-session`. Note content is never logged. Link text is logged only at debug.

| Level | Where | What |
|---|---|---|
| debug | `openNoteLink` | `Note link opened` `{ kind: wikilink\|markdown\|embed\|bare-path\|tool-path, newTab: boolean, target: <vault path> }` |
| debug | `MessageView` (user message: built; reply: `finish()`, once per message) | `Note links rendered` `{ message: <id>, links: n, missing: m }`, counted in the message's DOM. Logged only when `n + m > 0` |
| debug | `openNoteLink` | `Note link target not found` `{ linktext }` |
| error | `openNoteLink` `.catch` | `Could not open note` `{ target }`, error |
| error | `appendPlainWithLinks` / `decorateNoteLinks` | `Note links could not be found in a message` `{ message: <id> }`, error. The user message falls back to `textContent`. A reply block keeps Obsidian's render undecorated |

- **Redaction.** No new keys need redaction. Vault paths and link text are not secrets, and the existing redaction runs on details.
- **Tests.** Each log point gets a test with the recording log (`tests/helpers/recording-log.cjs`): source, level, text, and that no message text appears.
- **Warn:** none.

### 10. Where the code goes (ADR 0011)

| Layer | File | What |
|---|---|---|
| core | `src/core/chat/note-links.ts` (new) | `findNoteLinks`, `pathTokens`, `vaultPathCandidates`, `isExternalHref`, the `NoteLinkKind` type |
| core | `src/core/chat/transcript/summary.ts`, `items.ts`, `reducer.ts` | `mainArgIsPath` |
| core | `src/core/chat-session/session-manager.ts` | `CHAT_NOTE_LINKS_INSTRUCTION` |
| ui | `src/ui/chat/note-links.ts` (new) | `appendPlainWithLinks`, `decorateNoteLinks`, `noteLinkEl`, `missingEl` |
| ui | `src/ui/chat/context.ts` | `NoteResolver`, `RenderContext.notes` |
| ui | `src/ui/chat/message-view.ts`, `renderers/simple.ts`, `renderers/blocks.ts` | use them |
| wiring | `src/chatView.ts` | the resolver, the decorate call after render, the one click and hover handler; `linkSourcePath` removed |

- **No new port.** The resolver is a UI-layer object passed through the existing `RenderContext`, as `renderMarkdown` and `setIcon` are.
- **Tests.** `tests/helpers/fake-dom.cjs` gets text nodes (`childNodes`, `nodeType`, `createTextNode`, `replaceWith`, `closest`, `querySelectorAll` for the selectors used), enough to test `decorateNoteLinks` in `tests/note-links-dom.test.cjs`.
- **Docs.** `docs/architecture.md` lists the two new files.

### 11. Styles

`.copilot-note-link-missing` uses `color: var(--text-faint)` and `cursor: default`, with no underline. Links use Obsidian's own `.internal-link` style. Inline code inside a link keeps its code look.

### 12. Platform differences

- **Windows.** `vaultPathCandidates` treats `X:\…`, `X:/…` and `\\server\…` as absolute. It compares the base path prefix without regard to case and accepts `\` as a separator.
- **macOS and Linux.** The prefix compare is exact. A path differing in case from the vault folder on macOS (case-insensitive by default) does not link. That is accepted (Christoph, 2026-12-01), since there is no fuzzy matching. It is noted in `docs/known-gaps.md`.
- **Transport.** Nothing here touches the CLI, the transport or discovery.

## Risks / Trade-offs

- [`MarkdownRenderer`'s DOM for links and embeds is not public API] → The selectors used (`a.internal-link`, `data-href`, `.internal-embed[src]`) are the ones Obsidian's own views and many plugins rely on. A manual check covers each form; if one changes, links degrade to Obsidian's default render, not to an error.
- [A prose token such as `and/or` or `1/2` is a candidate] → It links only if a file of exactly that path exists, so false positives need a real file of that name.
- [Re-decorating the open block every 100 ms while streaming] → It is cheap (lookups in maps). The final render replaces it anyway.
- [Clicks inside an embedded note's content] → A link inside the embed opens its own target, resolved from the vault root rather than from the embedded note. Relative links inside embeds may then miss. Accepted: it is rare in chat replies.
- [Tool paths of CLI built-ins are usually in the plugin's working directory, not the vault (ADR 0009)] → They stay text, which is correct. MCP and vault tools with vault-relative paths link.
- [Merge with `feat/vault-tools`] → See Migration Plan, Merge order.
- [Tool rows of replies saved before this change stay text] → Accepted (Christoph, 2026-12-01). The saved arguments text is no basis for guessing the path: it can be cut, and a guess would differ from live rows. Recorded in `docs/known-gaps.md`.

## Migration Plan

- **No data migration.** `mainArgIsPath` is optional, and older saved items render as before.
- **Rollback.** Reverting the change restores the active-note resolution. No stored data depends on it.
- **Merge order (Christoph, 2026-12-01).** `note-links` merges into `release/1.5` **first**. Its delta therefore modifies the system-message requirement under its current name on `release/1.5`, "Chat sessions are told to suggest content, not change files", and `CHAT_NOTE_LINKS_INSTRUCTION` is appended to the one `CHAT_SYSTEM_MESSAGE` there. `feat/vault-tools` then merges `release/1.5` and resolves the conflict on its side:
  - **Requirement:** it keeps its renamed requirement, "Chat sessions are told how they may change notes", with both of its messages. It adds the wikilink sentence to that requirement's text and a scenario for it, in `openspec/specs/chat-session/spec.md` (and in its open change's delta, if it still has one for that requirement).
  - **Code:** it keeps `CHAT_SYSTEM_MESSAGE`, `CHAT_SYSTEM_MESSAGE_VAULT_TOOLS` and `chatSystemMessage()`, and appends `CHAT_NOTE_LINKS_INSTRUCTION` to both messages. Its system-message tests check the sentence in both.
  - **Everything else:** the other overlapping files (`chatView.ts`, `items.ts`, `blocks.ts`, the chat tests, `docs/known-gaps.md`) are merged by hand there. `mainArgIsPath` and vault tools' `path` arguments together make vault tool rows link to their note.
