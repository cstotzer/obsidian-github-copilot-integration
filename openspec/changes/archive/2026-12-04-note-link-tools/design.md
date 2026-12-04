# Design: note-link-tools

## Context

See proposal.md (Why). Today:

- `VaultPort` (`src/core/ports/vault.ts`) has no link resolution and no headings. `ObsidianVault` (`src/adapters/obsidian/vault.ts`) wraps `app.vault` and `app.metadataCache`.
- Every note argument goes through `checkScoped()` (`src/core/vault-tools/context.ts:37`) → `checkPath()` (`scope.ts:103`): location rules on the raw text, then Markdown, then "Allowed folders".
- Result lines: read header `${path} · lines a–b of n` (`read-tools.ts:116`), list entries as bare paths (`read-tools.ts:162`), search lines `path` or `path — "excerpt"` (`search.ts:147`).
- The rules' `describe()` returns the raw `path` argument as `mainArg` for read, list and the two writes (`service.ts:107`, `write-tools.ts:47`); it is synchronous. The approval card and the broker's log lines use it. The write card and the undo journal use the plan's path (`plan.ts`, `write-tools.ts` `applyPlan`).
- The tool row's summary and link come from the CLI's tool event, not from `describe()`: `toolSummary()` (`src/core/chat/transcript/summary.ts:69`) shortens a path argument, and `ToolView.pathTarget()` (`src/ui/chat/renderers/blocks.ts:180`) links it through `NoteResolver.vaultPathOf()`. `NoteResolver.resolveNote(linktext)` (`src/ui/chat/note-actions.ts:38`) already resolves link text with `getFirstLinkpathDest(getLinkpath(linktext), '')`.
- Context items: `where()` writes `"${name}" (${path}…)` (`src/core/vault-context/prompt.ts:27`); `prepareContext()` gets `canRead` from the chat view (`src/ui/chat/chat-context.ts:154`).

## Goals / Non-Goals

**Goals:**
- One pure place in core decides whether an argument is a path or a link and parses the link; the adapter only asks Obsidian.
- The resolved path is what every later step sees: scope check, stat, read, plan, card, journal, log.
- Results teach the link form next to every path without growing past their bounds.

**Non-Goals:**
- No link detection in replies, no change to the system message (`note-link-guidance`), no input change (`note-link-input`).
- No alias resolution, no block reading, no link argument for create, list or the search folder.

## Decisions

### Decision 1: Scope picks 1–5 (accepted by Christoph, BRIEF thread 2026-12-04, picks 1–5)

Christoph answered "All as recommended" on 2026-12-04 at 05:59Z:

1. **Split:** three changes, `note-link-tools` → `note-link-guidance` → `note-link-input`. Heading sections split off past 15 tasks; this change has 13, so they stay.
2. **Which tools take a link:** `vault_read_note` and `vault_edit_note` take a path or `[[Note]]`, `[[Folder/Note]]`, `[[Note#Heading]]`, `[[Note|text]]` (display text ignored), or bare link text. Create, list and the search folder filter stay paths.
3. **Result format:** `Folder/Note.md · [[Note]]` with Obsidian's shortest link text (`fileToLinktext` from the root); context items `[[Note]] (Folder/Note.md)`; descriptions show both forms.
4. **Resolution and scope:** resolve like Obsidian from the root (`getFirstLinkpathDest(linkpath, '')`), then the existing scope check on the resolved path; no fallback to another note of the same name; an ambiguous name says which file was opened; a link to nothing fails "no note found for [[X]]".
5. **Heading sections:** `[[Note#Heading]]` reads that section, from the heading to the next heading of the same or a higher level; the note's own line numbers; a missing heading fails and lists the headings (bounded); block links are out.

### Decision 2 (Q1): Four new port methods, no Obsidian types (accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P))

```ts
/** Obsidian's pick for `linkpath` from the vault root (any file type), and every Markdown note the name fits. */
resolveLink(linkpath: string): { path: string; matches: string[] } | null;
/** Obsidian's shortest link text for the note from the vault root, without `.md`. */
linkTextOf(path: string): string;
/** The 1-based first and last line of a heading's section, as Obsidian resolves `#heading`; `endLine` null runs to the note's end. Null when the note has no such heading. */
headingSection(path: string, heading: string): { startLine: number; endLine: number | null } | null;
/** The note's headings in order (text and level 1–6), from the metadata cache. */
headingsOf(path: string): { text: string; level: number }[];
```

- `resolveLink`: `metadataCache.getFirstLinkpathDest(linkpath, '')`. `matches` is computed by the adapter, since Obsidian has no public "all matches" call: the Markdown notes whose path without `.md` equals `linkpath` or ends in `/` + `linkpath`, ignoring case (the same suffix rule Obsidian applies); `linkpath` with `.md` is compared with the full path. Obsidian's pick is always in `matches` when it is a note.
- `linkTextOf`: `metadataCache.fileToLinktext(file, '', true)`; for a path that is no file, the path without `.md` (no throw).
- `headingSection`: `resolveSubpath(cache, '#' + heading)`; a `heading` result gives `current.position.start.line + 1` and `next ? next.position.start.line : null` (the line before the next heading, 1-based). Obsidian's own matching applies (nested `#A#B`, its text normalization).
- `headingsOf`: `getFileCache(file)?.headings` → `{ text: heading, level }`, `[]` without a cache.

Alternatives: one `resolveNoteArg(raw)` doing parsing and resolution in the adapter — untestable without Obsidian and mixes the scope with Obsidian calls; core parsing of headings from the note text — would differ from Obsidian on code blocks, frontmatter and heading normalization.

### Decision 3 (Q2): Core parses; the adapter only resolves (accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P))

New `src/core/vault-tools/note-ref.ts` (pure, uses only `VaultPort` and `ScopeContext`):

- `parseNoteArg(raw, isPath)` → `{ kind: 'path', raw }` or `{ kind: 'link', linkpath, subpath: { type: 'heading', text } | { type: 'block' } | null, written }`.
  - Wrapped in `[[…]]` (also `![[…]]`): a link. Inside it, the first `|` ends the target (a trailing `\` before it, from a table, is dropped); the first `#` splits linkpath and subpath; a subpath starting with `^` is a block.
  - Not wrapped: a **path** when it ends in `.md` (any case), when `stat(normalize(raw))` finds a note, folder or file, or when a location rule refuses it (absolute, `..`, config folder, `.trash`), so today's refusals stay word for word. Otherwise bare **link text**, parsed as above.
  - So `Code/C#.md` and `Notes/[[draft]].md` are paths (they end in `.md`), and `Plan#Goals` is a link.
  - An empty linkpath (`[[#Goals]]`, `[[]]`) is invalid arguments: "a link needs a note name, e.g. `[[Plan]]`".
- `resolveNoteArg(ctx, scope, tool, raw)` → `{ ok: true; path; link?: { written; subpath; others: string[] } }` or `{ ok: false; result }`. A path goes through `checkScoped()` as today. A link: `port.resolveLink(linkpath)`; null → not found; else `checkPath(resolved, 'note', scope)`; refused → Decision 4's wording; `others` = `matches` without the resolved note, kept only if inside the scope, at most 5. When the resolved note is refused by "Allowed folders", the in-scope `matches` (at most 5, the same bound) go into the refusal as `inScope` (Decision 4).
- `notePathForDisplay(port, scope, raw)`: parse and resolve without a log line, for `describe()` (Decision 9). It returns the resolved path only when `checkPath(resolved, 'note', scope)` passes; otherwise (out of scope, not Markdown, any other rule, nothing resolves) the argument as written, so the approval card and the broker's log lines never carry the path of a note outside the scope.

`written` is the link as the agent should see it in a result: `[[linkpath]]` plus `#heading` (display text dropped).

### Decision 4: Resolution and refusal texts (pick 4 accepted; Q7 accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P), with one addition; exact texts Proposed)

| Case | Read | Edit (plan) |
| --- | --- | --- |
| resolves to nothing | failure `No note found for [[X]]. Use vault_search_notes or vault_list_folder to find it.`, reason `not found` | refusal `note missing`: "no note found for `[[X]]`. Use vault_search_notes to find it, or vault_create_note with a path for a new note" |
| outside "Allowed folders" | refusal `allowed`: "`[[X]]` names a note outside the folders the user allows: `Projects`". When notes of the same name lie inside the scope, it goes on: "Notes of that name inside them: Projects/X.md. Call again with one of these paths." (at most 5, then "and N more") | same |
| not Markdown | refusal `markdown`: the existing text "vault tools read and write Markdown notes (`.md`) only" | same |
| any other rule | refusal with that rule: "`[[X]]` names a file the vault tools may not reach" | same |

**The refusal never names the resolved path (accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P)).** Listing and search hide notes outside the scope; naming the path Obsidian picked would show the model where an out-of-scope note lies. The warn log line (local) names both. Ambiguous names count only notes inside the scope, so a hidden note never shows up in `others` or in the count.

**Addition (Christoph, 2026-12-04, gate P):** when the link's name also fits notes inside the scope, the out-of-scope refusal names them by path, at most 5 (the bound of `others`), so the agent can call again with a path. There is still no automatic fallback: the call is refused and nothing is read. Only in-scope notes are named, so the refusal reveals nothing the listing does not already show.

### Decision 5 (Q3): Heading sections (pick 5 accepted; Q3 bounds and the block-link pick accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P); exact texts Proposed)

- Bounds come from the adapter (`headingSection`, Obsidian's `resolveSubpath`), not from parsing the text in core. Core slices the note's lines `startLine…endLine`.
- `start_line`/`end_line` with a heading narrow the section; a value outside it is invalid arguments ("start_line (5) is before the section, which starts at line 12"). Without them the section is read; the 40,000-character cap and "read on with start_line" work as for a whole note, bounded by the section's end.
- Header: `Projects/Plan.md · [[Plan#Goals]] · section lines 12–30 of 120` (plus the existing cut clauses).
- Missing heading: plain failure, reason `heading not found`: "Heading not found in Projects/Plan.md: [[Plan#Budget]]. Its headings: # Plan, ## Goals, ## Risks" (at most 50, then "and N more"; "It has no headings." for none).
- **Block link (accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P)): fails** with reason `block link`: "Block links (`#^id`) are not supported; read [[Plan]] without the block." Reading the whole note would silently return far more than asked.
- `vault_edit_note` ignores a heading or block in its link: the passage is found in the whole note, as today; the result says nothing about the heading (spec scenario "Edit a note by a heading link").

### Decision 6 (Q4): Result lines (pick 3 accepted; Q4 accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P))

| Tool | Line |
| --- | --- |
| read | `Projects/Plan.md · [[Plan]] · lines 1–40 of 120`; empty: `Projects/Plan.md · [[Plan]] · empty note (0 lines)` |
| read, ambiguous | the header ends with ` · [[Plan]] fits 2 notes; this is the one Obsidian opens; others: Archive/Plan.md` |
| edit, ambiguous | `Edited Projects/Plan.md: replaced 1 passage (… characters). [[Plan]] fits 2 notes; this is the one Obsidian opens; others: Archive/Plan.md` |
| search | `Projects/Plan.md · [[Plan]]`, or `Projects/Plan.md · [[Plan]] — "excerpt"` |
| list | notes `Projects/Plan.md · [[Plan]]`; folders unchanged (`Projects/Work/`) |

- The link part is **always shown**, also when it equals the path without `.md` (a root note `Plan.md · [[Plan]]`): its purpose is to show the form next to every path, and one rule is easier for the model to copy.
- The link part adds 7 characters plus the link text (at most the path's length minus 3) per line. The search bound stays as it is: at most 50 results, excerpts at most 160 characters; list stays at most 500 entries. "Search results are short and bounded" holds.
- Descriptions: read "Give the note as its vault path, e.g. `Projects/Plan.md`, or as a link, e.g. `[[Plan]]` or `[[Plan#Goals]]` to read only that section."; edit the same without the section; search "Returns one note per line as its path and its link"; list "notes as path and link". Parameter `path` descriptions likewise.

### Decision 7 (Q5): Context item wording (pick 3 accepted; Q5 accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P))

- `where()` becomes `[[${link}]] (${path}${lines ? `, ${lines}` : ''})`, e.g. `[[Plan]] (Projects/Plan.md, lines 10-14)`.
- The link text comes from a new `linkTextOf(path)` input of `prepareContext()` (next to `canRead`), passed through `buildPrompt(items, userText, linkTextOf)`. The chat view gets it from `plugin.vaultTools.linkTextOf()` (which calls the port and falls back to the path without `.md`). `ContextItem` and the saved labels are unchanged.
- `READ_HINT` stays as it is: the item already shows the link next to the path, and the read tool's description teaches both forms.

### Decision 8: Log points (Proposed; the warn level for a refused link accepted by Christoph on 2026-12-04 ("Yes all clear!", gate P))

Source `vault-tools` (`logger.forSource('vault-tools')`, ADR 0015). A link is logged by its note part only (`[[Plan]]`, `[[Plan#…]]` when it had a heading); heading text and display text are never logged, like note text.

| Level | Text | Details | Redacted | Where | Test |
| --- | --- | --- | --- | --- | --- |
| debug | `Link resolved: <tool> [[Plan]] → Projects/Plan.md` plus ` (3 notes fit)` when more than one note in scope fits | none | heading, display text | `note-ref.ts` `resolveNoteArg` | `tests/vault-note-ref.test.cjs` (new) |
| debug | `<tool>: not found` (existing `failed()`), preceded by `Link not resolved: <tool> [[Missing]]` | none | heading, display text | `note-ref.ts` | same |
| warn | `Path refused (<rule>): <tool> [[Diary]] → Journal/Diary.md` (the existing warn line, with the link and the resolved path) | none | heading, display text | `note-ref.ts`, where the refusal is translated into the tool result | same |
| debug | the existing read line gains `section` when a heading was read: `vault_read_note Projects/Plan.md: section lines 12–30 of 120, …` | none | heading | `read-tools.ts` | `tests/vault-read-tools.test.cjs` |

The brief expected the out-of-scope line at debug; it stays at warn, because "Vault tool calls are logged without note content" logs every refused path at warn and a link should not be quieter. No new `vault-context` lines. `describe()` logs nothing.

### Decision 9: Where a link becomes a path (Proposed; the tool row accepted by Christoph on 2026-12-04 (gate P, 06:27Z, then "Yes all clear!"))

- **Reads:** `readNote()` calls `resolveNoteArg()` in place of `checkScoped()`; everything after uses the resolved path.
- **Edits:** `planEdit()` calls `resolveNoteArg()` in place of `checkScoped()`, so the plan, the write card (`preview.path`), `applyPlan()`'s second scope check, the journal and the log hold the resolved path. `PlannedWrite` gains optional `others` and `written` for the result's ambiguity clause.
- **`describe()`** (approval card `mainArg`, broker log lines) for read and edit uses `notePathForDisplay()`: the resolved path when the link resolves **and** the resolved note passes the scope check, else the argument as written (Decision 3). A link to a note outside "Allowed folders" therefore shows as `[[Diary]]` on the card and in the broker's lines, never as `Journal/Diary.md`. It is synchronous; the port's resolution is synchronous too. The read and edit rules move their `describe` into `VaultTools` with access to the port.
- **Tool row (replaces Q6; Christoph, 2026-12-04 06:27Z: "This is what I'd expect - minus the `.md`-extension", then "Yes all clear!"):** a main argument that names an existing Markdown note, as a path or as a link, shows in the row as the note's name without `.md` (its basename, `Tools and permissions`), linked to the note. A link with display text (`[[Plan|the plan]]`) shows `Plan`; no brackets show. Other vault files (`photo.png`) keep their shortened path, linked; files outside the vault and arguments that resolve to nothing show as today (shortened path, or a link as written). The expanded arguments (IN) keep the argument as written, linked when it resolves.
  - **Where:** in the UI, `ToolView` (`src/ui/chat/renderers/blocks.ts`). The row is built from the CLI's tool event by `toolSummary()` in core, which has no vault, so core cannot know whether an argument is a note. `pathTarget()` resolves an argument in `[[…]]` through `NoteResolver.resolveNote()` (display text after `|` dropped) and any other through `vaultPathOf()` as today; when the target ends in `.md`, `update()` passes the target's basename without `.md` as the row's link text (`summary`, or `extra` when the event has a title). `toolSummary()` no longer shortens an argument in `[[…]]` at `/`, so a link that resolves to nothing shows whole. `ToolItem` and saved transcripts are unchanged: the name is computed on each render.
  - **User-visible:** rows of path arguments change too. `vault_read_note Projects/Plan.md` now reads `Plan`, and so does any tool whose path argument names a note in the vault (a CLI `view` of the note's absolute path), also in conversations saved before this change.
  - **Rejected:** the resolved file name with `.md` (`Plan.md`; Christoph asked for it without the extension); the link as written (`[[Plan]]`, the earlier Q6 pick: brackets in the row, and a path argument would still read differently from a link to the same note); rewriting the row's text in core (no vault there).
- **Sub-agents:** the Notes Explorer gets the same `PluginTool`s, so it needs no work.

### Decision 10: Libraries considered (Proposed)

None added. Considered: a wikilink parser package (for example `remark-wiki-link` or a standalone regex package) — Obsidian's own `getFirstLinkpathDest`, `fileToLinktext`, `resolveSubpath` and the metadata cache give the exact resolution users see, and core's parsing is a few lines (`[[`, `|`, `#`, `^`). `parseLinktext`/`getLinkpath` are not used in core (Obsidian module, ADR 0011); core's split matches them on `#`.

### Decision 11: ADR 0031 (accepted by Christoph on 2026-12-04, "Yes all clear!", gate P)

[ADR 0031](../../../docs/adr/0031-note-tools-take-a-path-or-a-note-link.md), Accepted: every vault tool argument that names one **existing** note takes a vault path or a note link (create, list and the search folder filter take paths), resolved by Obsidian from the root and scope-checked on the resolved note, and every result that names a note gives its path and its link. It constrains future note tools (semantic-context results, mentions, a future create-by-link) across vault-tools and vault-context.

## Evidence

Tests first (task 1.1) pin today's behaviour of every touched requirement before the code changes; then each test follows the change.

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| vault-tools "Chat agents read notes …" (header) | `read-tools.ts:116` | `read-tools.ts` header with link | `tests/vault-read-tools.test.cjs:32` (exists), new cases for link, ambiguity |
| vault-tools "A heading link reads only that section" | — | `read-tools.ts` section slice, `note-ref.ts` subpath | `tests/vault-read-tools.test.cjs` (new cases) |
| vault-tools "Chat agents list a folder …" (entries) | `read-tools.ts:162` | same, notes with link | `tests/vault-read-tools.test.cjs:151` (exists; follows) |
| vault-tools "Search results are short and bounded" | `search.ts:147` | same, with link | `tests/vault-search.test.cjs:34` (exists; follows) |
| vault-tools "A refused or failed … tells the agent why" (not found) | `results.ts` `noteNotFound`, `read-tools.ts:78` | `results.ts` `linkNotFound` | `tests/vault-read-tools.test.cjs:78` (exists), new link case |
| vault-tools "A note link is checked on the note it resolves to" | `context.ts:37`, `scope.ts:103` | `note-ref.ts` `resolveNoteArg` | `tests/vault-note-ref.test.cjs` (new); read scope `tests/vault-read-tools.test.cjs:97`, edit scope `tests/vault-write-plan.test.cjs:121` (exist) |
| vault-tools "Note tools take a vault path or a note link" | — | `note-ref.ts` `parseNoteArg` | `tests/vault-note-ref.test.cjs` (new) |
| vault-tools "A link that fits more than one note …" | — | `note-ref.ts`, read header, edit result | `tests/vault-note-ref.test.cjs`, `tests/vault-write-tools.test.cjs` |
| vault-tools "The agent edits a note …" (by link, card path) | `plan.ts` `planEdit`, `write-tools.ts:47` | same, `resolveNoteArg`, `describe` | `tests/vault-write-plan.test.cjs:110,121` (exist), `tests/vault-tools-service.test.cjs:54` (exists; describe) |
| vault-tools "Vault tool calls are logged …" | `context.ts:44` warn | `note-ref.ts` | `tests/vault-read-tools.test.cjs:195` (exists), `tests/vault-note-ref.test.cjs` |
| vault-context "Note content is marked …", "An item over the budget is sent as a reference" | `prompt.ts:27` | `prompt.ts` `where()` with link | `tests/vault-context-items.test.cjs:123,142` (exist; follow) |
| chat-session "A tool call's path to a vault file links to it" | `summary.ts:69`, `blocks.ts:180` | `summary.ts` link not shortened; `blocks.ts` `resolveNote` for links, note name without `.md` as row text | `tests/transcript-helpers.test.cjs:34,102` (exist), new case; `tests/chat-turns.test.cjs:1402` (exists; follows: a note path now reads its name) and new row cases |
| VaultPort adapter | `src/adapters/obsidian/vault.ts` | four methods | `tests/obsidian-vault.test.cjs` (new cases), `tests/vault-fake.test.cjs` |

## Risks / Trade-offs

- [Obsidian picks a different note than the agent meant when a name fits several] → the result names the note it used and the other fitting notes inside the scope; the agent can retry with a path.
- [A link reveals that a note of that name exists outside the scope, by refusing instead of "not found"] → the refusal does not name the path; accepted as smaller than silently reading another note (pick 4: no fallback).
- [The metadata cache lags right after a write, so heading lines may be off by the edit] → the section is sliced from the same cached text (`cachedRead`); a mismatch shows as a shifted section, not a crash. VERIFY checks a read right after an edit.
- [`fileToLinktext` follows the link format Obsidian computes (shortest when unique)] → the link shown always resolves back to the same note from the root, which is what matters; a test with two same-named notes pins `Folder/Note`.
- [Bare link text that is also a folder or file name is read as a path] → by design, it keeps today's results; the descriptions tell the agent to use `[[…]]` for links.
- [`matches` uses its own suffix rule] → it only decides the ambiguity clause and the in-scope names of an out-of-scope refusal; resolution itself is Obsidian's.
- [A missing non-Markdown path without `.md` (`Attachments/x.png` that does not exist) is now parsed as link text] → it fails "No note found for [[Attachments/x.png]]" instead of today's Markdown refusal. Still a failure with a reason; accepted.
- [A path without `.md` (`Projects/Plan`) now reads the note] → it is parsed as link text and resolves to `Projects/Plan.md`, where today it is refused as not Markdown. Intended by the link form; no spec change.
- [The tool row shows a note's name, not its path] → two notes of the same name read alike in the row; the link target, the approval card and the expanded arguments still show which one.
