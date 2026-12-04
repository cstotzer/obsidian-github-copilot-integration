# 0034. The agent sees notes only as full-folder links

- Status: Accepted (Christoph, 2026-12-04, gate P of note-link-guidance: "All as recommended")
- Amends: [0031](0031-note-tools-take-a-path-or-a-note-link.md) point 3
- Amended by [0035](0035-the-create-tool-takes-a-note-link-and-places-it-as-obsidian-does.md): the create tool's exception ends; its description gives a link (point 3)
- Date: 2026-12-04
- Capabilities: vault-tools, vault-context, chat-session; constrains semantic-context and every later tool or prompt text that names a note to the agent

## Context

ADR 0031 point 3 has every tool result and context item name a note by its path and its shortest link (`Folder/Note.md · [[Note]]`, `[[Note]] (Folder/Note.md)`). The agent copies the form it reads, so replies keep naming notes by path, and a shortest link such as `[[Plan]]` changes meaning once a second `Plan.md` exists. ADR 0032 made the full path without `.md` the canonical link and amended ADR 0031 point 3 for the user only, leaving what the agent sees to `note-link-guidance`. Christoph decided (BRIEF (rework) thread, 2026-12-04 19:40Z): links only to the agent, in the full-folder form.

## Decision

1. **Every text the plugin sends to the agent that names a Markdown note names it by its canonical link** `[[Folder/Sub/Note]]`, a heading as `[[Folder/Sub/Note#Heading]]`: tool results, refusals and errors, context items, undo notes and the tool descriptions' examples. The link comes from the one formatter in `src/core/notes/note-identity.ts` (ADR 0032 point 3). Links are not put in backticks.
2. **Folders stay folder paths** (a folder is not a note): listings end them in `/`.
3. **Exceptions, where only a path works:** the create tool's own path argument and its description (the create tool takes a path until `note-link-create`), and a note whose path holds `[`, `]`, `|`, `#` or `^`, which a wikilink cannot carry; these give the vault path. The create tool's "exists with a different case" refusals are not exceptions: a note is named by its link with a pointer to the edit tool, a folder by its folder path.
4. **Unchanged from ADR 0031:** tools accept a path or a link (point 1), links resolve from the vault root and pass the scope check (point 2), and cards, the undo journal and log lines keep paths (point 4).
5. **The agent is reminded every chat turn** with one fixed line through the SDK hook `onUserPromptSubmitted` (`additionalContext`), for chat root prompts only: not sub-agent prompts, not editor actions or inline edits. The user's text is never modified. The text lives in core and reaches the SDK adapter as `SessionOptions.linkReminder`. This is not a general per-turn context channel: a later change that needs one widens the option with its own ADR.

## Alternatives considered

- Keep `path · [[link]]` with the full link — the agent still reads paths and copies them.
- Shortest link for the agent — changes meaning when a same-named note appears (ADR 0032).
- Rewrite the agent's reply — no SDK hook can; `note-link-replies` shows remaining paths as links instead.
- `modifiedPrompt` to append the reminder to the user's text — the CLI would store it as the user's message (rewind points, resumed history).
- A reminder per tool result (`onPostToolUse`) or after a reply (`onAgentStop`) — rejected by Christoph (BRIEF thread, 2026-12-04).

## Consequences

- A new tool or prompt text that names a note uses the formatter; a review that finds `.md` in an agent-facing text treats it as a bug unless it is one of the exceptions in point 3.
- `VaultPort.linkTextOf` (Obsidian's shortest link text) has no core caller left.
- After every CLI or SDK update, the integration test `tests-integration/note-links.test.cjs` re-checks that the hook is still called for root prompts and not for sub-agents, and that its context stays out of `user.message` (AGENTS.md Pitfalls).
- Tool output shown raw in the transcript (ADR 0032 point 4) now shows links instead of paths.
