# Design: note-link-display

## Context

`note-link-tools` (ADR 0031) taught the vault tools to take links and to name notes to the agent by path and link. What the user sees was left as it was: paths with `.md` on the approval card, the write card and the undo notices, and the bare file name on the tool row, the chips and the labels. Christoph's product rule (2026-12-04) is one identity everywhere: the user never sees `.md`, every note the plugin shows is a clickable link, with folder parts only when needed to be unique.

Facts on `01affa5` this design relies on:
- `describe()` of `vault_read_note` and `vault_edit_note` already returns the **resolved** path for a link inside the scope, and the argument as written otherwise (`notePathForDisplay`, `src/core/vault-tools/note-ref.ts` 161); `vault_create_note` returns its `path` argument as written (`write-tools.ts` 53). The broker's log lines use the same `mainArg`, so it must stay a path.
- `PermissionItem.mainArg` and `diff` are **not saved** (`items.ts` 130, 139): a saved card line never shows its argument. So a saved card from before this change looks the same after it.
- Note-link clicks and hover are delegated from the messages container (`chat-view.ts` 275–279) to `NoteActions`. The chip row lives in the input container, outside that delegation. Notices live outside the chat view entirely.
- `VaultPort.notes()` lists every Markdown note; `VaultPort.linkTextOf()` gives Obsidian's shortest link text, which follows the user's "New link format" setting and the source note, so it cannot give the label (Decision 8).
- The labels under a message already are `a.internal-link` elements to `label.path` (`context-labels.ts` 75); the chips and the restore chip are plain text. `ChipRowState.removedActive` holds only the removed note's name (`context-chips.ts` 22–23), set by `ChatContext.refresh()` (`chat-context.ts` 100).

## Goals / Non-Goals

**Goals**
- One core function for a note's canonical link and label, used by every surface the plugin draws.
- The surfaces in the brief (Decision 1) show the label as a link, without `.md`, and tell same-named notes apart.
- Core stays free of Obsidian (ADR 0011); notices and DOM are built in `src/ui/`.

**Non-Goals**
- Replies, reasoning, todos (`note-link-replies`); text for the agent (`note-link-guidance`); creating from a link (`note-link-create`); the input (`note-link-input`).
- Logs: they keep the vault path (ADR 0031 point 4).
- Live redraw of labels already on screen (Decision 3).

## Decisions

### Decision 1: Scope picks (accepted by Christoph, BRIEF (rework) thread 2026-12-04 19:40Z)

Quoted: "all as recommended, plus links only to the agent and pick 2 as full-folder link with shortest-unique label" (Christoph, BRIEF (rework) thread 2026-12-04 19:40Z).

1. Four changes in this order: `note-link-display` (this one), `note-link-replies`, `note-link-guidance`, `note-link-create`; `note-link-input` follows them.
2. One note identity: canonical link `[[Folder/Sub/Note]]` (full path from the vault root, no `.md`), shown with the shortest unique label as alias (`[[Tools/File Formats/Pipapo|Pipapo]]`, or `[[Tools/File Formats/Pipapo|File Formats/Pipapo]]` when another `Pipapo` exists). Not Obsidian's "New link format". One core function computes both, also for a note that does not exist yet.
3. Surfaces: approval card main line and answered line; write card header (new note unresolved); undo notices (clickable link); "File not found"; the tool row's summary (replacing `noteNameOf`); context chips and labels under a sent message; anything else found. Found and added here: the restore chip (label as a link, with a separate restore button: Decision 5) and the queued message's selection label. Out: logs and text sent to the agent.
4. The tool row's IN (arguments as sent) and OUT (raw output) stay unmodified; the summary shows the link.
8. No library.

### Decision 2 (Q1): The formatter, `src/core/notes/note-identity.ts` (accepted by Christoph on 2026-12-04 ("all as recommended"))

A new core folder `src/core/notes/` (covered by the existing `src/core/**` lint block; no new top-level `src/` folder), because the identity serves chat-session, tool-permissions, vault-tools and vault-context alike and belongs to none of them.

```ts
export interface NoteIdentity {
  /** Full path from the vault root without `.md`, plus `#subpath` when given: the link target. */
  link: string;
  /** Shortest unique name; with a subpath `Label > Heading`. */
  label: string;
}

/** Index of note names; built from a list of note paths. Pure. */
export class NoteNameIndex {
  constructor(source: () => readonly string[], log: Log);
  /** Marks the index stale; the next identity() rebuilds it (Decision 3). */
  invalidate(): void;
  /** Whether a Markdown note is at `path` (case-insensitive), as of the last rebuild. */
  has(path: string): boolean;
  identity(path: string, subpath?: string): NoteIdentity;
}
/** Whether a path names a Markdown note (`.md`, any case). */
export function isNotePath(path: string): boolean;
```

**Label rule.** Split the path without `.md` into segments. For k = 1, 2, … take the last k segments; the label is the first suffix that no **other** indexed note ends with (whole segments, compared case-insensitively with `toLowerCase()`, as `getFirstLinkpathDest` matches). A note that is not in the index (a new note on the write card, a trashed note in a notice) is compared against all indexed notes the same way, so its label is unique against the vault as it is. When no suffix is unique, which happens only for a root note whose name a deeper note also ends with (`Plan.md` and `Archive/Plan.md`), the label is the full path, which for a root note is its name: `Plan`. The link target is always the full path, so the link is exact even then.

**Headings.** With a subpath (`#Goals`), the link is `Folder/Note#Goals` and the label `Note > Goals`, as Obsidian's reading view shows a heading link without alias. Block subpaths (`#^id`) show `Note > ^id`, as Obsidian does. No surface of this change passes a subpath yet (the card shows resolved notes, not headings); the rule is fixed now for `note-link-replies`.

**Non-notes.** `identity()` is only called for `.md` paths; callers check `isNotePath()`. Folders and other files keep their path (tool row: shortened path, as today).

### Decision 3 (Q2): Freshness and cost — a lazily rebuilt index (accepted by Christoph on 2026-12-04 ("all as recommended"))

`NoteNameIndex` keeps a map from lower-cased file name to the note paths with that name. It is built on first use from `VaultPort.notes()` and marked stale by `invalidate()`. `main.ts` registers Obsidian's vault `create`, `delete` and `rename` events (via `this.registerEvent`) and calls `invalidate()` on each; a burst of events (a folder move) costs one rebuild at the next draw, not one per event. A label lookup is then a map lookup plus a suffix check over the few notes of the same name, so a transcript with many rows stays cheap.

Rejected: computing on each render from `notes()` (O(notes) per label; a 10,000-note vault and a long transcript would scan the vault hundreds of times per redraw); an index updated incrementally per event (more code, same result for the user).

**Already-rendered labels** keep what they showed until that surface is drawn again (a re-render, reopening the conversation, a new chip row), as Obsidian's own views and the existing rule for the resolved look ("reflect the vault when the message was shown"). A click always acts on the vault as it is (the link target is the full path, which does not change meaning when a same-named note appears). This is accepted by Christoph on 2026-12-04 ("all as recommended") as intended behaviour (gate P, Q-D); it is not a known gap.

### Decision 4 (Q3): The card's note path (accepted by Christoph on 2026-12-04 ("all as recommended"))

`ToolRule.describe()` returns `{ mainArg?, mainArgNote? }`. `mainArgNote` is the vault path of the note the main argument names, set only when the plugin is sure of it:
- `vault_read_note`, `vault_edit_note`: the path `notePathForDisplay` resolved, when it resolved **inside the scope** (a path argument normalized by the same scope check); absent when the argument is shown as written (nothing resolves, or the note is outside the scope, so the card never reveals that path, ADR 0031 point 2).
- `vault_create_note`: the normalized `path` argument when it is a `.md` path inside the scope (a new note: unresolved look).
- `vault_list_folder`, `vault_search_notes`, every non-plugin tool: absent.

`mainArgNote` flows `PermissionAsk` → `PermissionCardData` (`toCardData`) → `PermissionItem` (reducer), **not saved**, like `mainArg`. `mainArg` stays the path, so the broker's log lines are unchanged.

The renderer: with `mainArgNote`, the card's main line is the note link (label as text) instead of the `<pre>` path, and the "Allowed once" line ends with the same link. The Arguments section still shows the raw JSON. Without it, both show `mainArg` as plain text, no link; for a **vault tool** (`vault_` prefix) the renderer strips a trailing `.md` (any case, `/\.md$/i`) first, so a path outside the scope, a link to nothing or a missing path reads `Projects/Plan`, not `Projects/Plan.md` (gate P, Q-C, accepted by Christoph on 2026-12-04 ("all as recommended")). Other tools' main arguments (a URL) show as today. `mainArg` itself stays as written: the strip happens only in the renderer, so the broker's log lines are unchanged. A saved card from before this change (or after it) has neither field, so its line reads `Allowed once: <tool>` as today.

The write card header uses `diff.path` (the planned path, always a vault path): `<link> · new note · 5 lines` or `<link> · 2 lines removed, 3 added`; a new note's link has the unresolved look. Exact texts for the spec scenarios: `Plan · 2 lines removed, 2 added`, `Ideas · new note · 5 lines`.

**One line is singular (UPDATE-3, G2, accepted by Christoph on 2026-12-04, gate V: "G2 fix").** The header counted `1 lines` (wording from 3018763, before this change). "line" is singular when its count is exactly 1, plural otherwise (0 included); "added" has no noun and stays as is. Exact texts: `Ideas · new note · 1 line`, `Plan · 1 line removed, 1 added`, `Plan · 1 line removed, 3 added`, `Plan · 2 lines removed, 1 added`, `Plan · 0 lines removed, 1 added`, next to the existing `Plan · 2 lines removed, 2 added` and `Ideas · new note · 5 lines`. One helper in `permission.ts` (`lines(n)` → `1 line` / `<n> lines`, with `fmt`) builds both texts. No spec scenario changes: the vault-tools requirement says "the number of lines" and the literal texts stay here (gate P, F-A). The "Too large to show as a diff: X → Y lines." line is not part of G2 and stays as it is.

### Decision 5 (Q5): One UI element, `noteIdentityLinkEl` in `src/ui/chat/note-links.ts` (accepted by Christoph on 2026-12-04 ("all as recommended"))

```ts
/**
 * A note as the plugin shows it: its label, linking to its full path; unresolved when it
 * does not exist. `path` is the note's vault path with `.md`.
 */
export function noteIdentityLinkEl(identity: NoteIdentity, path: string, exists: boolean): HTMLElement;
```

It reuses `noteLinkEl(identity.link, identity.label)` (so `data-href`/`href` are the canonical link, the full path without `.md`, and `NoteActions` handles Cmd/Ctrl-click, middle click and hover preview as for reply links) and adds `is-unresolved` when `!exists`.

**The no-create mark (UPDATE-2, F-E and F-G).** Every `noteIdentityLinkEl` also carries `data-note-path="<vault path with .md>"`, on every surface (cards, write card header, tool row, chips, restore chip, labels, queued selection, notices). It is both the no-create mark and how a click finds the note: the canonical link has no `.md`, so for a note whose name has dots (`Journal/2026.12.04.md` → `Journal/2026.12.04`) it cannot be turned back into a path by `vaultPathCandidates` (which adds `.md` only when the last segment has no dot), and it cannot tell a note from another file. `NoteActions.open` handles a link with `data-note-path` before anything else:
- it checks **at click time** whether a file is at that path (`app.vault.getFileByPath(path)`, read live, not the name index, which may be stale), so a note created or restored after the link was drawn opens, and one deleted after it was drawn does not;
- when the note exists, it opens that vault path (`workspace.openLinkText(path, '', Keymap.isModEvent(event))`), Cmd/Ctrl or a middle click in a new tab;
- when it does not, it never calls `openLinkText` (which would create the note), shows `Note not found: <label>` as plain text, with `<label>` the resolver's `noteIdentity(path).label` at click time, and logs the existing debug line `Tool path not found` with the path.

The hover preview keeps using `data-href` (the canonical link; Obsidian resolves a link without `.md`, dots included). `data-tool-path` stays only on a tool row's link to a file that is not a note (`toolPathLinkEl`, unchanged: `vaultPathOf` at click time, `File not found: <path>` when gone). A note's tool row link carries `data-note-path` instead, never both. A plain reply link (no mark) keeps today's behaviour, out of this change. Both marks are implementation details of accepted Decisions 5 and 6, not a new decision.

`NoteResolver` (`src/ui/chat/context.ts`) gains `noteIdentity(path, subpath?)` and `noteExists(path)`, backed by the plugin's single `NoteNameIndex`; `noteExists` gives the look when the link is drawn, the click checks again as above. Without a resolver (previews), surfaces show the file name without `.md` as text: no link, as other links there today.

Users:
- approval card main line and answered line, write card header (Decision 4);
- tool row summary (`data-note-path` from the resolved vault path; replaces `noteNameOf`; non-notes unchanged, with `data-tool-path`); a path to a note that does not exist: see "The tool row's note that does not exist" below;
- labels under a sent message (link target changes from `Folder/Note.md` to `Folder/Note`; text from `name` to label, recomputed from the saved `path` at draw time; `· lines a-b` stays, e.g. `Ideas · lines 3-8`);
- queued message's selection: `📎 <link> — preview…`;
- chips: the note part of the chip text becomes the link (`<link> · 3 lines selected`, `<link> · reference`); the close button stays. The selection chip ("Send to Copilot Chat") names its source note the same way. The chip row is outside the messages container, so the chat view registers the same `NoteActions.open`/`preview` handlers on the chip row element;
- the restore chip looks like a normal chip (gate P, Q-B, accepted by Christoph on 2026-12-04 ("all as recommended")): a `div.copilot-context-chip.is-restore` holding the note's label as `noteIdentityLinkEl` (click and Cmd/Ctrl-click open the note, through the chip row's `NoteActions` handlers) and a separate `+` button (`clickable-icon`, `aria-label` `Add <label> to the context`) that calls `restoreActive()`. A click on the link does not restore. No link sits inside a button, so both stay accessible. To build the link, `ChipRowState.removedActive` becomes `{ path, name } | null` (was the name only); `ChatContext.refresh()` (`src/ui/chat/chat-context.ts` 100) sets it from the active note's `path` and `name`.

**The tool row's note that does not exist (UPDATE-3, G1, accepted by Christoph on 2026-12-04, gate V: "G1 fix").** `ToolView.pathTarget` (`src/ui/chat/renderers/blocks.ts`) found only existing files, so a `vault_create_note` row (running, waiting for its card, denied, refused, failed) and an agent's path to a missing note showed `Ideas/New.md` as text. Now, when `mainArgIsPath` is set, the argument is not in `[[…]]` and `vaultPathOf` finds no file, the row asks the resolver:

```ts
/**
 * For a tool's path argument that names no existing file: the vault path of the note it
 * names, when it is a `.md` path inside the vault folder (vault-relative, or absolute under
 * the vault's base path, as `vaultPathOf` maps it; no `..` segment), and whether the vault
 * tools' scope allows it. Else null (outside the vault folder, not `.md`, a `[[…]]` link).
 */
missingNote(arg: string): { path: string; inScope: boolean } | null;
```

`NoteResolver` (`src/ui/chat/context.ts`) gains it; `NoteActions.resolver()` implements it with the candidates of `vaultPathCandidates` (the first one ending in `.md`, any case) and `inScope` from the vault tools' scope check without a log line (`VaultToolsService.canReadNote(path)`, which runs `checkPath(path, 'note', scope)`), reached through the chat view's host like `noteNames()`. Without the vault tools service (or without a resolver) the row keeps today's text. The fake resolvers in `tests/helpers/` gain it.

- `inScope`: the row shows `noteIdentityLinkEl(noteIdentity(path), path, false)`: the label in the unresolved look, `data-note-path` set to the path, as the write card header does for a new note. A click runs the `data-note-path` rule (Decision 5): `Note not found: <label>` and nothing created, or the note opens if it exists by then. Since the target is resolved on each update, the update that ends the call (the note was created) shows the resolved link; a denied, refused or failed call keeps the unresolved link. Exact texts: the row `New` (unresolved) for `Ideas/New.md`; its click `Note not found: New`.
- not `inScope` (outside "Allowed folders", `.trash`, the config folder): the row's text without a trailing `.md` (any case, `/\.md$/i`), no link, the same rule as the card's first line (Decision 4, Q-C). Exact text: `.trash/Old` for `.trash/Old.md`; a longer path keeps its shortening, e.g. `…/Archive/Old` for `Projects/2025/Archive/Old.md`.
- null: today's behaviour. A path outside the vault folder shows its shortened path as text; a non-note file that does not exist shows as text; `[[Missing]]` (a link that resolves to nothing) stays `[[Missing]]` as text (Proposed: its text has no `.md`, so it does not break the rule "users never see `.md`", and a link with no target path would have nothing to put in `data-note-path`; `note-link-create` may revisit it).
- The expanded IN shows the argument as written, as text (no link for a note that does not exist); OUT is unchanged.

The shape of `missingNote` and its wiring are implementation choices of this item (Proposed); the behaviour above is what Christoph accepted.

### Decision 6 (Q4): Notices with a note link (accepted by Christoph on 2026-12-04 ("all as recommended"))

Core keeps the wording and returns parts instead of a string:

```ts
export type NoticePart = string | { note: string };      // note: a vault path
export function undoNoticeParts(outcome: UndoOutcome | null): NoticePart[];
```

`undoNoticeText` is removed (its two callers move to the parts). Texts, with `<N>` the note:
- `Undid the agent's edit of <N>.` · `Moved <N> to the trash.` · `Could not undo the edit of <N>. See the log.` · `<N> changed since the agent's edit; not undone.` · `<N> no longer exists; not undone.` (the other texts unchanged).

The UI builds the notice in `src/ui/chat/note-notice.ts`:

```ts
export function showNoteNotice(parts: NoticePart[], deps: { identity, exists, open(link, newTab), log }): void;
```

It builds a `DocumentFragment` (Obsidian's `Notice` accepts one): text parts as text; every note part as `noteIdentityLinkEl` (so it carries `data-note-path`, Decision 5), in the unresolved look when the note does not exist at build time (trashed, missing). The link has its own click listener (a notice is outside the chat view, so the delegated handler does not reach it; no hover preview, as notices close on their own). The listener follows the same rule as `NoteActions.open` for `data-note-path` (Decision 5): it checks whether a file is at the note's vault path **at click time** (`deps.exists`, read live from the vault), not only at build time; when it exists, it calls `open(path, Keymap.isModEvent(e))` with the vault path, not the canonical link (dotted names); when it does not, it never creates it (that would undo the user's undo) and shows `Note not found: <label>` as plain text. That notice is itself plain text. If building the fragment throws, it logs an error and shows the same parts as plain text with labels replaced by the path without `.md` (Decision 7). This replaces the earlier pick of plain text for a gone note (gate P, Q-A, accepted by Christoph on 2026-12-04 ("all as recommended")).

Exact texts for the spec scenarios: `Undid the agent's edit of Plan.`, `Moved Ideas to the trash.`, `Plan changed since the agent's edit; not undone.`, `Ideas no longer exists; not undone.`, `Note not found: Ideas`.

`UndoHost.notify(text)` becomes `notify(parts)`; `undoHostFor` and `main.ts`'s `undoLastAgentEdit` call `showNoteNotice`.

**"File not found".** Which notice a gone file gives is decided by the link's mark, not by its target (UPDATE-2, F-G): a `data-note-path` link (every note link of Decision 5, the tool row's included) gives `Note not found: <label>` in plain text (the note is gone, and the rule "never create a file" holds), e.g. `Note not found: today`, also for a dotted name (`Note not found: 2026.12.04`); a `data-tool-path` link (a file that is not a note) gives `File not found: <path>` as today, e.g. `File not found: assets/photo.png`. Same debug log line as today for both.

### Decision 7: Log points (accepted by Christoph on 2026-12-04 ("all as recommended"))

| Source | Level | Text | Details | Redaction | Where | Test |
| --- | --- | --- | --- | --- | --- | --- |
| `chat-session` | debug | `Note name index rebuilt` | `{ notes: <count> }` | count only, no paths | `src/core/notes/note-identity.ts` (rebuild) | `tests/note-identity.test.cjs`, recording Log: one line per rebuild, none for a second lookup, one again after `invalidate()` |
| `chat-session` (chat views) / `vault-tools` (command) | error | `A notice with a note link could not be shown` | the error | no path in the text; error passed as detail | `src/ui/chat/note-notice.ts` | `tests/note-notice.test.cjs`, recording Log and a throwing identity: error logged, plain-text notice shown |

The existing debug line `Tool path not found` (`note-actions.ts` 84) is unchanged.

### Decision 8: Libraries considered (accepted by Christoph on 2026-12-04 ("all as recommended"))

None used. Checked: Obsidian's `metadataCache.fileToLinktext(file, sourcePath, omitMdExtension)` follows the user's "New link format" (shortest, relative or absolute) and the source note, so it cannot give "the shortest unique name regardless of that setting" and has no way to compute a label for a note that does not exist; `generateMarkdownLink` adds the same dependency plus Markdown vs wiki format. No npm package does Obsidian-style suffix uniqueness; the rule is a few lines.

### Decision 9: ADR 0032 (accepted by Christoph on 2026-12-04 ("all as recommended"))

[ADR 0032](../../../docs/adr/0032-a-note-has-one-canonical-link-and-is-shown-by-its-shortest-unique-label.md), "A note has one canonical link and is shown by its shortest unique label", **Accepted** by Christoph on 2026-12-04 ("all as recommended", gate P, Q-E). It records Christoph's decision (Decision 1 pick 2) and the constraints for the later note-link changes; it amends ADR 0031 point 3 only for what the user sees.

## Evidence

Requirement, code today, code planned, test (existing, or added first in task 1.1).

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| tool-permissions: card main line | `src/ui/chat/renderers/permission.ts:201` `<pre>` `mainArg` | same file, `noteIdentityLinkEl` when `mainArgNote`; else a vault tool's `mainArg` without `.md`, as text | `tests/permission-card.test.cjs:70` (URL); add a read-note card case (1.1) |
| tool-permissions: answered line | `permission.ts:55` `${label}: ${name} ${mainArg}` | same, link appended | `tests/permission-card.test.cjs:183`; add a vault-tool line (1.1) |
| tool-permissions: describe → card | `src/core/vault-tools/service.ts:123`, `write-tools.ts:53`, `src/core/permissions/card.ts:39` | `mainArgNote` through `types.ts`, `card.ts`, `reducer.ts:387` | `tests/vault-tools-service.test.cjs` (describe); add card-data case |
| vault-tools: write card header | `permission.ts:285-286` `${diff.path} · new note · …` | same, link + text | `tests/permission-diff.test.cjs:63` |
| vault-tools: undo notices | `src/core/vault-tools/journal.ts:61` `undoNoticeText` | `undoNoticeParts` + `src/ui/chat/note-notice.ts` (link always; existence checked at click) | `tests/vault-undo-journal.test.cjs:45,56`; `tests/vault-undo-card.test.cjs` |
| vault-tools: command notice | `src/main.ts:655` | `showNoteNotice` | `tests/plugin-load.test.cjs` (command); add notice text case (1.1) |
| chat-session: File not found | `src/ui/chat/note-actions.ts:83` | same, `Note not found: <label>` for a `data-note-path` link | `tests/note-actions.test.cjs:49`, `tests/chat-turns.test.cjs:1418` |
| chat-session: no-create on every surface | `note-actions.ts:69-72,91` (plain link → `openLinkText`, creates a missing note); `vaultPathCandidates` `src/core/chat/note-links.ts:137` (no `.md` for a dotted name) | `data-note-path` checked at click time in `NoteActions.open` and `note-notice.ts` (Decision 5) | `tests/note-actions.test.cjs`, `tests/note-links.test.cjs` (3.1, 5.3, 6.1) |
| chat-session: tool row name | `src/ui/chat/renderers/blocks.ts:176,290` `noteNameOf` | same file, `noteIdentity` | `tests/chat-turns.test.cjs` (data-tool-path rows, ~1405) |
| chat-session: tool row, note that does not exist (G1) | `blocks.ts:193-197` `pathTarget` → null → `Row.set` shows the summary text with `.md` | `NoteResolver.missingNote` (`context.ts`, `note-actions.ts`, scope via `VaultToolsService.canReadNote`, `src/core/vault-tools/service.ts:91`); unresolved `noteIdentityLinkEl` or text without `.md` | `tests/chat-turns.test.cjs`, `tests/note-actions.test.cjs` (6.3) |
| vault-tools: write card line counts (G2) | `src/ui/chat/renderers/permission.ts:322-324` `${fmt(n)} lines` | same file, `lines(n)` | `tests/permission-diff.test.cjs` (4.3) |
| vault-context: chips | `src/ui/chat/context-chips.ts:31-44` `chipText` | label link in the chip | `tests/context-chips.test.cjs` |
| vault-context: restore chip | `context-chips.ts:22-23,80-87`, `chat-context.ts:100` | label link + separate `+` button; `removedActive: { path, name }` | `tests/context-chips.test.cjs` (`is-restore`) |
| vault-context: selection chip | `context-chips.ts:31-44` (`origin === 'pinned'`), `selection-label.ts:11` | label link for the source note | `tests/context-chips.test.cjs` |
| vault-context: labels | `src/ui/chat/context-labels.ts:25,75` | label text, link to full path | `tests/message-view.test.cjs` (`copilot-message-context`) |
| chat-session (queue): selection | `src/ui/chat/queued-messages.ts:47`, `selection-label.ts:11` | link for the note part | `tests/queued-messages.test.cjs` |
| new: label rule | — | `src/core/notes/note-identity.ts` | new `tests/note-identity.test.cjs` |

## Risks / Trade-offs

- **Stale labels on screen** after a same-named note appears (Decision 3). Accepted by Christoph on 2026-12-04 ("all as recommended") as intended, Obsidian-like behaviour; the click stays exact because the target is the full path.
- **Root note ambiguity**: `Plan.md` at the root shows `Plan` even when `Archive/Plan.md` exists (that one shows `Archive/Plan`). The two still look different, and the link is exact.
- **Index rebuild cost** on large vaults after a burst of renames: one O(notes) pass at the next draw, logged at debug with the count.
- **Card main line no longer shows the path** for vault tools: the full path is still in the Arguments section and in the link's hover preview. Christoph's rule ("users never see `.md`") wins over showing it.
- **Notices for trashed or missing notes** show an unresolved link that never creates the note (Decision 6): a click says `Note not found: <label>`. Clicking it when the note came back (restored from the trash) opens it, because existence is checked at click time.
