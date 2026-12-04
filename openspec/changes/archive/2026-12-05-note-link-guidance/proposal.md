# Proposal: note-link-guidance

## Why

The agent copies the form it reads. Today every tool result names a note as `Folder/Note.md · [[Note]]` and every context item as `[[Note]] (Folder/Note.md)`, so the agent still sees paths, and the shortest link (`[[Plan]]`) changes meaning as soon as a second `Plan.md` exists. The chat's link rule is conditional ("When you link a note…"), recommends `[[Note]]`, and is the last sentence of a system message that follows the CLI's long coding-agent prompt, which cites files as paths in code. So replies still name notes by path or in backticks. Christoph decided (BRIEF (rework) thread, 2026-12-04 19:40Z) that the agent gets links only, always in the full-folder form `[[Folder/Note]]`, which never changes meaning (ADR 0032).

This is change 3 of 4 (`note-link-display` → `note-link-replies` → **`note-link-guidance`** → `note-link-create`). The two before it are merged into `release/1.5`, so a full-folder link the agent writes already shows with its short label.

## What Changes

- **Links only to the agent.** Every text the plugin sends to the agent names a note by its canonical link `[[Folder/Sub/Note]]` (full path from the vault root, no `.md`; a heading as `[[Folder/Sub/Note#Heading]]`), never by its path:
  - the results of `vault_read_note`, `vault_list_folder`, `vault_search_notes`, `vault_edit_note` and `vault_create_note`;
  - refusals and errors that name a note, including the list of same-name notes inside the allowed folders and the "fits more than one note" clause;
  - context items (inline, reference, unchanged, left out);
  - undo notes;
  - the examples in the tool descriptions.
  Folders stay folder paths ending in `/`. **BREAKING for the agent only:** result lines lose the `path · ` part that `note-link-tools` added (ADR 0031 point 3 is amended by ADR 0034, accepted at gate P).
- Tools keep accepting a path or a link (ADR 0031 point 1). `vault_create_note` keeps taking a path; its result and refusals name the note by its link; when a note exists with a different case it is named by its link with a pointer to the edit tool, and a folder on the path with a different case by its folder path.
- Paths stay where the plugin keeps them: approval and write cards, the undo journal, log lines (ADR 0031 point 4).
- **The rule.** The link sentence of both chat system messages and of the Notes Explorer's prompt becomes unconditional: every note the agent mentions is written as its link exactly as the tools give it, never as a path or in backticks, with one example. The system message's Obsidian Flavored Markdown sentence shows its embed examples in the same full-folder form (`![[Projects/Plan]]`), so the system message shows one link form.
- **The per-turn reminder.** Each chat turn, also in a resumed session, gets one short reminder line through the SDK hook `onUserPromptSubmitted` (`additionalContext`). Chat sessions only; never sub-agent prompts, editor actions or inline edits. The user's text is never changed.
- **The counting test.** A new opt-in integration test asks five note questions against a fixture vault and reports how many `[[` links and how many note paths the replies hold; it asserts only that links outnumber paths.
- AGENTS.md Pitfalls: re-check the reminder hook after every CLI or SDK update. `docs/architecture.md`: the agent-facing link form and the new hook.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `vault-tools`: results, refusals, undo notes and tool descriptions name notes by their full-folder link instead of path and shortest link.
- `vault-context`: context items name their note by its full-folder link instead of shortest link and path.
- `chat-session`: the system message's link rule becomes unconditional and its embed examples use full-folder links; each chat turn reminds the agent to link notes; the reminder is logged without its text.

## Settings and log output

- No settings are added or changed (plugin-settings untouched); no migration.
- Log output (diagnostics-logging): one new `chat-session` debug line per chat turn that the link reminder was added (session id, no text), and one `chat-session` warn line if the hook throws. The "Session created" line keeps logging the system message's kind, never its text. `vault-tools` and `vault-context` log lines keep naming paths (design.md, Decision 8).

## Out of scope

- What the user sees (`note-link-display`, `note-link-replies`, merged).
- Creating a note from a link (`note-link-create`); until then `vault_create_note` takes a path.
- `[[` in the chat input (`note-link-input`).
- The hooks `onAgentStop` and `onPostToolUse` (rejected: they cannot rewrite the reply, and per-tool context would repeat the rule many times per turn).
- Rewriting the agent's reply (no hook can; `note-link-replies` already shows paths that slip through as links).
- Log lines (they keep paths).

## Known gaps

- **Partly fixed:** chat-session "Note links not covered by note-links: bare paths and note names in prose or inline code (…) stay plain text." The agent now reads only links and is told every turn to write them, so fewer paths and bare names reach replies. New status: partly fixed. Still open: bare note names in prose, links in the chat input (`note-link-input`), reasoning text, todo items.
- **Found:** none yet; APPLY and VERIFY add any they find in `tasks.md`.

## Impact

- Code: `src/core/notes/note-identity.ts` (one link formatter for agent and user); `src/core/vault-tools/` (`results.ts`, `note-ref.ts`, `scope.ts`, `read-tools.ts`, `search.ts`, `plan.ts`, `write-tools.ts`, `undo-notes.ts`, `notes-explorer.ts`); `src/core/vault-context/prompt.ts`; `src/core/chat-session/session-manager.ts` (rule and reminder texts); `src/core/ports/copilot-runtime.ts` (`SessionOptions.linkReminder`); `src/adapters/sdk/copilot-runtime.ts` and a new `src/adapters/sdk/prompt-hook.ts`; `main.ts` and `src/ui/chat/chat-context.ts` wiring; `VaultPort.linkTextOf` loses its last core callers and is removed.
- Tests: vault-tools, vault-context, chat-session-manager and sdk-copilot-runtime tests; new `tests-integration/note-links.test.cjs`.
- Docs: `docs/architecture.md`, `AGENTS.md`, `docs/adr/0034-…` (Accepted), `docs/adr/README.md`, ADR 0031's header (amended by 0034).
- No dependencies, no SDK or CLI version change, no build patch change.
