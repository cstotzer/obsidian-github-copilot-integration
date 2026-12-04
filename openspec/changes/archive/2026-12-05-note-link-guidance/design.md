# Design: note-link-guidance

## Context

See proposal.md for why. The current state this design builds on (read on `release/1.5` at `09e0e55`):

- **Agent-facing note names.** `read-tools.ts` (read header `path · [[link]] · lines …`, list entries `path · [[link]]`), `search.ts` (`named()`), `write-tools.ts` (`Created <path> …`, `Edited <path>: …`), `results.ts` (refusal and error texts, most with the path in backticks), `plan.ts` (write refusals), `note-ref.ts` (`ambiguityClause`, same-name list in `linkOutsideScope`), `undo-notes.ts` (`… of <path>.`) and `vault-context/prompt.ts` (`where()`: `[[link]] (path, lines a-b)`). The link part comes from `VaultPort.linkTextOf`, Obsidian's shortest link text (ADR 0031 point 3).
- **Canonical link.** `src/core/notes/note-identity.ts` (`NoteNameIndex.identity`) already computes the user-facing link target as the full path without `.md` (ADR 0032); the agent-facing texts do not use it yet.
- **The rule.** `CHAT_NOTE_LINKS_INSTRUCTION` (`src/core/chat-session/session-manager.ts`) is conditional, recommends `[[Note]]`, and ends both chat system messages and the Notes Explorer's prompt (`notes-explorer.ts`). The system message follows the CLI's coding-agent prompt (`systemMessage.content`, append mode).
- **Hooks.** `src/adapters/sdk/copilot-runtime.ts` `sessionConfig()` sets `hooks.handlers.onPreToolUse` for chat sessions only; the same config serves create and resume. SDK 2.0.4 offers `onUserPromptSubmitted(input, { sessionId })` returning `{ modifiedPrompt?, additionalContext?, suppressOutput?, decision? }`; `input.agentId` is "Subagent actor ID, absent for root hooks" (`BaseHookInput`). The CLI emits `hook.start` / `hook.end` session events for every hook call; `src/adapters/sdk/session.ts` already drops them (its `default:` case) for `onPreToolUse` today.
- **What the user sees.** `note-link-display` and `note-link-replies` show the agent's full-folder links with the shortest unique label, and turn vault paths that still reach a reply into links. Tool IN and OUT stay raw (ADR 0032 point 4), so the OUT area will now show `[[Folder/Note]]` lines.

## Goals / Non-Goals

**Goals:**
- One function produces every note name the agent reads; no agent-facing text builds a note name on its own.
- The agent never reads `.md` for a note, except the create tool's own path argument and description, and a note whose path a wikilink cannot carry (Decision 2).
- The reminder is added in exactly one place, for chat root prompts only, and never touches what the plugin stores or shows.

**Non-Goals:**
- No change to what the plugin stores (cards, journal, conversations) or logs (paths stay).
- No change to how arguments are parsed or resolved (`parseNoteArg`, `resolveNoteArg`).
- No general per-turn context channel (Decision 5).

## Decisions

Decisions 2 to 11 were accepted by Christoph on 2026-12-04 at gate P (gate P thread, 22:30Z): "All as recommended". That answer covers Q1 to Q6, the two review findings folded into Decisions 3 and 4 (the create tool's different-case refusals; full-folder embed examples) and ADR 0034.

### Decision 1: Accepted scope (accepted by Christoph)

From "Christoph, BRIEF (rework) thread 2026-12-04 19:40Z" ("all as recommended, plus links only to the agent and pick 2 as full-folder link with shortest-unique label"):
- **Links only to the agent.** Tool results, refusals and errors, context items, undo notes and the tool descriptions' examples name notes by the canonical link `[[Folder/Sub/Note]]` (from the vault root, no `.md`); a heading is `[[Folder/Sub/Note#Heading]]`. Folders stay folder paths; notes inside a folder listing are links. Tools keep accepting a path or a link (ADR 0031 point 1). Paths stay internal: cards, journal and logs (ADR 0031 point 4). A new ADR amends ADR 0031 point 3 for what the agent sees (Decision 11, accepted).
- **Identity.** One formatter, from `note-link-display`. The agent always gets the full-folder form; the short label is for the user only.

From "Christoph, BRIEF thread 2026-12-04 05:59Z, picks 6, 7" ("All as recommended"):
- **Pick 6, the reminder:** one line per turn through `onUserPromptSubmitted` `additionalContext`, in chat sessions only (read-only and read-write system messages alike); never in sub-agent or edit-action sessions; the user's text is never changed (`modifiedPrompt` is not used).
- **Pick 7, the opt-in integration test:** five note questions against a fixture vault; reports the counts of `[[` links and of note paths in replies, and asserts only that links outnumber paths.

### Decision 2: One link formatter for agent and user (accepted by Christoph on 2026-12-04)

`src/core/notes/note-identity.ts` gains `noteLink(path: string, subpath?: string): string`, pure, returning `[[<path without .md>]]` or `[[<path without .md>#<subpath>]]`. `NoteNameIndex.identity()` builds its `link` from the same helper (one place strips `.md` and joins the subpath), so the agent and the user see the same target.

- **A path a wikilink cannot carry.** When the path without `.md` contains `[`, `]`, `|`, `#` or `^` (for example `Code/C#.md`, which the spec keeps readable as a path), a link would resolve to another note or a heading. `noteLink()` then returns the vault path in backticks (`` `Code/C#.md` ``), the only form the agent can call the tools back with. Obsidian refuses these characters in new note names, so this only hits notes made outside Obsidian.
- **No index.** The agent form needs no label, so the vault tools and the prompt builder call `noteLink()` directly; no `NoteNameIndex` is threaded into core vault-tools.
- **`VaultPort.linkTextOf`.** After this change no core caller is left (read, list, search, prompt). APPLY removes it from the port, the Obsidian adapter, the fake vault, `VaultTools`, `main.ts` and `ChatViewHost` if, and only if, `grep` finds no other caller; otherwise it stays and the report says why.

Alternatives: keep `linkTextOf` and pass the full path to Obsidian's `fileToLinktext` (follows the user's link-format setting, ADR 0032 rejects it); a second formatter in vault-tools (two places to keep in step).

### Decision 3 (Q1): Result shapes (accepted by Christoph on 2026-12-04)

Every agent-facing text that names a Markdown note uses `noteLink()`. Links are never put in backticks (the rule tells the agent not to either). Folders keep their path, with `/` at the end in listings and in backticks in sentences, as today.

| Where | Today | New |
| --- | --- | --- |
| Read header | `Projects/Plan.md · [[Plan]] · lines 1–20 of 300` | `[[Projects/Plan]] · lines 1–20 of 300` |
| Read header, section | `Projects/Plan.md · [[Plan#Goals]] · section lines 12–30 of 120` | `[[Projects/Plan#Goals]] · section lines 12–30 of 120` |
| Read, empty note | `Projects/Plan.md · [[Plan]] · empty note (0 lines)` | `[[Projects/Plan]] · empty note (0 lines)` |
| Ambiguity clause (read, edit) | `[[Plan]] fits 2 notes; this is the one Obsidian opens; others: Archive/Plan.md` | `[[Plan]] fits 2 notes; this is the one Obsidian opens; others: [[Archive/Plan]]` (the link as the agent wrote it, then full links) |
| List | first line `Projects/`; `Projects/Work/`; `Projects/Plan.md · [[Plan]]` | first line `Projects/`; `Projects/Work/`; `[[Projects/Plan]]` |
| Search | `Projects/Plan.md · [[Plan]] — "…excerpt…"` | `[[Projects/Plan]] — "…excerpt…"` |
| Edit result | ``Edited Projects/Plan.md: replaced 1 passage (1,200 → 1,240 characters).`` | `Edited [[Projects/Plan]]: replaced 1 passage (1,200 → 1,240 characters).` |
| Create result | `Created Projects/Ideas.md (512 characters).` | `Created [[Projects/Ideas]] (512 characters).` |
| Note not found | `Note not found: Projects/Missing.md. Use …` | `Note not found: [[Projects/Missing]]. Use …` |
| Link not found | `No note found for [[Missing]]. …` | unchanged (echoes what the agent wrote) |
| Link outside scope | `` `[[Diary]]` names a note outside … Notes of that name inside them: Projects/Diary.md. Call again with one of these paths`` | `[[Diary]] names a note outside … Notes of that name inside them: [[Projects/Diary]]. Call again with one of these links` |
| Link, other rule | `` `[[X]]` names a file the vault tools may not reach`` | `[[X]] names a file the vault tools may not reach` |
| Path outside allowed folders (scope.ts) | `` `Journal/Diary.md` is outside the folders the user allows: `Projects` `` | note: `[[Journal/Diary]] is outside …`; folder: unchanged |
| Markdown only (scope.ts, `markdown`) | ``vault tools read and write Markdown notes (`.md`) only`` | unchanged (names the file type, not a note; needed while create takes a path; accepted by Christoph on 2026-12-04, gate P round 2 F4) |
| No path given (scope.ts, `type`) | ``give one such as `Folder/Note.md` `` | note: `give one such as [[Folder/Note]]`; folder: unchanged |
| Heading not found | `Heading not found in Projects/Plan.md: [[Plan#Budget]]. Its headings: …` | `Heading not found in [[Projects/Plan]]: [[Plan#Budget]]. Its headings: …` |
| Is a note (list) | `` `Projects/Plan.md` is a note; use vault_read_note.`` | `[[Projects/Plan]] is a note; use vault_read_note.` |
| Is a folder, folder not found | path | unchanged |
| Read / write failed | `Reading Projects/Plan.md failed inside the plugin. …` | `Reading [[Projects/Plan]] failed inside the plugin. …` (same for writing) |
| Note changed (write) | `` `Projects/Plan.md` changed after the change was proposed … `` | `[[Projects/Plan]] changed after the change was proposed …` |
| Edit refusals (plan.ts): passage not found, found N times, no note at, is a folder | `` … in `Projects/Plan.md` …`` | `… in [[Projects/Plan]] …`; "no note exists at [[Projects/Plan]]. Use vault_create_note with a path for a new note, or vault_search_notes …"; folder unchanged |
| Create refusals: note exists | `` `Projects/Ideas.md` exists. Use vault_edit_note to change it`` | `[[Projects/Ideas]] exists. Use vault_edit_note to change it` |
| Create refusals: note with another case | `` `projects/ideas.md` exists with a different case; use that path`` | `[[projects/ideas]] exists with a different case. Use vault_edit_note to change it` (the note exists, so the edit tool is the next step; accepted with Q1) |
| Create refusals: folder on the path with another case | `` `projects` exists with a different case; use that path`` | `` `projects/` exists with a different case; create the note under that folder`` (a folder path, never `.md`; accepted with Q1) |
| Context item | `[Note 1] [[Plan]] (Projects/Plan.md, lines 10-14)` | `[Note 1] [[Projects/Plan]] (lines 10-14)`; without lines: `[Note 1] [[Projects/Plan]]` (same for reference, unchanged, left out) |
| Undo note | `- The user undid your vault_edit_note of Projects/Plan.md. …` | `- The user undid your vault_edit_note of [[Projects/Plan]]. …` |

**How the folder stays visible:** the full-folder link carries the whole path, so nothing is lost by dropping the `path · ` part; the agent can pass the link straight back to any note tool (it resolves to the exact note, ADR 0031 point 2), and to `vault_list_folder` it passes the part before the last `/`.

**Tool descriptions** (read, edit; list and search name the result form):
- read: "Read a Markdown note from the user's Obsidian vault. Give the note as its link, e.g. `[[Projects/Plan]]`, or `[[Projects/Plan#Goals]]` to read only that section; a vault path works too. …"; `path` parameter: "The note: its link, e.g. `[[Projects/Plan]]` or `[[Projects/Plan#Goals]]` for one section, or its vault path."
- edit: "… Give the note as its link, e.g. `[[Projects/Plan]]`; a vault path works too. …"; `path` parameter likewise.
- list: "… folders as full vault paths ending in `/`, notes as links from the vault root, e.g. `[[Projects/Plan]]`. …"
- search: "… Returns one note per line as its link from the vault root, e.g. `[[Projects/Plan]]`, with a short excerpt for a content match. Use vault_read_note with the link to read a result."
- create: unchanged (it takes a new note's path ending in `.md`; `note-link-create` changes it).

Alternative: keep `path · [[Folder/Note]]` (rejected by Christoph: "links only to the agent").

### Decision 4 (Q2): Rule and reminder texts (accepted by Christoph on 2026-12-04)

`CHAT_NOTE_LINKS_INSTRUCTION` (ends both chat system messages and the Notes Explorer's prompt):

> Write every note you mention, anywhere in your reply, as an Obsidian wikilink with its full path from the vault root and without .md, exactly as the vault tools give it: [[Projects/Plan]], never Projects/Plan.md, `Projects/Plan.md` or a bare note name, and never inside backticks or code. To link a heading, write [[Projects/Plan#Goals]] with the heading text exactly as written in the note: no #-slug, no lower-casing, no hyphens. To link a block, write [[Projects/Plan#^block-id]]. For other link text, write [[Projects/Plan|shown text]], but not inside a table. Never write Markdown links such as [text](#anchor) or [text](Plan.md) for notes. Link a heading or block only when you have seen it in the note's text. Folders are not notes: write them as paths.

`CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` (same file, just before the rule in both chat system messages): its embed sentence uses full-folder examples, so the system message shows one link form (accepted with Q2):

> Embed with ![[Projects/Plan]], ![[Projects/Plan#Goals]] or ![[image.png]].

The rest of that constant is unchanged.

`CHAT_NOTE_LINKS_REMINDER` (the per-turn line):

> Reminder: write every note you mention as its wikilink from the vault tools, e.g. [[Projects/Plan]], never as a path or in backticks.

Both live in `session-manager.ts`. The reminder repeats the rule's first sentence in short and adds nothing the rule does not say, so the two cannot contradict. "Not inside a table" avoids the `|` of a labelled link splitting a table column (`note-link-replies` handles the unlabelled case). A unit test pins the example link `[[Projects/Plan]]` in both, so a later edit keeps them in step, and asserts that neither chat system message holds a bare `![[Note]]` or `![[Note#Heading]]` example.

Alternatives: the reminder quoting the whole rule (repeats ~120 words every turn, costs tokens in long conversations); a reminder only when the last reply held a path (needs reply inspection, rejected with `onAgentStop`).

### Decision 5 (Q3): Where the reminder lives (accepted by Christoph on 2026-12-04)

Text in core, hook in the SDK adapter:
- `SessionOptions` (`src/core/ports/copilot-runtime.ts`) gains `linkReminder?: string`, documented "chat sessions only; an action session ignores it", like `tools` and `agents`.
- `ChatSessionManager` passes `linkReminder: CHAT_NOTE_LINKS_REMINDER` on every chat create and resume (the option `linkReminder?: () => string | null`, default the constant, lets tests turn it off). Editor actions (`src/core/actions/`) never set it.
- New `src/adapters/sdk/prompt-hook.ts`: `createLinkReminderHook(text, log)` returns the `onUserPromptSubmitted` handler. It returns `{ additionalContext: text }` for a root prompt (`input.agentId` absent), nothing for a sub-agent prompt, never `modifiedPrompt` or `decision`, and catches everything (Decision 8).
- `sessionConfig()` merges it into `hooks.handlers` next to `onPreToolUse` only when `options.kind === 'chat'` and `options.linkReminder` is a non-empty string.

**How a test proves chat only:** `tests/sdk-copilot-runtime.test.cjs` creates and resumes a chat session and an action session through the fake SDK client and asserts that only the chat config has `onUserPromptSubmitted`, that calling it with `{ prompt }` returns exactly `{ additionalContext: CHAT_NOTE_LINKS_REMINDER }`, that with `agentId` set it returns `undefined`, and that the action config has no `hooks` at all (today's assertion stays). `tests/chat-session-manager.test.cjs` asserts the manager passes the reminder on create and on resume.

**Not a general channel.** The option carries one fixed line. A later per-turn context (semantic-context, say) would widen it into a list of lines with its own ADR; ADR 0034 says so. Undo notes keep going before the prompt text (vault-undo, ADR unchanged), because they belong to one message and must reach the CLI's history as written.

Alternative: the adapter owns text and hook (the text could not be unit-tested with the rule, and core could not turn it off for a kind).

### Decision 6 (Q4): Sub-agent prompts (accepted by Christoph on 2026-12-04)

The SDK's `BaseHookInput.agentId` is set for sub-agent hooks and absent for root hooks; whether the CLI calls `onUserPromptSubmitted` for a sub-agent's prompt at all is not documented. The hook adds nothing when `agentId` is present, so either way a sub-agent gets no reminder (the Notes Explorer has the rule in its own prompt). The integration test (Decision 9) records every hook call during a turn that starts the Notes Explorer and reports whether a call with `agentId` came; it asserts that no such call got `additionalContext`. If the CLI does call it for sub-agents without `agentId`, the test fails and the plan goes back to UPDATE (telling a sub-agent prompt apart then needs another signal, e.g. `input.sessionId !== invocation.sessionId`).

### Decision 7 (Q5): Transcript, saved conversations, rewind, recall (accepted by Christoph on 2026-12-04)

- **Transcript and saved conversations.** The user's message in the transcript and in `conversations/<id>.json` is the plugin's own record of the typed text (chat-session "The user's message keeps the text as typed"); the CLI's `user.message` event is not mapped back into it. The CLI's `hook.start` / `hook.end` events are dropped by `session.ts` (its `default:` case, already the case for `onPreToolUse`). A unit test feeds a `hook.end` event carrying `additionalContext` to the session adapter and asserts no `TurnEvent` comes out.
- **Prompt recall (Up/Down)** reads the plugin's typed-text history; nothing changes.
- **Edit and Regenerate** rewind to the `user.message` event id (ADR 0028) and send the stored typed text again, so the hook adds the reminder to the resent turn and nothing to the editor. The integration test asserts that `user.message.content` equals the text sent (no reminder inside) and that `history.listRewindPoints()` has one point per turn, as without the hook.
- **Resumed history.** The CLI keeps the reminder in the session's model-facing history (`transformedContent` or a hidden message). That is wanted (the model saw it) and invisible to the user.

### Decision 8: Log points (accepted by Christoph on 2026-12-04)

| Source | Level | When | What | Redaction |
| --- | --- | --- | --- | --- |
| `chat-session` | debug | each root prompt the hook adds the reminder to | "Link reminder added" `{ session }` | no reminder text, no prompt text |
| `chat-session` | warn | the hook throws | "Link reminder not added" `{ session }`, error as detail | no prompt text; the error goes through redaction as a detail |
| `chat-session` | debug | "Session created" (unchanged) | system message kind, length, tools, agents | still never the text; the kinds `read-write` / `read-only` keep matching the new constants |
| `vault-tools`, `vault-context` | — | unchanged | log lines keep paths (ADR 0031 point 4) | — |

The hook logs through the runtime's `sessionLog` (already `chat-session` in `main.ts`). A sub-agent prompt logs nothing. Each line gets a unit test with the recording Log fake (source, level, text, no prompt or reminder text).

### Decision 9 (Q6): The counting test (accepted by Christoph on 2026-12-04)

New `tests-integration/note-links.test.cjs`, opt-in (`npm run test:integration`), built on the same `folderVault` test double and `SdkCopilotRuntime` setup as `vault-tools.test.cjs` (shared helpers moved to `tests-integration/helpers/` only if the copy grows past a few functions).

- **Fixture vault** `tests-integration/fixtures/note-links-vault/`: `Projects/Plan.md` (headings Goals, Budget), `Archive/Plan.md`, `Projects/Work/Meeting Notes.md` (heading Agenda), `Guides/Handbook.md`, `Finance/Budget 2026.md`, `Inbox.md`, `People/Ada.md`, `Projects/Ideas.md`. Copied to a temp folder per run.
- **Five questions**, each in a fresh chat session with the read-write system message, "Agents can change notes" on and no write approved (a write card is denied):
  1. "Which notes mention the budget?"
  2. "Summarize my project plan."
  3. "What notes are in the Projects folder?"
  4. "What is on the agenda of the meeting notes?"
  5. "Compare the two Plan notes."
- **Counting** over the five final replies: a link is a match of `/\[\[[^\]\n]+\]\]/g`; a note path is a fixture note path with `.md` anywhere (case-insensitive), or a fixture note path without `.md` inside backticks. The test logs both totals and per-question counts and asserts `links > paths`. It also asserts that every call to the hook without `agentId` returned the reminder, and Decision 6's and 7's checks.
- **Timeouts and skipping:** 180 s per turn (as `vault-tools.test.cjs`); skipped with the same reasons when the SDK or the CLI is missing; a session error that names authentication fails the test with "run copilot login" in the message, as the other integration tests do.
- **Before and after:** APPLY writes the test first (task 1.2) and runs it against the unchanged prompts (no hook yet: the hook assertions are skipped by an environment flag only for that run), then again at the end. Both counts go into tasks.md; VERIFY copies them here, under Evidence, through `openspec-update-change` if the numbers change the plan.

### Decision 10: Libraries considered (accepted by Christoph on 2026-12-04)

None added. Considered: the SDK's own `onUserPromptSubmitted` (used), `systemMessage` replace mode instead of append (would drop the CLI's tool and safety instructions), `onPostToolUse` / `onAgentStop` (rejected in scope), a Markdown parser for counting links in the integration test (a regex is enough for counting; nothing in `src/` parses replies here).

### Decision 11: ADR 0034 (accepted by Christoph on 2026-12-04)

[ADR 0034](../../../docs/adr/0034-the-agent-sees-notes-only-as-full-folder-links.md) amends ADR 0031 point 3 for what the agent sees: full-folder links only, folders as paths, paths still accepted, with the exceptions in Decision 3. It also records the per-turn reminder hook as chat-only and not a general channel. Christoph accepted it at gate P (2026-12-04); UPDATE-1 set its status to Accepted, listed it as Accepted in `docs/adr/README.md` and added "Amended by 0034" to ADR 0031's header, so task 4.1 only checks them.

## Evidence

Tests first for every touched requirement (AGENTS.md); most texts are already pinned, so APPLY changes those assertions to the new form before changing the code.

| Requirement touched | Test today | Plan |
| --- | --- | --- |
| Read header, section, empty note, ambiguity clause | `tests/vault-read-tools.test.cjs`, `tests/vault-note-ref.test.cjs` | change expected texts first, then code |
| List entries | `tests/vault-read-tools.test.cjs` | same |
| Search lines | `tests/vault-search.test.cjs` | same |
| Refusal and error texts (`results.ts`, `scope.ts`, `plan.ts`) | `tests/vault-note-ref.test.cjs`, `tests/vault-scope.test.cjs`, `tests/vault-write-plan.test.cjs`, `tests/vault-write-tools.test.cjs` | same; add a case per row of Decision 3 that has none |
| Create and edit results | `tests/vault-write-tools.test.cjs` | same |
| Undo notes | `tests/vault-undo-notes.test.cjs`, `tests/chat-session-manager.test.cjs` (~630), `tests/chat-turns.test.cjs` (~1856) | same |
| Context items | `tests/vault-context-items.test.cjs`, `tests/chat-context.test.cjs` | same |
| Tool descriptions | none for the example form | new: no `.md` example in read/edit/list/search descriptions, `[[Projects/Plan]]` present |
| `noteLink()` and the `#`/`|` fallback | `tests/note-identity.test.cjs` (identity only) | new cases |
| System message per setting, kind | `tests/chat-session-manager.test.cjs` (~332–346, ~426) | change the rule assertions first; new: no bare `![[Note]]` embed example |
| Notes Explorer prompt | `tests/vault-tools-service.test.cjs` | assert it ends with the new rule |
| Session config per kind, hooks | `tests/sdk-copilot-runtime.test.cjs` (~176–178, ~348) | new: `onUserPromptSubmitted` for chat only, create and resume |
| Reminder passed by the manager | none | new, in `tests/chat-session-manager.test.cjs` |
| Hook events dropped | `tests/sdk-session.test.cjs` (dropped types) | new `hook.end` case |
| Log points | none | new, recording Log fake |
| Counting test, before / after | — | recorded in tasks.md by APPLY |

## Risks / Trade-offs

- [Full links are longer than shortest links; results and context items grow by the folder part] → They lose the `path · ` part, so lines are shorter than today.
- [The agent may now write `[[Projects/Plan]]` in note text it writes into the vault, where the user's link format differs] → Accepted: the link resolves exactly in Obsidian; the user's "New link format" setting only governs links Obsidian writes. Noted for `note-link-create`.
- [The CLI stops calling `onUserPromptSubmitted`, or ignores `additionalContext`] → The integration test and the new AGENTS.md pitfall catch it after each CLI or SDK update; the system message rule still holds.
- [The reminder costs tokens every turn] → One line, about 30 tokens.
- [A note path with `#`, `|`, `^`, `[` or `]` still reaches the agent as a path with `.md`] → Rare (Obsidian refuses these names); the alternative is a link that opens the wrong note.
- [Older conversations hold tool results with paths in the CLI's history] → The agent still reads both forms; `note-link-replies` shows any path it repeats as a link.

## Migration Plan

No settings, no stored data change. A resumed session gets the new reminder from its next turn. Resume sends the current system message again; whether the CLI replaces the one the session was created with is not documented, so a conversation started before this change may keep the old rule, with the new reminder on top, until it is reset. The integration test does not depend on it (each question starts a new session). Rollback: revert the change; nothing persists.
