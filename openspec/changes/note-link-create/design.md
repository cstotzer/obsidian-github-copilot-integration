# Design: note-link-create

## Context

See proposal.md for why. The current state this design builds on (read on `release/1.5` at `e4544d2`, the `note-link-guidance` merge):

- **The create tool.** `src/core/vault-tools/plan.ts` `planCreate` takes `args.path` through `checkScoped(…, 'note')` (`scope.ts` `checkPath`): a raw argument without `.md` fails the `markdown` rule, so `[[Ideas]]` gets "vault tools read and write Markdown notes (`.md`) only". Then: exists (`stat`), exists with another case (`findIgnoringCase`), each parent folder absent / a folder / refused. `write-tools.ts` `createNoteTool` has a `path` schema with `pattern: '\\.[mM][dD]$'` and a path-only description (ADR 0034 point 3 exception). Its `describe()` runs `checkPath` on the raw argument. `applyPlan` writes `plan.path` through `VaultPort.createIfAbsent` (creates missing parents) and logs `Write applied: vault_create_note <path> (new, N characters)` at info.
- **Link parsing.** `note-ref.ts` `parseNoteArg(raw, isPath)` tells a path from a link (`[[…]]` always a link; `.md` or `isPath` → path; else link text) and splits `linkpath`, `subpath` (heading / block) and drops display text. `resolveNoteArg` resolves through `VaultPort.resolveLink` (`getFirstLinkpathDest(linkpath, '')`) and checks the scope on the resolved note (ADR 0031 point 2).
- **The port.** `src/core/ports/vault.ts` has no notion of where new notes go. The adapter (`src/adapters/obsidian/vault.ts`) holds `app.fileManager` already (for `trashFile`).
- **The chat's own create.** `src/ui/chat/note-actions.ts` `open()` sends an agent's link to `workspace.openLinkText(linktext, '', newTab)`; Obsidian creates a missing note. A `data-note-path` element (cards, notices, tool row, chips, labels, and since `note-link-replies` the links in reasoning and todo items) opens only an existing note and otherwise shows "Note not found: <label>".
- **The tool row.** `src/ui/chat/renderers/blocks.ts` `ToolBlock.update` links the main argument: `pathTarget` resolves a wrapped `[[…]]` only to a note that exists; `missingNote` skips a wrapped link, and a bare `Ideas` has no `.md` candidate. So a create given `[[Ideas]]` shows the raw `[[Ideas]]` text and no link while the note does not exist (before Allow, after Deny, after a refusal); a path shows the unresolved label (`note-link-display` Decision 5). The card's resolved path (`mainArgNote`) lives only on the `PermissionItem`, not on the `ToolItem`.
- **The card.** `src/ui/chat/renderers/permission.ts` `renderDiff` writes `<label link> · new note · N lines` for a new note (`noteLink(header, ctx, diff.path)`; the label alone does not say which folder).
- **Obsidian's behaviour**, read in the Obsidian 1.15.1 app bundle (`obsidian-1.15.1.asar`, minified; to be confirmed in the dev Obsidian, task 4.3):
  - `fileManager.createNewMarkdownFileFromLinktext(linktext, sourcePath)`: if `linktext` contains `/`, the parent is the vault root and the whole link text is the path from the root; otherwise the parent is `getNewFileParent(sourcePath, linktext)`. Then `createNewFile` drops a trailing `.md`, normalizes, takes `vault.getAvailablePath(…)` (adds " 1" when the path is taken) and creates missing folders (`getOrCreateFolder`, which reuses a folder of another case).
  - `getNewFileParent` for Markdown reads `newFileLocation`: `"folder"` → `newFileFolderPath` if that folder exists, else the root; `"current"` → the folder of `sourcePath` if it exists, else the root; `"root"` → the root. With `sourcePath = ''` "Same folder as current file" gives the root.

## Goals / Non-Goals

**Goals:**
- A create link lands where a click on the same link in the chat would create it, so the agent and the user agree on where "new notes" go.
- Every check runs in core on the final path, as for reads (ADR 0031 point 2); the adapter only answers "which folder".
- The user sees the folder before approving.
- One click behaviour for a missing note in agent text (reply, reasoning, todo).

**Non-Goals:**
- No other tool changes its arguments; no move or rename.
- No renaming on a clash (Obsidian's " 1" suffix): the tool refuses an existing note instead, as today.
- No change to cards' storage, the undo journal or log lines keeping paths (ADR 0031 point 4).

## Decisions

### Decision 1: Accepted scope (accepted by Christoph)

From "Christoph, BRIEF (rework) thread 2026-12-04 19:40Z, picks 9, 10, 11" ("all as recommended, plus links only to the agent and pick 2 as full-folder link with shortest-unique label"):

- **Pick 9, where the note goes.** A link without a folder goes to `fileManager.getNewFileParent('')`: the place a click on that link in the chat would create it. A link with a folder part creates the note at that path from the vault root. "Allowed folders" are checked on the resulting path. A note that already exists is refused, as today.
- **Pick 10, ADR.** A new ADR amends ADR 0031 point 1 so the create tool accepts a link, drafted Proposed and accepted at gate P (Decision 9).
- **Pick 11, log point.** `vault-tools`, info: the created path and which folder rule placed it (Decision 8).
- The tool's description and its result follow the agent-facing link form of `note-link-guidance` (ADR 0034); the card follows `note-link-display` (ADR 0032). Paths keep working as before.

From "Christoph, `note-link-replies` gate P round 2, 2026-12-04 21:37Z, D1" ("all picks"): "In a reply the click creates the note …; `note-link-create` makes both the same." Which way is Decision 7 (Q6).

From "Christoph, gate P of note-link-create, 2026-12-04 23:30Z": **"All as recommended"**. This accepts Q1 to Q6 (Decisions 2 to 7), the log points (Decision 8), ADR 0035 (Decision 9), the texts for the agent (Decision 10), the gate P finding F1 fixed in this change (Decision 11) and the rewording of one scenario (F2).

### Decision 2 (Q1): The port method `newNoteFolder()` (accepted by Christoph on 2026-12-04)

```ts
/**
 * The folder Obsidian creates a note in when a link without a folder is
 * followed from no note (fileManager.getNewFileParent('')): its vault path,
 * '' for the root. Read on each call, so a changed setting applies at once.
 */
newNoteFolder(): string;
```

Adapter: `const folder = this.app.fileManager.getNewFileParent(''); return folder.isRoot() ? '' : folder.path;` (`getNewFileParent` since Obsidian 1.1.13). `manifest.json` still says `minAppVersion` 0.16.3, but the plugin already calls newer API (`vault.getFileByPath`, 1.5.7, in `note-actions.ts`), so no fallback is added; the stale `minAppVersion` is listed as a found gap, not fixed here (versions are not bumped inside a change). A throwing `newNoteFolder()` is caught in `planCreate`: the call fails (not a refusal) with the text and error line of Decision 8, and no card opens.

What each setting gives with source `''`, from the code read above:

| "Default location for new notes" | `newNoteFolder()` | A click on `[[Ideas]]` in the chat |
| --- | --- | --- |
| Vault folder | `''` | root |
| In the folder specified below (`Inbox`, exists) | `'Inbox'` | `Inbox/` |
| In the folder specified below (folder missing) | `''` | root |
| Same folder as current file | `''` (no source note) | root (`openLinkText(…, '')`) |

So it matches a click in the chat in every case: both pass source `''`. Task 4.3 confirms the "Same folder" and "specified folder" rows in the dev Obsidian.

Alternatives: `newNoteFolder(linkpath)` passing the name as `newFilePath` (only selects the creator by extension, always Markdown here); a source note (the active note) for "Same folder" — would differ from the chat's click and make the result depend on what is open; the adapter building the whole path (moves checks out of core, against ADR 0011).

### Decision 3 (Q2): Link parts and links that name a note (accepted by Christoph on 2026-12-04)

`parseNoteArg` is reused with a create-specific path test: a wrapped `[[…]]` is a link; an argument ending in `.md` is a path; an argument a location rule refuses (absolute, `..`, config folder, trash) is a path, so today's refusals stay word for word; anything else is link text (`Ideas`, `Projects/Ideas`). Unlike the read and edit tools, "names an existing entry" does not make it a path: a link's target always gets `.md`, so `Projects` (a folder) names the note `Projects.md` (in the new-note folder), as in Obsidian.

- **Display text** (`[[Ideas|my ideas]]`) is dropped, as for every note tool (ADR 0031 point 1).
- **A heading or block part** (`[[Ideas#Goals]]`, `[[Ideas#^b1]]`) is refused before anything is placed, reason "link with heading" (warn), text: "a new note's link takes no heading or block; give `[[Ideas]]` and write the heading into the content". Obsidian would drop it silently; a refusal costs one retry and avoids a note the agent believes has a section it never wrote.
- **A link without a note name** (`[[]]`, `[[#Goals]]`) is refused as invalid arguments, as in `resolveNoteArg`.
- **A leading `/`** (`[[/Ideas]]`) is dropped, as Obsidian's normalization does: it names the root (`Ideas.md`), not an absolute path. A bare unwrapped `/Ideas` stays a path and is refused as absolute (location rule, as today).
- **A link that already names a file.** Before placing, the link is resolved as Obsidian would (`port.resolveLink(linkpath)`): Obsidian would open that file, not create one, so the create is refused, reason "link names a note" (warn), and nothing is placed:
  - the file is a note inside the scope: "`[[Ideas]]` already names `[[Projects/Ideas]]`. Use vault_edit_note to change it, or give a link with another folder for a new note";
  - the file is a note outside the scope: "`[[Ideas]]` already names a note outside the folders the user allows: `Projects`" (no path, no full link; ADR 0031 point 2); the existence is revealed, as ADR 0031 Consequences accept;
  - the file is not a note: the `markdown` rule's wording.
  The warn line names the link's note part and the resolved path (`[[Ideas]] → Projects/Ideas.md`; logs keep paths).

  (The links in the texts above appear without backticks in the real refusals, per ADR 0034 point 1.)

Alternatives: drop heading and block parts (Obsidian's behaviour; silent); skip resolution and only check the built path (a create of `[[Ideas]]` beside an existing `Projects/Ideas.md` would make every `[[Ideas]]` ambiguous, and a chat click on the same link would open the existing note, not the new one).

### Decision 4 (Q3): Order of checks, core and adapter (accepted by Christoph on 2026-12-04)

A new pure function in `src/core/vault-tools/note-ref.ts`:

```ts
export type NewNotePlacement = 'path' | 'link folder' | 'new-note location';

/** Where a create argument puts the note: its vault path before the scope check, or why it cannot be placed. */
export function placeNewNote(port: VaultPort, scope: ScopeContext, raw: unknown):
  | { ok: true; raw: string; placement: NewNotePlacement; link?: { logName: string } }
  | { ok: false; kind: 'invalid' | 'heading' | 'names a note'; result: ToolFailure; logLine?: string };
```

`planCreate` runs, in this order (steps 1 to 3 unchanged):

| # | Step | Where |
| --- | --- | --- |
| 1 | "Agents can change notes" off → refused | core, `refuseWriteWhenOff` |
| 2 | `content` type and size | core, `planCreate` |
| 3 | `path` missing or not a string → the `type` rule ("no vault path was given; give one such as `[[Folder/Note]]`") | core, `checkPath` |
| 4 | Parse: path or link; link parts (Decision 3) | core, `placeNewNote` |
| 5 | Link: resolve; a link that names a file → refused (Decision 3) | core; `port.resolveLink` |
| 6 | Place: a link with `/` → its text from the root (`link folder`); without → `port.newNoteFolder()` + `/` + text (`new-note location`); a path → as written (`path`) | core; `port.newNoteFolder` (adapter) |
| 7 | Add `.md` unless the text ends in `.md` (any case) | core |
| 8 | Normalize and check the scope on the final path: location rules, Markdown, "Allowed folders" | core, `checkScoped` → `checkPath` (port's `normalize`) |
| 9 | Exists, exists with another case, each parent folder (absent / folder / refused) | core, `planCreate` as today; `port.stat`, `port.findIgnoringCase` |
| 10 | At Allow once: setting and scope again, then `createIfAbsent` | core `applyPlan` as today; adapter writes |

Step 8 runs on the final path, so the scope check of a link equals that of the path it becomes, as for reads (ADR 0031 point 2). When step 8 refuses a `new-note location` path by "Allowed folders", the refusal adds a hint: "New notes without a folder go to `Inbox/`; give a link with a folder inside them, e.g. `[[Projects/Ideas]]`" (the first allowed folder and the link's name; `the vault root` instead of `Inbox/` when `newNoteFolder()` is `''`). It names a folder, not a note.

Alternatives: let the adapter place and normalize (Obsidian's own `createNewMarkdownFileFromLinktext`): no scope check before the write, no card preview, and the " 1" suffix on a clash.

### Decision 5 (Q4): The card carries the resolved path; its new-note line names the folder (accepted by Christoph on 2026-12-04)

- `prepare` stores the plan with the final path (step 8), as today: `PlannedWrite.path` is the vault path, `preview.path` the same. `PlannedWrite` gains `placement?: NewNotePlacement` (create only) for the info line (Decision 8). The handler writes `plan.path`, never re-placing the argument, so a setting changed while the card is open does not move the note (the scope is re-checked at the write, as today).
- `describe()` of the create rule calls `placeNewNote` and `checkPath` without logging and returns `{ mainArg: raw, mainArgNote: path }` when the final path passes the scope, else `{ mainArg: raw }` (never a path outside the scope, as for edit). A link that names a file gives `{ mainArg: raw }`.
- **Card.** `renderDiff` for `diff.before === null` writes `<label link> · new note in <folder> · N lines`, `<folder>` the parent folder path of `diff.path` (as text, not a link: folders stay paths, ADR 0034 point 2), or `· new note at the vault root · N lines`. Same for a path argument. The label stays the unresolved link of ADR 0032.

Alternatives: show the whole path in the header (shows `.md`, against Christoph's "users never see `.md`"); a separate "Location" row (more UI for one fact).

### Decision 6 (Q5): Missing folders are created (accepted by Christoph on 2026-12-04)

A link with a folder part whose folders are missing creates them with the note, as the path form does today (`createIfAbsent`) and as Obsidian's `getOrCreateFolder` does. A folder on the path that exists with another case stays refused (today's refusal "`projects/` exists with a different case; create the note under that folder"), unlike Obsidian, which reuses it: on a case-sensitive file system the agent's link would otherwise land in a folder it did not name, and the refusal is already specified. Creating folders is visible on the card (Decision 5: "new note in Some Folder").

Alternative: refuse missing folders for a link (Obsidian does not; the path form would differ from the link form).

### Decision 7 (Q6): A missing-note link in reasoning and todo items creates the note on click, as in a reply (accepted by Christoph on 2026-12-04)

Today a reply's unresolved link is Obsidian's own link and a click creates the note through `openLinkText(linktext, '')`, while the same note in reasoning or a todo item is the plugin's `data-note-path` element, which only says "Note not found". Pick: **agent text behaves as reading view everywhere**. `appendPlainWithNoteLinks` marks a missing note's element with `data-note-create` (only there; cards, notices, tool row, chips and labels never get it). `NoteActions.open` for a `note-path` link whose note is missing: with `data-note-create`, it calls `openLinkText(<the identity's link target, path without .md>, '', newTab)`, which creates the note where a reply's click would (a target with `/` from the root; a root-level name at the new-note location); without the mark, the notice as today. The existing debug line "Note link opened" logs it with `kind: 'note-path'`.

The chat-session requirement "A link to a note that does not exist never creates it" is unchanged: its surfaces (cards, notices, tool row, chips, labels, queued selection) do not include reasoning or todo items.

Alternatives: replies also only say "Note not found" (breaks "links in the chat behave as in Obsidian", and needs a click handler over Obsidian's own rendered links); leave the two different (Christoph's D1 asks this change to make them the same).

### Decision 8: Log points (accepted by Christoph on 2026-12-04; pick 11 accepted earlier)

| Source | Level | When | Text (no note text, no heading, no display text) |
| --- | --- | --- | --- |
| `vault-tools` | info | an applied create (pick 11) | `Write applied: vault_create_note Inbox/Ideas.md (new, 120 characters, placed by new-note location)`; `placed by` is `path`, `link folder` or `new-note location` |
| `vault-tools` | debug | a create link placed (step 6) | `Placed new note: vault_create_note [[Ideas]] → Inbox/Ideas.md (new-note location)` |
| `vault-tools` | warn | refused: a link that names a file | `Write refused (link names a note): vault_create_note [[Ideas]] → Projects/Ideas.md` |
| `vault-tools` | warn | refused: heading or block part | `Write refused (link with heading): vault_create_note [[Ideas#…]]` |
| `vault-tools` | warn | scope refusal of the final path | unchanged `Path refused (<rule>): vault_create_note <path>` from `checkScoped` |
| `vault-tools` | error | `newNoteFolder()` throws | `Finding the folder for new notes failed`, with the error as detail; the agent gets "Finding the folder for new notes failed inside the plugin. Tell the user; do not retry." |

Each line gets a unit test with the recording Log fake (`tests/helpers/recording-log.cjs`): source, level, text, and that the note text, a heading and display text appear in no line. No `chat-session` log point is added (Decision 7 reuses "Note link opened").

### Decision 9: ADR 0035 (accepted by Christoph on 2026-12-04)

[ADR 0035](../../../docs/adr/0035-the-create-tool-takes-a-note-link-and-places-it-as-obsidian-does.md), **Accepted** (Christoph, 2026-12-04, gate P: "All as recommended"): the create tool accepts a link and places it as Obsidian does for an unresolved link followed from no note; links in agent text create a missing note on click, plugin-named links never do. It amends ADR 0031 point 1, ADR 0034 point 3 and settles ADR 0033's open click question. UPDATE-1 set its status, the README row and the "Amended by 0035" lines in ADR 0031 (point 1), ADR 0033 (Consequences) and ADR 0034 (point 3); task 4.1 only checks them.

### Decision 10: Texts for the agent (accepted by Christoph on 2026-12-04)

- **Create description:** "Create a new note in the user's Obsidian vault, written in Obsidian Flavored Markdown. Give the new note as its link, e.g. `[[Projects/Ideas]]`: a link with folders creates the note there, with missing folders; a link without a folder, e.g. `[[Ideas]]`, puts it where the user's Obsidian creates new notes. A vault path works too. The user sees the full text and must approve it. Fails if the link already names a note; use vault_edit_note to change one."
- **`path` parameter:** no `pattern`; description "The new note: its link, e.g. `[[Projects/Ideas]]`, or its vault path."
- **Result:** unchanged, `Created [[Inbox/Ideas]] (120 characters).` — the full-folder link tells the agent where the note went.
- **Edit refusals** (`plan.ts`): "…, or vault_create_note with a path for a new note" → "…, or vault_create_note for a new note" (both places).
- **Refusals** of Decisions 3 and 4 as written there, through `refusal()` ("Not a user decision: …").

### Decision 11 (gate P F1): A create's tool row shows a link argument as the note's label (accepted by Christoph on 2026-12-04)

Christoph accepted fixing it here (gate P, "All as recommended", F1). The row of a create given a link (`[[Ideas]]`, bare `Ideas`) shows the note as the path form does today: the unresolved label, no brackets, no `.md`, no display text; a click says "Note not found" and never creates the note (ADR 0032; not a `data-note-create` element, Decision 7). Once the note exists the row links to it, as today.

- **Where the note comes from.** The card's resolved path (`mainArgNote`, Decision 5), so a link without a folder shows the note the card names (`Inbox/Ideas`). `ToolItem` gains `mainArgNote?: string`: the transcript reducer copies it from the permission event whose `toolCallId` names the call, whichever of the two items exists first, and it is saved with the tool item (a small vault path, like `mainArg`), so the row keeps the label after Deny and after a reload.
- **The row** (`ToolBlock.update`): a note that exists (`pathTarget`, unchanged) → the found link; else `mainArgNote` → `{ kind: 'missing', target: mainArgNote }`; else, for a path, `missingNote` as today; else, for a link argument without a card (refused before the card: names a note, heading, scope), the link's note part as plain text (`{ kind: 'plain' }`, text without brackets, display text or `.md`), as an out-of-scope path shows today. A refused link whose note exists keeps linking to it (`pathTarget`, unchanged). This plain-text case (UPDATE-1's pick P1) was accepted by Christoph on 2026-12-04, gate P round 2, 23:47Z: **"A"**. `describe` never gives `mainArgNote` for a path outside the scope (Decision 5), so the row never links a refused note.
- **IN** keeps the argument as written (`[[Ideas]]`), as for every tool (pick 4).
- No log point (a render detail); no setting.

Alternatives: resolve the link again in the renderer with `newNoteFolder()` (a setting changed after the card would show another folder than the card and the write); show `[[Ideas]]` as it is (the found gap).

### Libraries considered

None added. Obsidian's `fileManager.getNewFileParent` (public API since 1.1.13) gives the folder. Considered and not used: `fileManager.createNewMarkdownFileFromLinktext` (`openLinkText`'s own create; creates without the scope check or the card and renames on a clash) and reading `vault.getConfig('newFileLocation')` (undocumented API, and would copy Obsidian's fallbacks).

## Evidence: requirements touched and their tests

Tests first (task 1.1, 1.2) for every touched requirement; rows marked "exists" already have a test on `release/1.5`.

| Requirement / scenario | Today | New | Test |
| --- | --- | --- | --- |
| vault-tools "The agent creates a note…": create by path | exists | unchanged | `vault-write-plan.test.cjs` "create: a new note is planned…", `vault-write-tools.test.cjs` "create: the handler creates the note with its folders" |
| … the note exists | exists | unchanged | `vault-write-plan.test.cjs` "create: an existing note is refused…" |
| … scope (outside "Allowed folders") | exists | unchanged | `vault-write-plan.test.cjs` "create: content cap and type, a missing path, and the scope" |
| … a link without a folder | refused (`markdown`) | new-note folder (Decision 4) | `vault-write-plan.test.cjs` (fake `newNoteFolder` `''` and `'Inbox'`) |
| … a link with a folder (missing folders) | refused | created there (Decisions 4, 6) | `vault-write-plan.test.cjs`, `vault-write-tools.test.cjs` |
| … a link outside "Allowed folders" (with hint) | refused (`markdown`) | refused (`allowed`) + hint | `vault-write-plan.test.cjs` |
| … a link that names a note (in / out of scope / not a note) | refused (`markdown`) | refused (Decision 3) | `vault-write-plan.test.cjs` |
| … heading, block, display text, `[[]]`, `[[/Ideas]]`, bare `Projects` | refused | Decision 3 | `vault-note-ref.test.cjs` (`placeNewNote`) |
| … the description | path only | Decision 10 | `vault-write-tools.test.cjs` (replaces "the create description is unchanged") |
| describe of the create rule | path only (test exists, line 291) | Decision 5 | `vault-write-tools.test.cjs` |
| "Write cards name the note by its label": new note line | exists ("New · new note · 5 lines") | folder named (Decision 5) | `permission-diff.test.cjs` |
| "Vault writes are logged…": create info line | exists | `placed by …` (Decision 8) | `vault-write-tools.test.cjs`, `vault-write-plan.test.cjs` (debug/warn/error lines) |
| `VaultPort.newNoteFolder` | — | Decision 2 | `obsidian-vault-write.test.cjs` (fake `fileManager.getNewFileParent`: root, folder) |
| chat-session "Paths to missing notes…": reasoning / todo click | exists (notice, nothing created; `note-actions.test.cjs` line 256) | creates (Decision 7) | `note-actions.test.cjs`, `note-links-dom.test.cjs` (mark set only by `appendPlainWithNoteLinks`) |
| chat-session "A tool call's path to a note that does not exist shows the note's label": a create given a link | raw `[[Ideas]]` text until the note exists | unresolved label from the card's path (Decision 11) | `transcript-view.test.cjs` (row before Allow, after Deny, after a refusal, after reload); `transcript-reducer.test.cjs` (`mainArgNote` on the tool item) |
| chat-session "A link to a note that does not exist never creates it" | exists (`note-actions.test.cjs` line 130, 203) | unchanged | same tests stay green |

**Stays untested by automated tests (manual checks in task 4.3):** Obsidian's real `getNewFileParent` per setting, and that a chat click and the tool place a link without a folder in the same folder; the card and the tool row in the real Obsidian.

## Risks / Trade-offs

- **The placement depends on a user setting the agent cannot see** → the result names the full-folder link, and the card names the folder before approval.
- **Obsidian's internals were read from a minified bundle** → the rows of Decision 2 are re-checked in the dev Obsidian (task 4.3); a mismatch is a stop for an UPDATE.
- **A clash refuses where Obsidian renames** (`Ideas 1`) → intended: the agent gets "exists" and the edit tool pointer.
- **Revealing that a note of that name exists outside the scope** (Decision 3) → as accepted in ADR 0031 Consequences for reads.
- **A click in a todo item now creates a note** (Decision 7) → only for agent text, and only on the user's click, as a reply already does.
- **Names Obsidian refuses** (e.g. `:` on Windows, a trailing dot) → `vault.create` throws, the agent gets the existing `writeFailed` text and an error line; no check of our own (no home-made rules).
