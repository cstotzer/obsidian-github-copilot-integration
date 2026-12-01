# Design

## Context

See proposal.md for the motivation. The timeline model is decided in [ADR 0019](../../../docs/adr/0019-chat-transcript-as-a-timeline-of-typed-items.md) (Accepted); this design implements it.

Today:

- `src/turnRunner.ts` subscribes to the SDK session, passes on only `assistant.message_delta` text, and uses `assistant.message` as a fallback. It ends the turn on `session.idle`, `session.error`, a cancel, or 5 minutes without any event.
- It imports the SDK's `SessionEvent` type (a type-only import from a file directly in `src/`, so lint allows it).
- `src/chatSession.ts` holds the SDK `CopilotSession` per thread.
- `src/chatView.ts` shows the streaming reply as `textContent`, and renders Markdown once at the end. It also writes the cancel or error note into `message.content`.
- The SDK adapter creates every session with `streaming: true` and `includeSubAgentStreamingEvents: false`.

Constraints:

- ADR 0011: core has no SDK, Obsidian or Node imports.
- ADR 0013: a changed stored shape raises the version.
- ADR 0015: logging goes through `logger.forSource('chat-session')`.
- ADR 0009: tools are denied for now.

**Platform differences.** The transport differs (TCP on Windows, stdio on macOS and Linux), but the events are the same on both. The mapping and rendering have no per-OS code. Two things are per-OS only in display:

- tool titles and arguments hold the OS's paths, and the summary shortens a path at both `/` and `\`;
- "Esc to stop" is the same key on every OS.

## Goals / Non-Goals

**Goals:**

- One tested path from SDK event to rendered item: adapter mapping, then the pure reducer, then a keyed renderer.
- The end-of-turn rules of `runTurn` stay unchanged: inactivity, cancel confirm, `RuntimeLost`.
- Rendering stays smooth during long replies with many tools. No full re-render per delta.
- Saved data stays small and holds no reasoning.

**Non-Goals:**

- A full event log or replay of a turn.
- Virtual scrolling.
- Streaming of sub-agent text.
- Rendering `permission` or `question` items (reserved kinds only).
- Changing what editor actions show.

## Probe results

Run on 2026-12-01 on macOS with a throwaway script outside the repo (not committed).

- **Versions:** Copilot CLI **1.0.117** (protocol 4) and SDK 2.0.4.
- **Connection:** stdio, `mode: 'coding-agent'`, the CLI at `/opt/homebrew/bin/copilot`.
- **Session:** the plugin's deny-all handler with its feedback text, the plugin's working directory, `streaming: true`, `includeSubAgentStreamingEvents: false`.
- **Models:** `claude-haiku-4.5` (the catalog says no reasoning effort), and the reasoning models `claude-sonnet-5.5` and `gpt-6-luna`.
- **Recording:** only event types, ids, lengths and small fields were recorded.

**1. A denied tool call** (`claude-haiku-4.5`, "read ./notes.txt"). The sequence, in ms after send:

| ms | Event |
| --- | --- |
| 3640 | `assistant.turn_start` (turn 0) |
| 3652 | `session.usage_info` (15,264 / 128,000) |
| 4293–5566 | `assistant.reasoning_delta` ×31 |
| 5566 | `assistant.usage` |
| 5569 | `assistant.message` (content empty, `toolRequests: [view]`) |
| 5569 | `assistant.reasoning` |
| **5569** | **`tool.execution_start`** (`toolCallId`, `toolName: view`, `toolTitle: "Viewing file"`, `arguments: {path}`) |
| 5572 | the permission handler is called (`kind: read`) |
| **5572** | **`permission.requested`** (with the same `toolCallId`) |
| 5574 | `permission.completed` (`result.kind: denied-interactively-by-user`, with the feedback) |
| **5576** | **`tool.execution_complete`** (`success: false`, `error: { code: "denied", message: "The user rejected this tool call. User feedback: Tools are not available in this Obsidian plugin. …" }`, no `result`) |
| 5578 | `assistant.turn_end` (turn 0), then `turn_start` (turn 1) |
| 5579 | `session.usage_info` |
| 6113 | `message_start`, then `message_delta` ×50 |
| 7410 | `assistant.message` |
| 7414 | `turn_end`, `session.idle` |

- `tool.execution_start` comes **before** `permission.requested`, about 3 ms earlier. The tool item exists before any permission card would.
- A denied call is told apart by `error.code === "denied"`.

**2. Todos** (`claude-sonnet-5.5`, a three-step task).

- The agent kept the list with the `sql` tool: `tool.execution_start` with `toolName: sql` and `arguments: {description, query}`, no `toolTitle`.
- **The `sql` tool ran without a permission request** under deny-all (handler calls: 0).
- `session.todos_changed` fired 3 times. Its `data` is empty `{}`, and it came right after each `sql` start, before `tool.execution_complete`.
- `session.plan.readSqlTodosWithDependencies()` returned rows right away (`id`, `title`, `description`, `status`, `createdAt`):
  - three `pending` rows;
  - then the same three as `done`;
  - `dependencies` was empty.
- A read after the turn returned the same rows.
- `assistant.intent` came twice, each time with `intent: ""`.
- **Todos work under deny-all, so they are In.**

**3. Reasoning, intent and usage per model** (prompt: "what is 17 × 23 − 19").

| Model | `reasoning_delta` | `assistant.reasoning` | `assistant.intent` | `session.usage_info` | `assistant.usage` |
| --- | --- | --- | --- | --- | --- |
| claude-haiku-4.5 | 18, from 4121 to 4544 ms, before the text | once, after `assistant.message`, just before `turn_end` | none | 1, right after `turn_start` | 1, before `assistant.message` |
| claude-sonnet-5.5 | none for this prompt | none | none | 1, after `turn_start` | 1 |
| gpt-6-luna | 81, from 5511 to 6254 ms | once, after `assistant.message` | none | 1, after `turn_start` (272,000 limit) | 1 |

- Reasoning arrives **whenever the model sends it, not by catalog flag**: haiku-4.5 sent it although the catalog says no reasoning effort. Sonnet-5.5 sent it for some prompts and not for others.
- Found in the manual checks (2026-12-01, dev vault): `gpt-6-luna` sometimes sends one `assistant.reasoning` with empty content and no deltas (reasoning without readable text). The reducer ignores reasoning without text, so no empty "Thought for N s" shows.
- In case 4 the 14 reasoning deltas arrived within 2 ms, as a burst, so N can be 0. "Thought for N s" therefore shows at least 1 s.
- `assistant.intent` came only around tool calls, and empty in every run. The status line falls back to "Working".
- `session.usage_info` comes once per model step, right after each `assistant.turn_start`. Sub-agents send their own, with `agentId`.
- `assistant.usage` comes once per model call, before its `assistant.message`.

**4. A question with choices** (`claude-sonnet-5.5`). The SDK sends `requestUserInput: false` when no `onUserInputRequest` handler is set (SDK `client.js:2041`). No `user_input.requested` came. The model asked its question as plain text (189 characters), with no tool call, and the turn ended normally with `session.idle`. Question cards therefore need the handler first, and stay Out.

**Extra: a sub-agent** (`claude-sonnet-5.5`, "delegate to a sub-agent").

- The `task` tool started (`arguments: {name, prompt, agent_type, description, mode}`).
- Then `subagent.started` arrived with `agentId` (the child), the same `toolCallId` as the `task` call, `agentName: general-purpose` and `agentDisplayName: prime-lister`.
- The child's `user.message`, `assistant.turn_start` (with `parentToolCallId`), `session.usage_info`, `assistant.usage`, `assistant.message` and `turn_end` all carried that `agentId`.
- Then `subagent.completed` (`durationMs: 658`, `totalToolCalls: 0`), and `tool.execution_complete` for `task` with the sub-agent's answer as `result.content`.
- **The `task` tool ran without a permission request** under deny-all.
- With streaming off for sub-agents, the child sent no deltas, only the whole `assistant.message`.

**Seen in every run.** The CLI also sends event types that are **not in the SDK's `SessionEvent` union**: `model.turn_started`, `model.call_start`, `model.telemetry`, `model.message`, `model.response`, `model.messages_snapshot` and more. It also sends `assistant.streaming_delta` (up to 103 per turn) and `assistant.tool_call_delta`. All of these are dropped by the adapter (Decision 2).

One redacted event log per case is saved as a fixture during apply (task 1.4). Text, reasoning, arguments and output are replaced by placeholders of the same length.

## Decisions

### 1. Where the code goes, and how far the migration goes

| Today | After this change | Notes |
| --- | --- | --- |
| `src/turnRunner.ts` | `src/core/turn/run-turn.ts`, `src/core/turn/events.ts` (`TurnEvent`) | Moved whole. `RuntimeLost` and `isRuntimeLost` move with it. |
| `TurnSession` (in turnRunner) | port `src/core/ports/copilot-session.ts` (`CopilotSession`) | `send`, `on(TurnEvent)`, `abort`, `disconnect`, `readTodos` |
| SDK `CopilotSession` used directly | `src/adapters/sdk/session.ts` (`SdkSession`, `mapSessionEvent`) | `SdkCopilotRuntime.createSession` returns the wrapper. The type parameter `S` of `CopilotRuntime<S>` becomes the port type. |
| `src/chatSession.ts` | `src/core/chat-session/session-manager.ts` | Only the session type changes. It gains `onEvent`, the turn log lines and the todo reads. |
| — | `src/core/chat/transcript/` | `items.ts`, `reducer.ts`, `fold.ts`, `summary.ts`, `saved.ts`, `markdown-blocks.ts`, `reply-text.ts`, `ansi.ts` |
| — | `src/core/chat-session/todos.ts` | `TodoTracker`: coalesced reads, fail soft |
| message rendering in `src/chatView.ts` | `src/ui/chat/` | `transcript-view.ts`, `keyed-list.ts`, `renderers/simple.ts` (text, reasoning, notice, user, hidden kinds), `renderers/blocks.ts` (tool, sub-agent, fold), `markdown-stream.ts`, `status-line.ts`, `todo-list.ts`, `format.ts`, `context.ts` (`RenderContext`) |
| `src/chatView.ts` | stays in `src/` | Keeps the toolbar, input, context chip, send and abort, and the model picker. It hosts the transcript view, the status line and the todo list. Its move to `ui/chat/` finishes with `chat-commands` (the new input). |

- `main.ts`:
  - the editor action imports `runTurn` from core;
  - it registers the command "Toggle verbose transcript";
  - `onRuntimeLost` keeps calling `endRunningTurn`.
- `src/sessionPolicy.ts` is not touched.
- `src/core/` gets the new folder `turn/`. The existing ESLint block for `src/core/` covers it, and `src/ui/chat/` falls under the `ui` block, so no lint change is needed. A fixture case in `tests/architecture-rules.test.cjs` checks that an SDK import in `src/core/turn/` is reported.

### 2. `TurnEvent` and the event mapping

Each `TurnEvent` carries `at` (ms since epoch, from the SDK event's `timestamp`, else the receive time) and `agentId` when the SDK event has one. `mapSessionEvent(event): TurnEvent | null` is pure and tested from the fixtures. `null` means the event is dropped. The session wrapper then delivers `{ type: 'activity', at }`, so `runTurn` re-arms its inactivity timer for every CLI event, exactly as today. The wrapper logs each dropped SDK type once per session at debug.

| SDK event | `TurnEvent` | Fields used | Reducer effect |
| --- | --- | --- | --- |
| `assistant.message_start` | `message-start` | `messageId` | creates a `text` item (streaming) |
| `assistant.message_delta` | `message-delta` | `messageId`, `deltaContent` | appends to the `text` item (creates it if missing). The root agent's deltas also go to `onDelta` (editor actions). |
| `assistant.message` | `message` | `messageId`, `content`, `outputTokens` | sets the item's Markdown to `content` and ends streaming. Empty `content` (a tool-request message) creates no item. |
| `assistant.reasoning_delta` | `reasoning-delta` | `reasoningId`, `deltaContent` | creates or appends a `reasoning` item, and records the first and last `at` |
| `assistant.reasoning` | `reasoning` | `reasoningId`, `content` | sets the text and ends the item |
| `assistant.intent` | `intent` | `intent` | status line only. Empty text is ignored. |
| `assistant.turn_start` | `step-start` | `turnId` | none (counts model steps for verbose) |
| `assistant.usage` | `usage` | `model`, `inputTokens`, `outputTokens`, `duration` | adds to the reply's token totals (verbose) |
| `session.usage_info` | `context` | `currentTokens`, `tokenLimit` | status line, root agent only |
| `tool.execution_start` | `tool-start` | `toolCallId`, `toolName`, `toolTitle`, `arguments`, `mcpServerName`, `mcpServerDisplayName`, `mcpToolName`, `readOnly`, `shellToolInfo.displayCommand` | creates a `tool` item (running) |
| `tool.execution_progress` | `tool-progress` | `toolCallId`, `progressMessage` | sets the progress line |
| `tool.shell_output` | `tool-output` | `toolCallId`, `text` | appends to the output, ANSI removed |
| `tool.execution_complete` | `tool-complete` | `toolCallId`, `success`, `result.detailedContent`, `result.content`, `error.code`, `error.message` | status succeeded, failed or denied (`code === "denied"`), output, ends the item |
| `subagent.started` | `subagent-start` | `toolCallId`, `agentId`, `agentName`, `agentDisplayName`, `agentDescription` | turns the tool item with that `toolCallId` into a `subagent` item (same id, same place) |
| `subagent.completed` / `subagent.failed` | `subagent-end` | `toolCallId`, `cancelled`, `error`, `durationMs`, `totalToolCalls` | status succeeded, failed or stopped |
| `session.compaction_start` / `session.compaction_complete` | `compaction` | `phase: start \| end`, `success` | a `notice` (compaction) that updates in place |
| `session.todos_changed` | `todos-changed` | — | none. The session manager reads the todos (Decision 8). |
| `session.error` | `error` | `message` | ends the turn (`runTurn`) |
| `session.idle` | `idle` | — | ends the turn (`runTurn`) |
| everything else, including `permission.*`, `user_input.*`, `assistant.streaming_delta`, `assistant.tool_call_delta`, `assistant.turn_end`, `model.*`, `session.mcp_*`, `user.message`, `system.message` | dropped → `activity` | — | none |

`permission.*` and `user_input.*` stay dropped until tool-permissions and the question change map them into their reserved kinds. A sub-agent's own `session.idle`, `session.error` and `session.todos_changed` (with `agentId`) are dropped too: the turn's end and the todo list belong to the main agent.

### 3. The item model

```ts
type ItemStatus = 'running' | 'succeeded' | 'failed' | 'denied' | 'stopped';
type TranscriptItem =
  | { kind: 'user'; id: string; text: string; at: number }
  | { kind: 'text'; id: string; markdown: string; streaming: boolean; at: number }
  | { kind: 'reasoning'; id: string; text: string; firstAt: number; lastAt: number; done: boolean }
  | { kind: 'tool'; id: string /* toolCallId */; name: string; title?: string; mcpServer?: string;
      status: ItemStatus; summary: string; mainArg?: string; argsText?: string /* all arguments as formatted JSON */; progress?: string;
      output?: string; detail?: string; error?: string; startedAt: number; endedAt?: number;
      truncated?: { args?: number; output?: number } }
  | { kind: 'subagent'; id: string /* toolCallId */; agentId: string; name: string; description?: string;
      status: ItemStatus; items: TranscriptItem[]; error?: string; startedAt: number; endedAt?: number; toolCalls?: number;
      droppedItems?: number /* nested items left out of a saved reply */ }
  | { kind: 'notice'; id: string; notice: 'error' | 'cancelled' | 'inactive' | 'stopped-unexpectedly' | 'compaction' | 'interrupted' | 'not-saved';
      text: string; at: number }
  | { kind: 'permission'; id: string; toolCallId: string }   // reserved, not created yet
  | { kind: 'question'; id: string; requestId: string };      // reserved, not created yet
```

- The user's message stays a `ChatMessage` with role `user`. The `user` kind is reserved (for chat-controls, and possibly a sub-agent's prompt later); no event creates it in this change, and the adapter drops `user.message`.
- Tool items keep their arguments as `argsText` (formatted JSON, one string), so the saved limit cuts one field and the renderer shows it as it is.
- `summary` is computed once, at `tool-start` (`summary.ts`):
  - `toolTitle` when present;
  - else the main argument shortened to 80 characters;
  - else the tool name.
- The main argument per tool:
  - `shellToolInfo.displayCommand`, else `arguments.command`, for shell tools;
  - `path` for file tools;
  - `pattern` for search tools;
  - `url`;
  - `description` (task, sql);
  - else the first string argument.

  Paths are shortened to their last two segments, at either separator.
- **Reducer rules** (`reducer.ts`). `reduce(state, event)` returns `{ state, changed: string[], anomalies: Anomaly[] }`:
  - Items go into the list of their agent: the root list when there is no `agentId`, else the `items` of the `subagent` item with that `agentId`.
  - An `agentId` with no `subagent` item yet creates one, named after the id. That is an anomaly.
  - `tool-progress`, `tool-output` or `tool-complete` for an unknown `toolCallId` creates the tool item (name "tool", status from the event), as anomaly `tool-without-start`.
  - A second `tool-start` with a known id updates the item.
  - `finish(state, outcome, at)` ends the reply:
    - every running tool, sub-agent and streaming text becomes `stopped` or ends;
    - a notice for `cancelled`, `failed`, `inactive` or `stopped-unexpectedly` is appended, with the error text.
  - The state is immutable (new arrays and objects along the changed path), so the renderer can compare by reference.
- **Folding** (`fold.ts`) groups consecutive `tool` items with the same `mcpServer` and `name` (two or more) into a render-only group. Its count is the number of calls, and its status is the worst one: running, then denied, failed, stopped, succeeded. Folding is not stored.
- **Reply text** (`reply-text.ts`): the root agent's `text` items, in order, joined by a blank line. This is `ChatMessage.content`, and what Copy and Insert use. `runTurn`'s `TurnResult.text` keeps its current meaning: the root agent's deltas concatenated, else the last root `message`. That keeps editor actions unchanged. Today a sub-agent's `message` could become `finalMessage`; it no longer can.

### 4. `runTurn` and the session manager

- `runTurn(session, prompt, { onDelta, onEvent, signal, … })`:
  - `onEvent` gets every `TurnEvent` while the turn is running, never after it ended. The rule is the same as for `onDelta` today.
  - Inactivity, the cancel confirm (10 s), `RuntimeLost` and the statuses are unchanged.
  - The existing tests in `tests/turn-runner.test.cjs` move to `TurnEvent`s and must stay green unchanged in meaning.
- `ChatSessionManager.sendMessage(thread, prompt, onEvent, signal)` (the positional form of the old `onDelta` signature, so callers change only the callback):
  - logs the turn start and end (Log points);
  - counts events by type and tool calls, and counts denied calls from `tool-complete`;
  - feeds `todos-changed` to the thread's `TodoTracker`.
- The chat view owns a `ReplyTranscript` (core) per running reply: the reducer state, the anomalies logged at warn, `finish()`. After each event it gives the transcript view the reply's tree (`transcriptTree`); the view updates only the items whose object changed.

### 5. Rendering

- **Keyed by kind and id.** `TranscriptView` keeps one element per item and a renderer per kind. The key is `kind:id`, because the `task` call's tool block becomes a sub-agent block with the same id and needs a new renderer (found in manual check 9.4).
  - On `changed`, it calls `update(el, item)` on the changed items only. A new id is mounted in order.
  - Each renderer call runs in a try/catch. A throw replaces that item's element with an error line ("This part of the reply could not be shown"), logs at error, and the next update tries again.
- **Layout.** Like the Claude Code transcript:
  - a vertical line on the left, with a status dot per block (`setIcon`: running spinner, succeeded check, failed x, denied ban, stopped square);
  - one row per block: tool name in bold, summary in muted text, MCP server as a tag, duration on the right;
  - expanded IN and OUT sections below the row, in monospace.

  Text items have no dot. Class names and icons are set in `styles.css` during apply; specs don't name them.
- **Live Markdown** (`markdown-stream.ts`, with the pure `markdown-blocks.ts`):
  - `splitBlocks(text)` returns `{ closed: string[], open: string }`. A block closes at a blank line outside a fenced code block (``` or ~~~). An open fence keeps everything after it in `open`.
  - Each closed block is rendered once with `MarkdownRenderer.render` into its own element and never touched again.
  - The open block is rendered again **at most every 100 ms**: a trailing throttle, plus an immediate render when it closes. An open fence is rendered with a closing fence added, so it shows as code.
  - Renders of one item run one after another (`render` is async). A render requested while one runs is coalesced into one follow-up.
  - When the item stops streaming, the whole Markdown is rendered once into a fresh element, which replaces the blocks. Loose lists and footnotes that span blocks then come out right.
  - A render that throws falls back to `textContent`, and logs at warn once per item.
- **Tool output** (`renderers/tool.ts`):
  - OUT is `detailedContent`, else `content`, else the error message. Shell output streamed through `tool-output` is shown while running.
  - ANSI escapes are removed (`ansi.ts`, Decision 11).
  - Display limit: the first 40 lines or 4,000 characters, whichever comes first, then "Show all".
  - Live output is kept in memory up to 256 KB per item. Beyond that the middle is dropped with a note.
  - Text that starts with `diff --git`, `--- ` with a `+++ ` line, or has `@@ ` hunk lines is shown as a fenced `diff` block through `MarkdownRenderer`. Other output shows as a plain `pre`.
- **Reasoning:** one row "Thought for N s". N is `round((lastAt − firstAt) / 1000)`, at least 1. While still streaming the row reads "Thinking…". Expanded, the text is shown as plain pre-wrapped text, not Markdown.
- **Scrolling:** the view follows new content only when the user is within 40 px of the bottom. A user who scrolled up is not pulled down.
- **Status line** (`status-line.ts`):
  - **Running:** a spinner, the last non-empty root `intent` (else "Working"), the elapsed time since send in seconds (or m:ss), refreshed every 1 s, and "Esc to stop".
  - **Idle:** the thread's model name from the catalog (else its id), and the context use `round(currentTokens / tokenLimit × 100)`% from the last root `context` event of this view's session for the thread. It is hidden while unknown, for example after a reload.
  - It shows no runtime state ("Copilot is starting", "not running"). That stays with the open part of F6.
- **Todos** (`todo-list.ts`): above the status line, for the current thread.
  - One row per todo: a checkbox (done), a dot (in progress), or empty (pending), and the title.
  - Status values other than `pending`, `in_progress` and `done` show as pending.
  - Hidden when the list is empty or unavailable.
- **Compact and verbose**, a per-view flag, not saved. Both show the message time, small and muted, on the user's message and on the reply, as today. Verbose adds:
  - the start time of each tool, sub-agent and reasoning block;
  - per reply its duration and tokens (`in 23k · out 280`), from the summed `usage` events of all model calls, sub-agents included;
  - every argument as formatted JSON in IN (compact shows only the main argument);
  - reasoning expanded;
  - the number of model steps, next to the duration and tokens.

  The toolbar gets one icon button (the default style, ADR 0014 does not apply to the view). The command is "Toggle verbose transcript"; it acts on the active chat view, else on the first one.

### 6. Copy and Insert

The buttons use `message.content` (the reply text, Decision 3). They show on a finished reply whose `content` is not empty. A reply with only a notice gets none.

### 7. Storage format, limits and migration

`ChatMessage` gains two optional fields. `content` stays and holds the reply text.

```ts
interface ChatMessage {
  id: string; role: MessageRole; content: string; timestamp: number; streaming?: boolean;
  items?: SavedItem[];                     // assistant messages only
  turn?: { status: 'completed' | 'cancelled' | 'failed' | 'inactive' | 'stopped-unexpectedly' | 'interrupted';
           durationMs?: number; inputTokens?: number; outputTokens?: number };
}
```

- **`SavedItem`** is a `TranscriptItem` except `reasoning` (dropped), with these limits (`saved.ts`):
  - a tool's `output` is cut at **2,000** characters and its `args` (JSON) at **1,000**. `truncated` records how many characters were dropped, and the block says "N more characters not saved".
  - `detail` is dropped when it is equal to `output`; otherwise it takes the place of `output` (it is what the user saw).
  - `progress` is not saved.
  - A sub-agent's nested items follow the same rules, nested at most 3 levels; deeper levels are dropped with a count.
  - At most **200** items per reply. Further items are replaced by one notice: "N more steps not saved".
- **Worst-case size of one saved reply.** The 200-item limit counts nested items too. One tool item holds at most 2,000 characters of output, 1,000 of arguments, and about 400 more for its id, name, title, summary, status and times: about 3,400 characters. 200 of them make about **680,000 characters**. On top come the reply's text, stored twice (in `content` and in its `text` items), and JSON escaping of quotes, backslashes and newlines, which can about double the tool parts. So one reply can reach about **1.4 MB plus twice its text**. A typical reply with a few denied tools stays under 20 KB.
- **Where it is stored.** All of this goes into the plugin's data file (`data.json`), with every other conversation, and the whole file is rewritten on each save, until conversation-history moves conversations to their own storage and adds delete (F14). The limits keep a single reply bounded; they do not bound the file.
- **While a reply runs**, `message.items` is the live compacted list, updated at most once per second and at the end. A save during the turn (model change, view closed, unload) therefore stores a usable timeline.
- **Interrupted replies (fixes F14).** `chatSection.read()` normalizes on load: a message with `streaming: true` gets
  - `streaming: false`;
  - running items set to `stopped`;
  - a streaming text ended;
  - an `interrupted` notice appended: "The reply was interrupted";
  - `turn.status` set to `interrupted`.

  This runs on every load, so it covers any old or new save made during a turn.
- **Validation.** `isSavedItem` checks `kind`, `id` and the kind's required fields. A malformed item is dropped on its own. Unknown fields and unknown kinds from a newer version are kept as they are and shown as nothing (ADR 0013, unknown keys kept).
- **Migration 2 → 3** (`MIGRATIONS[2]`, `SETTINGS_VERSION = 3`). For each assistant message without `items`:
  - it recognizes a trailing note that the old `finalMessageText` wrote: `_Cancelled_`, `_Error: …_` or `_<text>_` after a runtime crash, either alone or after `\n\n`;
  - it splits the note off into a `notice` item;
  - it sets `turn.status` to `cancelled`, `failed` or `completed`;
  - `content` becomes the text before the note;
  - `items` becomes `[ { kind: 'text', id: '<message id>-0', markdown: content, streaming: false } ]` (none when the text is empty), plus the notice.

  The step is pure and tested with a completed reply, a cancelled one, an error one, a note-only one, and a user message (unchanged).
- **Downgrade.** An older plugin sees version 3 > 2 and opens the data read-only (ADR 0013). A plugin before ADR 0013 reads `content` and ignores `items`.
- **Saving.** As today, the conversation is saved through the store at the end of each reply and when the view closes. A rejected save is caught and logged at error ("Could not save the conversation"). Today the rejection is unhandled. No notice is added; the store already reports read-only sessions.

### 8. Todos

- `TodoTracker` (core, one per session) reads through `CopilotSession.readTodos()`. The SDK adapter calls `session.rpc.plan.readSqlTodosWithDependencies()` and checks the shape:
  - `rows` is an array of objects with a string `id` and `title`;
  - anything else throws `TodosUnavailable`.
- Reads are coalesced: one read in flight plus at most one queued. The probe sent three `todos_changed` within 1 ms.
- A read is triggered by `todos-changed` while a turn runs, and once more at the turn's end when the list changed during that turn. A turn without changes reads nothing.
- On the first failure the tracker is disabled for that session and logs at warn. The list is hidden. A new session (new conversation, model change, Reconnect) tries again.
- Todos are not saved.

### 9. Sub-agents

- `includeSubAgentStreamingEvents` stays `false`. Sub-agent text arrives per whole message, and the status line does not show sub-agent intents.
- A sub-agent block is open while it runs, so its answer shows inside it as it arrives (spec: "Sub-agent work is grouped under its sub-agent"), and closes when it ends, in compact and verbose alike. Once the user opens or closes it, that choice holds. Its row shows the display name, the description as summary, and the number of tool calls. Open, it shows its nested items with the same renderers.

### 10. Throttle and performance

- Reducer: the state is normalized (items by id, one ordered id list per agent, an id → list map). An event touches one item and at most one list; the shallow copy of the id map on a change is O(n) in items, which stays small (a reply has at most a few hundred items).
- Rendering:
  - per event, only the changed items;
  - text at most every 100 ms per open block;
  - the status line timer at 1 Hz;
  - the saved-items refresh at most once per second.
- No virtual scrolling: a reply with hundreds of tool rows stays a few hundred DOM rows, since collapsed rows hold no output DOM. Expanded output is built on expand and dropped on collapse.

### 11. Libraries

| Need | Considered | Picked | Why |
| --- | --- | --- | --- |
| Markdown | Obsidian `MarkdownRenderer`; `marked` 18.4.0; `streaming-markdown` 0.2.15 | **`MarkdownRenderer`** | It renders Obsidian Markdown: wikilinks, callouts, embeds, the theme, and post-processors of other plugins. `marked` would need its own styling and loses all of these. `streaming-markdown` is incremental but not Obsidian Markdown, and was last released 2025-05. The block splitter makes `MarkdownRenderer` work incrementally enough. |
| ANSI in tool output | `strip-ansi` 7.2.0; `ansi-regex` 6.6.0 inline; `ansi_up` 6.0.6 (colours) | **the `ansi-regex` pattern, inlined** in `src/core/chat/transcript/ansi.ts`, with its MIT notice | Both packages are ESM only (`"type": "module"`). The test loader transpiles to CommonJS and `require`s, so they would add loader work for one regular expression. No colours: `ansi_up` would emit inline styles that fight Obsidian themes. |
| UI | plain Obsidian DOM API; Preact 11.2.0; Svelte 5.59.2 | **plain DOM API** | `MarkdownRenderer` writes into a DOM element and owns it, which sits badly inside a virtual DOM's tree. Svelte needs a compiler step in `build.js`. The keyed renderers are a few hundred lines. |
| Diff | none; `@codemirror/merge` 6.13.0 (MIT); `diff` 9.0.0 (BSD-3-Clause); `diff2html` 3.4.67 | **none in this change**; a `diff` fenced block | The SDK gives a diff as text in `detailedContent`. Obsidian's code block highlighting shows `+` and `-` lines. For tool-permissions the pick is `@codemirror/merge`: Obsidian already ships CodeMirror. It needs `@codemirror/language` and `@lezer/*` added to `external` in `build.js` (Obsidian provides them), fed with the SDK's before and after text. `diff2html` brings its own CSS and HTML. |
| Lists | virtual scrolling | **none** | Decision 10. |

### 12. Log points

All from source `chat-session` (ADR 0015). Details are passed as objects, so the structural redaction sees the keys.

| Level | What | Where | Redaction |
| --- | --- | --- | --- |
| info | "Turn started" with thread id and model | session manager | no content |
| info | "Turn ended" with status, duration in ms, tool calls, denied calls, input and output tokens when known | session manager | no prompt or reply text |
| debug | event counts by `TurnEvent` type at turn end, plus the dropped SDK event count | session manager | — |
| debug | "Dropped SDK event type" with the type, once per type per session | SDK session wrapper | — |
| debug | "Verbose transcript on/off" | chat view | — |
| debug | "Todos read" with the number of rows and the time taken | `TodoTracker` | no titles |
| debug | tool start and end with name, arguments and output (output cut at 2 KB) | session manager | logger redaction (structural and pattern) |
| warn | "Tool event without a matching start" with `toolCallId` and the event type | `ReplyTranscript` (the reducer's anomalies) | — |
| warn | "Sub-agent event without a matching start" with `agentId` and the event type | `ReplyTranscript` (the reducer's anomalies) | — |
| warn | "Todo list unavailable for this session" with the error or the unexpected shape (keys only) | `TodoTracker` | no row content |
| warn | "Markdown could not be rendered, showing plain text" with the item id and the error | `markdown-stream.ts` | no text |
| error | "A part of the reply could not be shown" with the item kind and id and the error | transcript view | no content |
| error | "Could not save the conversation" with the error | chat view | — |

The existing lines stay: "Error sending message" at error, and "Reply ended" at warn for `RuntimeLost`. Tests use the recording logger for each line above that can be reached without Obsidian:

- session manager;
- adapter mapping;
- `ReplyTranscript`;
- `TodoTracker`;
- the save-error path through the existing chat view harness.

### 13. Links in replies

Found by the human while testing (tasks.md 9.9). `MarkdownRenderer` draws `[[links]]` as `a.internal-link`; Obsidian's own views open them, a plugin view has to do it itself.

- The chat view listens for `click` and `auxclick` (middle button) on the messages container. A click on an `a.internal-link` opens its `data-href` with `workspace.openLinkText(link, sourcePath, Keymap.isModEvent(event))`. Cmd/Ctrl or a middle click gives a new tab, as elsewhere in Obsidian.
- `sourcePath` is the active note's path, so a link resolves as it would in the note the reply was about.
- `mouseover` on an internal link triggers `hover-link` with the chat view as source. `main.ts` registers the view with `registerHoverLinkSource` (`defaultMod: true`), so the Page preview core plugin shows the note on hover with Cmd/Ctrl, and its settings decide.
- External links need nothing: Obsidian opens them in the browser.
- No log points.

## Risks / Trade-offs

- [The SDK is in preview; event names or fields change] → One mapping function with fixture tests. Dropped types are logged at debug, so a new type shows up there.
- [`readSqlTodosWithDependencies` is experimental] → A shape check, fail soft per session, a warn line. Nothing else depends on it.
- [Block-wise Markdown renders a loose list or a footnote differently while streaming] → One full render at the end replaces the blocks.
- [`MarkdownRenderer` is slow on very long replies] → Only the open block re-renders, throttled. Closed blocks are never re-rendered.
- [Large tool output (shell) fills memory] → A 256 KB cap per item live, 2,000 characters saved.
- [Saved data grows: tool blocks add to every reply, up to about 1.4 MB each (Decision 7)] → Fixed limits per item and per reply. The file itself stays unbounded until `conversation-history` moves storage and adds delete (F14).
- [The live `items` copy at most once per second costs CPU on long turns] → It is the compaction of changed items only, against the same reference-equal state.
- [The `task` and `sql` tools run without permission under deny-all] → Left to tool-permissions (human's decision, 2026-12-01); no `excludedTools` here, which also keeps the sub-agent blocks testable by hand. A known-gaps row records it. Both act only on the CLI's session state, not on files, as far as the probe shows, but `task` spends model requests without asking.
- [Showing tool arguments shows note content the user sent as context] → The chat already shows the reply. Arguments are what the model chose to send and stay local. In logs they appear only at debug, redacted.

## Migration Plan

- Settings version 3 is applied on load in memory, and written on the next save (ADR 0013).
- **Rollback:** an earlier plugin version opens version-3 data read-only. A user who downgrades loses nothing on disk but cannot save until they update again. That is the ADR 0013 trade-off, stated in the release notes.

## Open Questions

None that change the specs or tasks. The visual details (spacing, icons, colours of the status dots) are judged by the human in the manual checks.
