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

### Decision 5 (Q5): One UI element, `noteIdentityLinkEl` in `src/ui/chat/note-links.ts` (accepted by Christoph on 2026-12-04 ("all as recommended"))

```ts
/** A note as the plugin shows it: its label, linking to its full path; unresolved when it does not exist. */
export function noteIdentityLinkEl(identity: NoteIdentity, exists: boolean, opts?: { toolPath?: boolean }): HTMLElement;
```

It reuses `noteLinkEl(identity.link, identity.label)` (so `data-href`/`href` are the full path and `NoteActions` handles click, Cmd/Ctrl-click, middle click and hover preview exactly as for reply links) and adds `is-unresolved` when `!exists`. `toolPath` adds `data-tool-path`, so a tool row's link never creates a file (unchanged rule).

`NoteResolver` (`src/ui/chat/context.ts`) gains `noteIdentity(path, subpath?)` and `noteExists(path)`, backed by the plugin's single `NoteNameIndex`. Without a resolver (previews), surfaces show the file name without `.md` as text: no link, as other links there today.

Users:
- approval card main line and answered line, write card header (Decision 4);
- tool row summary (`toolPath: true`; replaces `noteNameOf`; non-notes unchanged);
- labels under a sent message (link target changes from `Folder/Note.md` to `Folder/Note`; text from `name` to label, recomputed from the saved `path` at draw time; `· lines a-b` stays, e.g. `Ideas · lines 3-8`);
- queued message's selection: `📎 <link> — preview…`;
- chips: the note part of the chip text becomes the link (`<link> · 3 lines selected`, `<link> · reference`); the close button stays. The selection chip ("Send to Copilot Chat") names its source note the same way. The chip row is outside the messages container, so the chat view registers the same `NoteActions.open`/`preview` handlers on the chip row element;
- the restore chip looks like a normal chip (gate P, Q-B, accepted by Christoph on 2026-12-04 ("all as recommended")): a `div.copilot-context-chip.is-restore` holding the note's label as `noteIdentityLinkEl` (click and Cmd/Ctrl-click open the note, through the chip row's `NoteActions` handlers) and a separate `+` button (`clickable-icon`, `aria-label` `Add <label> to the context`) that calls `restoreActive()`. A click on the link does not restore. No link sits inside a button, so both stay accessible. To build the link, `ChipRowState.removedActive` becomes `{ path, name } | null` (was the name only); `ChatContext.refresh()` (`src/ui/chat/chat-context.ts` 100) sets it from the active note's `path` and `name`.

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

It builds a `DocumentFragment` (Obsidian's `Notice` accepts one): text parts as text; every note part as `noteIdentityLinkEl`, in the unresolved look when the note does not exist at build time (trashed, missing). The link has its own click listener (a notice is outside the chat view, so the delegated handler does not reach it; no hover preview, as notices close on their own). The listener checks whether the note exists **at click time**, not only at build time: when it exists, it calls `workspace.openLinkText(link, '', Keymap.isModEvent(e))`; when it does not, it never creates it (that would undo the user's undo) and shows `Note not found: <label>` as plain text, the same text and no-create rule as a tool row's `data-tool-path` link. That notice is itself plain text. If building the fragment throws, it logs an error and shows the same parts as plain text with labels replaced by the path without `.md` (Decision 7). This replaces the earlier pick of plain text for a gone note (gate P, Q-A, accepted by Christoph on 2026-12-04 ("all as recommended")).

Exact texts for the spec scenarios: `Undid the agent's edit of Plan.`, `Moved Ideas to the trash.`, `Plan changed since the agent's edit; not undone.`, `Ideas no longer exists; not undone.`, `Note not found: Ideas`.

`UndoHost.notify(text)` becomes `notify(parts)`; `undoHostFor` and `main.ts`'s `undoLastAgentEdit` call `showNoteNotice`.

**"File not found".** `NoteActions.open` for a `data-tool-path` link whose file is gone: for a `.md` path, `Note not found: <label>` in plain text (the note is gone, and the rule "never create a file" holds), e.g. `Note not found: today`; for another file, `File not found: <path>` as today, e.g. `File not found: assets/photo.png`. Same debug log line as today.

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
| chat-session: File not found | `src/ui/chat/note-actions.ts:83` | same, `Note not found: <label>` for `.md` | `tests/note-actions.test.cjs:49`, `tests/chat-turns.test.cjs:1418` |
| chat-session: tool row name | `src/ui/chat/renderers/blocks.ts:176,290` `noteNameOf` | same file, `noteIdentity` | `tests/chat-turns.test.cjs` (data-tool-path rows, ~1405) |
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
