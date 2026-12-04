# Tasks: note-link-guidance

Known gaps (register kept outside this repo):
- Partly fixed: chat-session "Note links not covered by note-links: bare paths and note names in prose or inline code (…) stay plain text." The agent now reads notes only as full-folder links and is told every turn to write them. Still open: bare note names in prose, links in the chat input (`note-link-input`), reasoning text, todo items.
- Not taken (left for `note-link-create`): the VERIFY-1 finding of `note-link-tools` that `vault_create_note` given a link is refused with the Markdown wording without telling the agent to give a path.
- Found: none yet; APPLY and VERIFY add any here.

Every group ends with `npm test` and `npm run build:release` passing. Run each command on its own, from the repo root; no `cd … &&` chains.

## 1. Tests first

- [ ] 1.1 Change the existing assertions to the new agent-facing forms before any code (design.md, Evidence and Decision 3): read header, section and empty-note lines, ambiguity clause, list entries, search lines, every refusal and error row of Decision 3 (add a case where a row has none), create and edit results, undo notes (`tests/vault-undo-notes.test.cjs`, `tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs`), context items for inline, reference, unchanged and left-out (with and without lines). Add: no `.md` example and `[[Projects/Plan]]` present in the read, edit, list and search descriptions; the create description unchanged; the create tool's different-case refusals name a note by its link and point to vault_edit_note, and a folder by its path ending in `/`, never `.md`. Verify: the new assertions fail for the right reason (`npm test` shows only these failures).
- [ ] 1.2 Write `tests-integration/note-links.test.cjs` and its fixture vault `tests-integration/fixtures/note-links-vault/` (Decision 9: eight notes, five questions, link and path counts, `links > paths`, hook checks behind a flag for the baseline run). Run it against the unchanged code with `npm run test:integration` and record the baseline counts here (total links, total paths, per question). Verify: the run prints both counts; record "Before: …" below this task.

## 2. One formatter and the agent-facing texts

- [ ] 2.1 `noteLink(path, subpath?)` in `src/core/notes/note-identity.ts`, used by `NoteNameIndex.identity()` for its link; the path fallback for `[`, `]`, `|`, `#`, `^` (Decision 2). Verify: new cases in `tests/note-identity.test.cjs` (plain, nested, heading, `Code/C#.md` falls back to the backticked path, identity unchanged); `npm test`.
- [ ] 2.2 Vault-tool results: `read-tools.ts` (header, section, empty, list entries), `search.ts`, `write-tools.ts` (create and edit results), `note-ref.ts` (`ambiguityClause` others as links), all through `noteLink()` (Decision 3). Verify: the read, list, search and write-result tests from 1.1 pass.
- [ ] 2.3 Refusal and error texts: `results.ts`, `scope.ts` (outside allowed folders and "no path given" for a note), `plan.ts` (edit and create refusals, including both different-case refusals: note by its link with vault_edit_note, folder by its path), no links in backticks (Decision 3). Verify: the refusal tests from 1.1 pass; `grep -n "\\.md" src/core/vault-tools/*.ts` shows only parsing, the create description and schema, and the Markdown-only refusal in `scope.ts` (Decision 3).
- [ ] 2.4 Tool descriptions of read, edit, list and search (Decision 3 texts). Verify: the description tests from 1.1 pass.
- [ ] 2.5 Undo notes (`undo-notes.ts`) and context items (`vault-context/prompt.ts` `where()` without the path; `buildPrompt` no longer takes `linkTextOf`; callers in `chat-context.ts` updated). Verify: the undo-note and context-item tests pass.
- [ ] 2.6 Remove `VaultPort.linkTextOf` with its adapter, fake-vault, `VaultTools`, `main.ts` and `ChatViewHost` plumbing if `grep -rn linkTextOf src tests` finds no other caller (Decision 2); otherwise keep it and say why here. Verify: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:release` pass.

## 3. Rule and per-turn reminder

- [ ] 3.1 `CHAT_NOTE_LINKS_INSTRUCTION` and the new `CHAT_NOTE_LINKS_REMINDER` in `session-manager.ts`, exact texts from Decision 4, and the embed sentence of `CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION` with full-folder examples; both chat system messages and the Notes Explorer's prompt end with the new rule; `systemMessageKind` keeps working. Verify: tests that the rule is in both system messages and the explorer's prompt, has no "When you link" condition, names `[[Projects/Plan]]`, the heading, block and alias forms, "not inside a table", that the reminder holds the same example link, and that neither system message holds a bare `![[Note]]` or `![[Note#Heading]]` example; the "Session created" debug line still logs `read-write` / `read-only` and no text.
- [ ] 3.2 `SessionOptions.linkReminder` (port) and `ChatSessionManager` passing it on every chat create and resume (option `linkReminder`, default the constant); editor actions never set it (Decision 5). Verify: tests in `tests/chat-session-manager.test.cjs` for create and resume, and that the user's text reaches `send()` unchanged.
- [ ] 3.3 `src/adapters/sdk/prompt-hook.ts` `createLinkReminderHook(text, log)` and its wiring in `sessionConfig()` next to `onPreToolUse`, chat only; no `modifiedPrompt`, no `decision`; nothing for `agentId`; catches everything; logs per Decision 8 through `sessionLog`. Verify: `tests/sdk-copilot-runtime.test.cjs` cases for chat create and resume (hook present, returns exactly `{ additionalContext }`), action session (no hooks), sub-agent input (`undefined`), a throwing log or text (turn input untouched, warn line), and the log points with the recording Log fake (source `chat-session`, debug "Link reminder added" with the session, warn "Link reminder not added", no prompt or reminder text).
- [ ] 3.4 Session adapter: a `hook.start` / `hook.end` event carrying `additionalContext` maps to no `TurnEvent` (Decision 7). Verify: new case in `tests/sdk-session.test.cjs`; `npm test`, `npm run build:release`.

## 4. Docs, integration test and checks

- [ ] 4.1 Docs: `docs/architecture.md` (the agent-facing link form from `noteLink()`, the reminder hook next to `onPreToolUse`, `SessionOptions.linkReminder`, `linkTextOf` removed or kept); AGENTS.md Pitfalls line: after every CLI or SDK update re-run `tests-integration/note-links.test.cjs` (the hook is still called for root prompts only and its context reaches the model and stays out of `user.message`); check that ADR 0034 is Accepted, listed so in `docs/adr/README.md`, and that ADR 0031's header says "Amended by 0034" (all set in UPDATE-1). Verify: links resolve; `npm run lint`.
- [ ] 4.2 Run `npm run test:integration` for `tests-integration/note-links.test.cjs` with the hook checks on, plus `tests-integration/vault-tools.test.cjs`, `tool-permissions.test.cjs`, `session-resume.test.cjs` and `session-rewind.test.cjs`. Record "After: …" counts below this task next to the baseline, and whether the CLI called the hook for the sub-agent (with or without `agentId`). Verify: all pass; `links > paths`; if the sub-agent check fails, stop and report (design.md Decision 6: back to UPDATE).
- [ ] 4.3 Manual checks in the dev Obsidian (run in VERIFY; AGENTS.md "Manual checks in Obsidian", `obsidian-ui` MCP, screenshots `.ui-checks/note-link-guidance-<step>.png`, log level debug). Record each with steps and result here:
  - (a) Ask three questions about notes in the dev vault (one search, one read by link, one folder listing): each tool row's OUT area names notes as `[[Folder/Note]]` without paths or `.md`, folders as paths; the reply shows the notes as links with their labels.
  - (b) The transcript, the saved conversation (reopen it from history) and Up-recall in the empty input show only the typed text; no reminder text anywhere.
  - (c) Edit a sent message and Regenerate a reply: the editor and the resent message show no reminder text; the log has a "Link reminder added" line for each resent turn.
  - (d) Reload with `npm run dev:obsidian -- reload`, continue the conversation (resumed session): the log has "Link reminder added" for the new turn.
  - (e) Run an editor action on a selection: the log has no "Link reminder added" line for it.
  - (f) With a context chip and an undo of an agent edit (note changes on), send a message: the log and the reply show nothing wrong; the prompt forms are covered by the unit tests.
  - (g) `browser_console_messages`: no errors.
  - (human) none for function; whether replies "feel" link-first is taste, judged from (a).
  Verify: every check recorded with its screenshot path; only taste items marked "(human)".
