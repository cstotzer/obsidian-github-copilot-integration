# Proposal

## Why

The chat shows only the reply text (FR-4 is open). A tool call, a denied tool, an MCP call or a sub-agent is invisible. A reply that takes several model steps shows its text pieces run together with no gap. While the agent works between two pieces of text, the chat shows nothing at all. M1 needs a chat you can follow, and every later capability (tool-permissions, chat-controls, chat-commands, custom-agents, vault-tools) needs one place to show its work.

The probe of 2026-12-01 against CLI 1.0.117 (design.md, Probe results) confirms that the SDK's events carry everything needed. Each tool call has an id, a name, a title and arguments. A denied call ends with the code `denied` and the reason. Sub-agent events carry their agent's id. Reasoning, the current intent, context use and todos all arrive as events.

## What Changes

- **A reply becomes a timeline of typed items** built from the turn's events: text, reasoning, tool calls, sub-agent groups and notices (error, cancelled, inactive, compaction, interrupted). The items appear in the order they happened. A pure reducer in core builds them from core turn events, and an adapter maps the SDK's events to those turn events. The core never sees SDK types ([ADR 0019](../../../docs/adr/0019-chat-transcript-as-a-timeline-of-typed-items.md), Accepted). The item kinds `permission` and `question` are reserved for later changes and have no UI yet.
- **Tool and sub-agent blocks.** A collapsed block is one row: a status dot, the tool name in bold, its title or a short argument summary, the MCP server and the duration. Expanded, it shows IN (the arguments, the main argument first) and OUT (the output, long output cut with "Show all"). Diffs in the output show as diff code. A denied call shows as denied, with the reason. Several calls in a row of the same MCP tool fold into one row with a count. A sub-agent's work nests under its block.
- **Reasoning**, only when the model sends it, as one collapsed line "Thought for N s" that expands to the text.
- **Live Markdown.** The reply renders as Markdown while it streams. Finished blocks stay rendered, and only the open last block is rendered again, at most every 100 ms.
- **Status line.** While a turn runs it shows a spinner, what the agent is doing ("Working" when the CLI sends nothing), the elapsed time and "Esc to stop". When idle it shows the conversation's model and how much of the context window is used. A part the CLI sent no data for is hidden.
- **Todos.** When the agent keeps a todo list, a checklist shows above the status line and updates as the agent works. If reading the list fails, the checklist is hidden for that session.
- **Compact and verbose.** Compact by default. A toolbar button and a command (no default hotkey) switch the view to verbose: the time of each block, tokens and duration per reply, all arguments, reasoning expanded. Compact keeps the message times shown today, small and muted on the user's message and on the reply. Each chat view remembers its own choice until it closes. It is not a setting.
- **Saved history.** A saved reply keeps its timeline in compact form: tool blocks with name, title, status, summary and output cut at 2,000 characters. Reasoning is not saved. Replies saved by earlier versions are shown as text, and their "Cancelled" or "Error" note becomes a notice. This needs settings version 3 and a migration step (ADR 0013). A reply saved while it was still running shows as interrupted after a restart (fixes the F14 row "save while a reply streams").
- **Copy and Insert** use the reply's own text only, without tool blocks, reasoning or the cancel or error note.
- **Links in replies.** `[[links]]` in a reply open their note on click (a new tab with Cmd/Ctrl or a middle click) and show a page preview on hover. Found while testing: rendered links were not clickable.
- **Code moves** (docs/architecture.md, Migration of existing code):
  - `src/turnRunner.ts` → `src/core/turn/`. Its session interface becomes the `CopilotSession` port, which delivers core `TurnEvent`s.
  - The SDK's session is wrapped in `src/adapters/sdk/`.
  - `src/chatSession.ts` → `src/core/chat-session/`.
  - Message rendering → `src/ui/chat/`, one renderer per item kind. `src/chatView.ts` keeps the input, the toolbar, the context chip and the send flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - ADDED:
    - The reply shows the agent's work as a timeline
    - Tool calls show as compact blocks that expand
    - A denied tool call shows as denied, with the reason
    - Calls in a row of the same MCP tool fold into one row
    - Sub-agent work is grouped under its sub-agent
    - Reasoning shows collapsed, only when the model sends it
    - The chat shows a status line
    - The chat shows the agent's todo list
    - The user switches the transcript between compact and verbose
    - A part of the transcript that fails to render does not break the chat
    - Links in a reply open their note (added during apply, found while testing)
    - Chat turns are logged without their content
  - MODIFIED:
    - The reply streams into the chat (live Markdown instead of plain text)
    - Cancel stops the chat turn on the CLI (the timeline is kept; running tools show as stopped)
    - A failed chat turn shows the error and stays final (the error is a notice after the timeline)
- `conversation-history`:
  - MODIFIED:
    - A conversation is saved when a reply ends (with its timeline)
    - The chat reopens the current conversation (with the saved timeline)
  - ADDED:
    - A saved reply keeps its timeline in compact form
    - A reply saved while it ran shows as interrupted
    - Conversations saved by earlier versions still show
- `chat-controls`:
  - ADDED: Copy and Insert use only the reply's own text

**Settings and log output:**
- *plugin-settings:* no new settings. The compact or verbose choice is kept per chat view and not saved. The stored chat data changes shape: settings version 2 → 3, with a migration step and its test (ADR 0013).
- *diagnostics-logging:* new `chat-session` lines:
  - info: turn start and end, with status, duration, tool calls, denied calls and tokens (never prompt or reply text);
  - debug: event counts by type, SDK event types the adapter drops (once per type per session), the verbose toggle, todo reads, tool arguments and output (redacted);
  - warn: a tool event without a matching start, a failing or odd experimental todo read, Markdown that fails to render;
  - error: a renderer that throws for one item, a failed save of the transcript.

  See design.md, Log points.

**Known gaps (`docs/known-gaps.md`).** Updated in this change:
- "No tool, MCP or sub-agent activity is shown in the chat (FR-4)" → in progress (chat-transcript). Sub-agent text is shown when each message completes, not streamed.
- F14 "A save while a reply streams…" → in progress (chat-transcript).
- chat-controls "Copy and Insert also appear on cancelled and failed replies…" → in progress, partly (chat-transcript: the note is no longer copied or inserted, and a reply with only a note shows no buttons). Still open: the buttons on cancelled and failed replies that have text.
- Not changed: F8 (session errors in the chat), F18, and F6's open part (runtime status inside the chat view).
- New rows:
  - Tool blocks of a saved reply are read-only and their output is cut; reasoning is gone after a restart.
  - Context use and todos are not shown after a reload until the next turn.
  - The `task` (sub-agent) and `sql` (todo) tools run without a permission request under deny-all (probe of 2026-12-01; tool-permissions, ADR 0009). `task` spends model requests without asking. Left to tool-permissions: no `excludedTools` in this change, so the sub-agent blocks can be checked by hand.
  - The agent cannot ask a question with choices: without a handler the CLI does not offer it, and the model asks in plain text instead (follow-up change).

## Out of scope

- A message queue while a turn runs, take back, send now: the next change `chat-queue` (chat-session), which modifies "Chat turns do not overlap".
- Permission cards with diffs (allow once, for the session, deny): `tool-permissions` (M2), with `@codemirror/merge` as the diff view.
- Question cards for `user_input.requested` and elicitation: a small follow-up change. Probe 4 found that the CLI does not ask without a handler (design.md).
- Edit, resend, rewind: `chat-controls`.
- The `/` menu, `@` mentions, a CodeMirror input: `chat-commands`, `vault-context`.
- Conversation titles, list and switch: `conversation-history`.
- Streaming of sub-agent text (`includeSubAgentStreamingEvents` stays off).
- Plan mode and `!` shell mode: not planned.
- Editor actions keep their streaming preview. They use the moved `runTurn`, unchanged.

## Impact

- **Code:**
  - new `src/core/turn/` (`runTurn`, `TurnEvent`);
  - new `src/core/chat/transcript/` (items, reducer, folding, saved form);
  - new `src/core/chat-session/session-manager.ts`;
  - new port `src/core/ports/copilot-session.ts`;
  - new `src/adapters/sdk/session.ts` (event mapping, todo read);
  - new `src/ui/chat/` (transcript view, item renderers, status line, todo list, Markdown stream);
  - changed: `src/chatView.ts`, `src/main.ts` (command, wiring, the editor action's `runTurn` import), `src/core/chat/types.ts`, `src/core/chat/settings.ts`, `src/core/settings/migrations.ts`, `src/adapters/sdk/copilot-runtime.ts` (session type), `styles.css`;
  - removed: `src/turnRunner.ts`, `src/chatSession.ts`.
- **Dependencies:** none added. The ANSI pattern is inlined (design.md, Libraries).
- **Tests:**
  - baseline tests first, for the touched requirements;
  - reducer and mapping tests from recorded, redacted event fixtures (`tests/fixtures/turn-events/`);
  - a migration test;
  - log-point tests.
- **Docs:**
  - ADR 0019;
  - `docs/architecture.md` (source files, ports, migration list, data flow);
  - `docs/known-gaps.md`;
  - `AGENTS.md` (the `turnRunner` path in Pitfalls).
