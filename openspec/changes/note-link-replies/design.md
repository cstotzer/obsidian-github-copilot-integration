# Design: note-link-replies

## Context

See proposal.md (Why). Facts on `82a19c1` (release/1.5 with `note-link-display` merged) this design relies on:

- A reply's text items render through `TextView` (`src/ui/chat/renderers/simple.ts` 13) → `MarkdownStream` (`src/ui/chat/markdown-stream.ts`): closed blocks once, the open block at most every 100 ms, the whole text once when final, each through `RenderContext.renderMarkdown` (`chat-view.ts` 175, `MarkdownRenderer.render(app, md, el, '', view)`: from the vault root), then `markUnresolved`.
- The reasoning body is **plain text** (`ReasoningView.renderBody`, `simple.ts` 79: `setText`); todo items are plain text (`todo-list.ts` 31). The user's message renders through `renderUserMessage` (`user-markdown.ts`), not `MarkdownStream`, so a hook in `MarkdownStream` does not touch it.
- Copy and Insert send `this.message.content` (`message-view.ts` 152–153), which is `replyText` of the transcript (`turn-messages.ts` 46): the text items joined by a blank line.
- What is saved: `ChatMessage.content` and the transcript items' `markdown`. Nothing in this change writes them.
- `findWikilinks` (`src/core/chat/note-links.ts`) splits plain text into text, wikilink/embed (`linktext`, alias) and code-span segments (CommonMark backtick runs). It does not know fences, Markdown links, URLs, HTML or math.
- `vaultPathCandidates(path, basePath, platform)` (same file) already maps a written path (relative, or absolute inside the vault folder, Windows without case for the base, `\` → `/`, `.md` added when the last segment has no dot, `..` refused) to the vault paths to try. `NoteActions.resolver()` (`src/ui/chat/note-actions.ts`) uses it with the base path read per call from `FileSystemAdapter.getBasePath()` (`vaultPathOf`), and resolves link text from the vault root (`resolveNote`, `getFirstLinkpathDest(…, '')`). `noteIdentity(path, subpath)` comes from the plugin's `NoteNameIndex` (ADR 0032).
- `splitBlocks` (`src/core/chat/transcript/markdown-blocks.ts`) splits Markdown at blank lines outside fences (`FENCE`).
- The todo list sits above the status line, outside the messages container, so the delegated link handlers (`chat-view.ts` 277–281) do not reach it; the chip row registers its own (`chat-view.ts` 306).

## Goals / Non-Goals

**Goals**
- One pure core function that turns vault paths of existing notes and unlabelled agent links into `[[<full path>|<label>]]`, used for rendering replies and for Copy and Insert; the same scan, as segments, for the plain-text reasoning and todos.
- No false links: only exact existing notes, never inside code blocks, URLs, links, HTML or math.
- Core free of Obsidian (ADR 0011): the note lookup is a core interface the UI implements.

**Non-Goals**
- Saving or sending converted text; the agent's view (`note-link-guidance`).
- Bare note names, attachments, notes that do not exist (proposal, Out of scope).
- The user's own message and the input (`note-link-input`); tool rows (IN/OUT raw).

## Decisions

### Decision 1: Scope picks (accepted by Christoph, BRIEF (rework) thread 2026-12-04 19:40Z, picks 2, 5, 6, 7, 8, 10, 11)

Quoted: "all as recommended, plus links only to the agent and pick 2 as full-folder link with shortest-unique label" (Christoph, BRIEF (rework) thread 2026-12-04 19:40Z, picks 2, 5, 6, 7, 8, 10, 11).

- **2. Identity.** The canonical link is `[[Folder/Sub/Note]]` (from the vault root, no `.md`), shown with the shortest unique label, through `note-link-display`'s formatter (ADR 0032).
- **5. What is converted.** Paths of notes that exist, vault-relative with or without `.md`, and absolute paths inside the vault folder; in prose and in an inline code span that holds nothing but the path. Never in fenced code blocks; never bare note names. Attachments keep their paths (a known gap).
- **6. Where it runs.** A core function rewrites the reply's Markdown before rendering, for replies, reasoning text and todo items. The saved conversation keeps what the agent wrote.
- **7. Copy and Insert into note** give the converted text.
- **8. No library.** A small, tested scanner in core (Decision 10).
- **10. ADR "Replies show vault paths as note links"**, drafted Proposed (Decision 11).
- **11. Log points.** `chat-session` debug once per finished reply with the number of paths converted, no paths; `chat-session` warn when the converter fails, the reply then unchanged (Decision 9).

Also in by the brief: a link without its own label whose target is a note shows its label (Decision 7); `docs/architecture.md` updated.

Pick 5 says "with or without `.md`" and the brief's Q1 recommends "without `.md` only in a code span holding nothing but the path"; Decision 4 follows that recommendation (Proposed).

### Decision 2: The converter, `src/core/chat/note-paths.ts` (Proposed)

In `src/core/chat/` next to `note-links.ts`, whose segmenting and `vaultPathCandidates` it reuses (covered by the `src/core/**` lint block).

```ts
/** What the converter asks about notes; the UI implements it from NoteResolver. A core port, no Obsidian types. */
export interface NoteLookup {
  /** The vault path (`.md`) of the existing note a written path names (relative or absolute, with or without `.md`), else null. */
  notePath(written: string): string | null;
  /** The vault path (`.md`) of the existing note a link text resolves to from the vault root (`#…` ignored), else null. */
  resolveLink(linktext: string): string | null;
  identity(path: string, subpath?: string): NoteIdentity;
}

export interface LinkedText { markdown: string; converted: number; labelled: number }

/** Rewrites Markdown for display and Copy/Insert. `open`: the text is a streaming open block (Decision 6). Pure; throws only on a lookup error. */
export function linkNotePaths(markdown: string, lookup: NoteLookup, options?: { open?: boolean }): LinkedText;

export type PlainSegment = { kind: 'text'; text: string } | { kind: 'note'; path: string; identity: NoteIdentity };
/** The same scan for plain text (reasoning, todo items): text and notes; text keeps its characters as written. */
export function notePathSegments(text: string, lookup: NoteLookup): PlainSegment[];
```

A converted path or code span becomes `[[<identity.link>|<identity.label>]]`; in a table row the `|` is written `\|` (Obsidian's escape inside tables), so the table keeps its columns. File names cannot hold `[`, `]`, `|`, `#` or `^` in Obsidian, so a label needs no other escaping.

The UI builds the lookup in `src/ui/chat/note-links.ts` (`noteLookupOf(resolver)`): `notePath` = `resolver.vaultPathOf(written)` when `isNotePath()` (`vaultPathOf` already tries `vaultPathCandidates` with the vault folder read when used); `resolveLink` = `resolver.resolveNote()` when `isNotePath()`; `identity` = `resolver.noteIdentity()`. No new `NoteResolver` method. Without `ctx.notes` (previews) nothing is converted.

Rejected: converting in the DOM after `MarkdownRenderer` (text nodes split across elements, no Copy/Insert text, and Obsidian would already have rendered a path in a table or emphasis); a regex over the whole Markdown (no clean way to skip code, links and math).

### Decision 3 (Q2): What is left alone, and how it is found (Proposed)

Two passes, both reusing existing code, no second Markdown parser:

1. **Blocks.** A line walk with `markdown-blocks.ts`'s fence rule (its `FENCE` regex and closing rule are exported and shared, not copied) splits the text into blocks at blank lines. Left whole: fenced code (``` and ~~~, also an open fence while streaming), a `$$` math block, an HTML block (a block whose first line starts with `<` and a tag name or `<!--`), and an indented code block (every line indented by 4 spaces or a tab, and the block before it is not a list item). A table block is marked when its second line is a delimiter row (`| --- | :-: |`).
2. **Inline, per remaining block.** `findWikilinks` splits it into text, link and code segments (code spans keep CommonMark's backtick-run rule). Link segments are handled by Decision 7; embeds stay raw. Code segments by Decision 4. In text segments these ranges are masked before the path scan: Markdown links and images `[…](…)` and `[…][…]` (label included, so a path inside a link's label stays), autolinks and inline HTML tags `<…>`, inline math `$…$` (no space after the opening or before the closing `$`), and URL-like runs (a run of non-space characters containing `://`, or starting with `www.`).

`findWikilinks` itself is unchanged (it also serves the user's plain text); the new module calls it per block.

### Decision 4 (Q1): Finding paths in prose and code spans (Proposed)

**Prose (text segments, after masking).** Only paths that end in `.md` (any case) are candidates. For each `.md` that is followed by a **path end** (end of the segment, whitespace, or one of `)` `]` `}` `>` `"` `'` `”` `’` `»` `*` `_` `,` `;` `:` `!` `?`, or a `.` followed by whitespace or the end), the scanner looks back for the start on the same line, at most 255 characters: candidate starts are the line start and every position after whitespace or one of `(` `[` `{` `"` `'` `“` `‘` `«` `*` `_` `>`. It tries them **longest first** and takes the first whose text `lookup.notePath()` resolves to an existing note. So "see Projects/My Plan.md for" converts `Projects/My Plan.md` (names with spaces work), and nothing converts unless a note exists at exactly that path. A path without `.md` in prose is not converted ("see Projects/Plan for details" stays): the end of such a path cannot be told from the following words.

**Code spans.** A code span whose content, trimmed, has no newline and no `://` and names an existing note through `lookup.notePath()` (with or without `.md`, relative or absolute) is replaced as a whole, backticks included, by the link. A span with anything else (`` `cat Projects/Plan.md` ``) stays code.

**Not converted:** a path whose `.md` is followed by `#…` (`Plan.md#Goals`) or by more name characters (`Plan.md.bak`, `Plan.mdx`); folders; non-`.md` files (attachments: new known gap); a path to a note that does not exist; the vault-relative part in another case than the file has (`getFileByPath` is exact).

### Decision 5 (Q3): Absolute paths (Proposed)

Core never reads the vault folder; `lookup.notePath()` does, through `vaultPathCandidates` with the base path from `FileSystemAdapter.getBasePath()` read on each call (as tool paths today). In prose, an absolute path is found by the same longest-start rule (its start is `/`, `\` or a drive letter after whitespace). On Windows the base is compared without case and `\` and `/` are both separators (`c:\users\me\vault\Projects\Plan.md`); on macOS and Linux the comparison is exact. A path outside the vault folder, a `..` that leaves it, or a vault without a base path (not a `FileSystemAdapter`) gives no candidate and the text stays. `~/…` is not expanded.

### Decision 6 (Q4): Streaming (Proposed)

`MarkdownStream` gets a `prepare(markdown, open)` hook from `TextView` and calls it in `render()` before `renderMarkdown`, for each closed block (once), the open block (each render, at most every 100 ms) and the final text (once). Blocks end at blank lines, which a path never spans, so a closed block always holds whole paths. In the open block, a `.md` that ends exactly at the end of the received text is **not** converted (`open: true`): the next chunk may extend it (`Plan.md.bak`). Code spans and wikilinks that are not closed yet are text to `findWikilinks` and hold no `.md` path end, so they are not converted half-way. The final render converts the whole text with `open: false`, so the end state does not depend on chunk boundaries.

Cost: the scan is linear in the block plus at most one lookup per candidate start per `.md` (a map lookup in the vault's file index each), far cheaper than the `MarkdownRenderer` call it precedes; a long reply converts its open block only, as it renders only that block.

Rejected: converting only on the final render (paths would show as text while streaming, then jump into links); converting the whole text on every chunk (re-renders closed blocks).

### Decision 7 (Q5): The agent's links and heading labels (Proposed, following ADR 0032)

A wikilink segment that is **not an embed** and has **no label of its own**, and whose link text resolves from the vault root to an existing note (`lookup.resolveLink`), is written `[[<identity.link>|<identity.label>]]` with the link's subpath passed to `identity()`: `[[Tools/File Formats/Pipapo#Goals]]` → `[[Tools/File Formats/Pipapo#Goals|Pipapo > Goals]]`; a block subpath shows `Pipapo > ^id`, as `note-link-display` decided. A shortest link (`[[Pipapo]]`) is rewritten to the full path the vault root resolves it to, which opens the same note. A link with its own label, an embed, and a link to a missing note or a non-note file stay as written. `labelled` counts these links.

### Decision 8 (Q6): Copy and Insert (Proposed)

`MessageView`'s Copy and Insert call `linkNotePaths(message.content, lookup)` at click time (the vault as it is then) and pass the result's `markdown`; without a resolver, or when it throws (warn, Decision 9), they pass `message.content` unchanged. The pasted text carries `[[Folder/Note|Label]]`: a wikilink to the full path, which Obsidian's rename keeps up to date (it rewrites the target and keeps the alias), which other plugins (Dataview, graph, backlinks) read as a normal link, and which works whatever the target vault's "New link format" or "Use [[Wikilinks]]" setting is. The alias is plain text: if a same-named note appears later, the pasted label can be longer than needed, but the link stays exact (as ADR 0032 accepts for labels on screen). The user's message Copy is unchanged (text as typed).

### Decision 9: Log points (pick 11 accepted; exact texts Proposed)

| Source | Level | Text | Details | Redaction | Where | Test |
| --- | --- | --- | --- | --- | --- | --- |
| `chat-session` | debug | `Reply note paths shown as links` | `{ id, converted, labelled }` (counts) | counts and the message id only; no path, no text | `src/ui/chat/message-view.ts`, `finish()` of a reply that ends live (not on reopen), from `linkNotePaths(message.content, lookup)`; only with a resolver | `tests/message-view.test.cjs`, recording Log: one line per finished reply with the counts, none on a reopened reply |
| `chat-session` | warn | `Note paths could not be shown as links, showing the text unchanged` | `{ id }`, the error | message or item id; the error as detail (redaction sees its keys) | `markdown-stream.ts` (once per text item), `simple.ts` reasoning, `todo-list.ts`, `message-view.ts` Copy/Insert | `tests/transcript-view.test.cjs` and `tests/message-view.test.cjs` with a throwing lookup: text unchanged, one warn |

No line holds a path or reply text (ADR 0015).

### Decision 10: Libraries considered (pick 8 accepted)

None used. Checked: `markdown-it` and `micromark` would find code spans, links and HTML exactly, but parse the whole document into tokens (or a syntax tree) whose positions must be mapped back to rewrite the source, add 100+ KB to the bundle, and do not know Obsidian's wikilinks, embeds or `$` math, so the code would still need `findWikilinks`. `linkify-it` finds URLs, not file paths. The scanner here is small and reuses `findWikilinks`, `vaultPathCandidates` and the fence rule already in core.

### Decision 11: ADR 0033 (pick 10; ADR Proposed)

[ADR 0033](../../../docs/adr/0033-replies-show-vault-paths-as-note-links.md), "Replies show vault paths as note links", **Proposed**. It reverses the 2026-12-01 product rule "no home-made link detection" for vault paths of existing notes in agent text only, and amends ADR 0031's rejected alternative "Renderer rewriting of paths into links" accordingly (on acceptance ADR 0031 gets an "Amended by 0033" line). Listed in `docs/adr/README.md` as Proposed.

### Decision 12 (Q7, new): Reasoning and todo items stay plain text (Proposed)

The reasoning body and todo titles are plain text today and stay so: no Markdown rendering is added (that would be a user-visible change the brief did not ask for). A UI helper `appendPlainWithNoteLinks(el, text, ctx, id)` in `src/ui/chat/note-links.ts` builds `notePathSegments(text, lookup)`: text as text nodes, each note as `noteIdentityLinkEl(identity, path, true)` (the `data-note-path` element of ADR 0032: it opens only an existing note, checked at click time, never creates one). In plain text a converted code span loses its backticks; other backticks stay as written. Unlabelled wikilinks to existing notes become the same element with their label; labelled ones show their label. On failure the text is set as is and the warn of Decision 9 is logged. The chat view registers `NoteActions.open`/`auxclick`/`preview` on the todo list element, as it does for the chip row.

### Decision 13: Where the converter is called (Proposed)

| Surface | Call | File |
| --- | --- | --- |
| Reply text, live and reopened | `TextView` passes `prepare = (md, open) => linkNotePaths(md, lookup, { open }).markdown` to `MarkdownStream` | `renderers/simple.ts`, `markdown-stream.ts` |
| Reasoning (expanded) | `appendPlainWithNoteLinks` instead of `setText` | `renderers/simple.ts` |
| Todo items | `appendPlainWithNoteLinks` for the title | `todo-list.ts`, `chat-view.ts` (handlers) |
| Copy, Insert, debug count | `linkNotePaths(message.content, lookup)` | `message-view.ts` |

Not called: `renderUserMessage`, tool rows, cards, the diff preview, saving, prompt history, anything sent to the agent.

## Evidence

Requirement, code today, code planned, test (existing, or added first in task 1.1).

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| chat-session: reply renders from the vault root | `chat-view.ts:175` (`''` source), `markdown-stream.ts` `render()` | `prepare` hook before `renderMarkdown` | `tests/transcript-view.test.cjs` (TextView, render calls); add a case that the rendered Markdown equals the item text (1.1) |
| chat-session: reply streams (closed blocks once, open block, final) | `markdown-stream.ts` | same, `open` flag | `tests/transcript-view.test.cjs` streaming cases |
| chat-session: reasoning shows collapsed | `simple.ts:79` `setText` | `appendPlainWithNoteLinks` | `tests/transcript-view.test.cjs` (ReasoningView); add the expanded text case (1.1) |
| chat-session: todo list | `todo-list.ts:31` | `appendPlainWithNoteLinks` | `tests/transcript-view.test.cjs:352` (TodoList); add a title text case (1.1) |
| chat-controls: Copy and Insert text | `message-view.ts:152-153` `message.content` | converted at click | `tests/message-view.test.cjs:43`; add the copied and inserted text for a reply with a path (1.1, against today: raw) |
| chat-session: links behave as in Obsidian | `note-links.ts` (`markUnresolved`), `note-actions.ts` | unlabelled links get labels before render | `tests/note-links-dom.test.cjs`, `tests/note-actions.test.cjs` |
| conversation-history: saved text | `turn-messages.ts:46`, transcript items | unchanged | `tests/transcript-saved.test.cjs`; add: a reply with a path is saved as written (1.1) |
| new: converter | — | `src/core/chat/note-paths.ts` | new `tests/note-paths.test.cjs` |
| new: lookup and plain segments | `note-actions.ts` `resolver()` | `noteLookupOf`, `appendPlainWithNoteLinks` in `src/ui/chat/note-links.ts` | `tests/note-links-dom.test.cjs` |

## Risks / Trade-offs

- [A false link to the wrong note] → only exact existing paths convert, longest start first; bare names never. A root note `file Projects/Plan.md` beside `Projects/Plan.md` would win for "the file Projects/Plan.md": acceptable, it is an existing note at exactly that text.
- [Indented code blocks are recognised by a simple rule] → a path in an unusual indented block inside a list could convert and show as `[[…|…]]` text inside code. Rare in model output; covered by a test case for the common forms.
- [Labels in pasted text go stale] → as ADR 0032 accepts for labels; the link target stays exact.
- [Case-different paths are not converted] → `getFileByPath` is exact; the text stays as written, no wrong link.
- [Cost on long replies] → per-block conversion, map lookups; measured in the manual checks with a long reply.
- [A failing lookup] → the text shows unchanged with one warn (Decision 9); rendering never breaks.

## Migration Plan

None: display only; nothing saved changes, no setting. Rolling back the change restores today's display of the same saved text.
