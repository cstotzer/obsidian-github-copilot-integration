# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`.

## 1. Baseline tests and fixtures

- [ ] 1.1 List the existing tests that cover the baseline requirements this change touches. Run them green against the current code, and record them here:
  - chat-session: "The reply streams into the chat", "Cancel stops the chat turn on the CLI", "A failed chat turn shows the error and stays final", "A cancel the CLI does not confirm drops the session";
  - conversation-history: "A conversation is saved when a reply ends", "The chat reopens the current conversation";
  - chat-controls: "Copy puts the reply on the clipboard", "Insert puts the reply into an open note".

  Verify: `npm test`; the list with `file:line` per requirement.
- [ ] 1.2 Add the missing baseline tests against the current code, before any code moves:
  - the chat view shows the text received after each chunk, and the final message for a reply without chunks (harness in `tests/chat-turns.test.cjs`);
  - a reply that ends completed, failed or cancelled is saved (`saveCount` and the saved message);
  - `renderMessages()` shows the saved messages in order. Use a minimal DOM fake.

  Verify: `npm test` green on the unchanged code.
- [ ] 1.3 Add an opt-in integration test `tests-integration/turn-events.test.cjs` (needs `copilot login`, skips otherwise). With the plugin's session policy it checks probe results 1, 2 and 4 against the installed CLI:
  - `tool.execution_start` comes before `permission.requested`, and the denied call ends with `error.code === "denied"`;
  - `session.todos_changed` fires and `readSqlTodosWithDependencies` returns rows;
  - with no user-input handler, no `user_input.requested` arrives and the turn ends with `session.idle`.

  Verify: `npm run test:integration` on this Mac; the result and CLI version recorded here.
- [ ] 1.4 Record one redacted event log per probe case (denied tool, todos, reasoning on `gpt-6-luna`, question, sub-agent) as `tests/fixtures/turn-events/<case>.json`. The recorder script stays outside the repo.
  - Text, reasoning, prompts, arguments and output are replaced by placeholders of the same length.
  - Ids, types, order, `agentId` and `timestamp` are kept.

  Verify: `grep` for the probe prompts and for the user's home path in the fixtures finds nothing; a reviewer reads one file.

## 2. Core turn events and the session port

- [ ] 2.1 `src/core/turn/events.ts`: the `TurnEvent` union with `at` and `agentId` (Decision 2). `src/core/ports/copilot-session.ts`: the `CopilotSession` port with `send`, `on`, `abort`, `disconnect`, `readTodos`, and `TodosUnavailable`. Verify: `npm run typecheck`, `npm run lint`.
- [ ] 2.2 Move `src/turnRunner.ts` to `src/core/turn/run-turn.ts` (with `RuntimeLost` and `isRuntimeLost`) on the port. Add `onEvent`. `onDelta` gets root-agent text deltas only. `TurnResult.text` ignores sub-agent messages. Update the imports in `main.ts` and `chatView.ts`, and delete `src/turnRunner.ts`. Verify: `tests/turn-runner.test.cjs`, ported to `TurnEvent`s with unchanged assertions, plus new tests:
  - `onEvent` gets every event while running and none after the end;
  - an `activity` event re-arms inactivity;
  - a sub-agent's `message` never becomes the final text.
- [ ] 2.3 Add a fixture case to `tests/architecture-rules.test.cjs`: an SDK import in `src/core/turn/` is reported. Verify: `npm test`.
- [ ] 2.4 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.

## 3. SDK adapter

- [ ] 3.1 `src/adapters/sdk/session.ts`:
  - `mapSessionEvent()` per the mapping table;
  - `SdkSession`, which wraps the SDK session: maps the events, turns dropped events into `activity`, and logs each dropped type once per session at debug;
  - `readTodos()` with the shape check.

  Verify: `tests/sdk-session.test.cjs`:
  - each fixture maps to the expected `TurnEvent` sequence;
  - the denied call gives `tool-complete` with `code: "denied"`;
  - sub-agent events carry `agentId`;
  - `model.*` types map to `activity`;
  - the dropped-type debug line is logged once per type (recording logger);
  - `readTodos` returns rows, and rejects with `TodosUnavailable` on a bad shape.
- [ ] 3.2 `SdkCopilotRuntime.createSession`/`resumeSession` return `SdkSession`. The runtime's session type becomes the port. Verify: `tests/sdk-copilot-runtime.test.cjs`, `tests/runtime-manager.test.cjs` green; `npm run typecheck`.
- [ ] 3.3 Group check.

## 4. Core transcript

- [ ] 4.1 `src/core/chat/transcript/items.ts` (the item model, Decision 3) and `reducer.ts`:
  - placing items by agent;
  - a tool start for an unknown id;
  - the sub-agent upgrade;
  - `finish()`;
  - immutable updates;
  - `changed` and `anomalies`.

  Verify: `tests/transcript-reducer.test.cjs` from the fixtures:
  - order: text, tool, text;
  - the denied tool has status `denied` and the reason;
  - progress without a start creates the item, with anomaly `tool-without-start`;
  - the sub-agent's message is nested under its block;
  - the reasoning's `firstAt`/`lastAt`;
  - `finish('cancelled')` sets running items to stopped and appends the notice;
  - `finish('failed')` keeps the blocks and appends the error.
- [ ] 4.2 `summary.ts` (title, main argument, path shortening at `/` and `\`), `fold.ts` (consecutive same MCP tool, worst status), `reply-text.ts` (root text items joined by a blank line), `ansi.ts` (the inlined `ansi-regex` pattern with its MIT notice), `markdown-blocks.ts` (`splitBlocks`, open fences). Verify: `tests/transcript-helpers.test.cjs`:
  - the summary per tool kind;
  - a Windows path;
  - folding three calls in a row, but not across another call;
  - the reply text for text, tool, text;
  - ANSI colour codes removed;
  - closed and open blocks, including an unclosed fence and `~~~`.
- [ ] 4.3 `saved.ts`: compact to `SavedItem` (limits 2,000 for output, 1,000 for arguments, 200 items, 3 levels; no reasoning; `truncated` counts) and `isSavedItem`. Verify: `tests/transcript-saved.test.cjs`, one test per limit and per dropped field.
- [ ] 4.4 `ReplyTranscript` (core): reducer state per reply, anomalies logged at warn, live `items` refreshed at most once per second, `finish()`. Verify: tests with fake timers and the recording logger: "Tool event without a matching start" at warn from `chat-session` with the `toolCallId`.
- [ ] 4.5 Group check.

## 5. Session manager and todos

- [ ] 5.1 Move `src/chatSession.ts` to `src/core/chat-session/session-manager.ts` on the port. `sendMessage(thread, prompt, { onEvent, signal })`, and delete the old file. Verify: the `chat:` tests in `tests/chat-turns.test.cjs` green with the moved module, including unconfirmed-cancel drop, confirmed-cancel keep, `RuntimeLost` forget, and `beginActivity`.
- [ ] 5.2 Turn log points (Decision 12): "Turn started" and "Turn ended" at info with status, duration, tool calls, denied calls and tokens; event counts at debug; tool start and end at debug with arguments and output. Verify with the recording logger:
  - a fixture turn with one denied call logs "1 tool call" and "1 denied" at info;
  - no info line holds the prompt or reply placeholders;
  - a registered secret inside a tool argument is masked in the debug line.
- [ ] 5.3 `src/core/chat-session/todos.ts`, `TodoTracker`:
  - coalesced reads (one in flight, one queued);
  - a read at turn end;
  - disabled on the first failure, with a warn line;
  - re-enabled for a new session;
  - a debug line per read.

  Verify: `tests/todo-tracker.test.cjs` with a fake port: three changes in a row → at most two reads; a failure → hidden and one warn line; a new session → reads again.
- [ ] 5.4 Group check.

## 6. Stored chat data

- [ ] 6.1 `src/core/chat/types.ts`: `items` and `turn` on `ChatMessage`. `src/core/chat/settings.ts`: validate the items (malformed dropped one by one, unknown kinds and fields kept), and normalize a message saved while streaming to interrupted (Decision 7). Verify: `tests/settings-sections.test.cjs` (or a new `tests/chat-data.test.cjs`):
  - a streaming message loads as interrupted, with stopped tools and the notice;
  - a malformed item is dropped and the others kept;
  - an unknown kind is kept.
- [ ] 6.2 Migration step 2 → 3 in `src/core/settings/migrations.ts`, `SETTINGS_VERSION = 3`. Verify: `tests/settings-migrations.test.cjs`:
  - a completed reply → one text item;
  - `…\n\n_Cancelled_` → text plus a cancelled notice, `content` without the note;
  - `_Error: x_` alone → only an error notice, and `content` is empty;
  - the crash note → `stopped-unexpectedly`;
  - user messages unchanged;
  - data at version 3 unchanged;
  - `readVersion` and the store's newer-version rule with version 4.
- [ ] 6.3 Group check.

## 7. Chat UI

- [ ] 7.1 `src/ui/chat/transcript-view.ts`: keyed mount and update by id, one renderer per kind, an error line and an error log when a renderer throws, follow the bottom only within 40 px. Verify with a DOM fake (`tests/transcript-view.test.cjs`):
  - updates touch only the changed ids;
  - a throwing renderer leaves the other items and logs "A part of the reply could not be shown" at error.
- [ ] 7.2 `src/ui/chat/markdown-stream.ts`: closed blocks rendered once, the open block throttled at 100 ms (trailing), an open fence closed for display, a full render at the end, renders serialized, a plain-text fallback with a warn line. Verify with a fake `MarkdownRenderer` and fake timers:
  - five deltas within 100 ms → one render of the open block;
  - a closed block is rendered exactly once;
  - a rejecting render shows text and logs a warn line once.
- [ ] 7.3 Renderers in `src/ui/chat/renderers/`:
  - text;
  - reasoning ("Thought for N s", at least 1, "Thinking…" while running);
  - tool (row, IN and OUT, 40 lines or 4,000 characters, "Show all", diff detection, MCP tag, duration, denied reason);
  - subagent (nested);
  - notice;
  - fold (count, expand).

  Verify: renderer tests on the DOM fake for each scenario of the requirements "Tool calls show as compact blocks that expand", "A denied tool call shows as denied, with the reason", "Calls in a row of the same MCP tool fold into one row", "Sub-agent work is grouped under its sub-agent" and "Reasoning shows collapsed, only when the model sends it".
- [ ] 7.4 `src/ui/chat/status-line.ts` and `todo-list.ts`.
  - Status line, running: spinner, intent (else "Working"), elapsed time at 1 Hz, "Esc to stop". Idle: model and context %, hidden when unknown.
  - Todo list: checklist, hidden when empty or unavailable.

  Verify: tests with fake timers and the scenarios of "The chat shows a status line" and "The chat shows the agent's todo list" (30,000 / 200,000 → "15%").
- [ ] 7.5 Wire into `src/chatView.ts`:
  - one `ReplyTranscript` per running reply;
  - the transcript view replaces `renderMessage` and `updateMessageContent`;
  - `content` set from the reply text and the notice as an item (replaces `finalMessageText`);
  - Copy and Insert on `content` only, hidden when it is empty;
  - the status line and todo list below the messages;
  - message times on the user's message and the reply in both modes, as today (small, muted); block times only in verbose;
  - a rejected save caught and logged at error.

  Verify: the chat view tests from 1.1 and 1.2 green after updating only the assertions that the specs change (text now in items, the note no longer in `content`), plus tests for:
  - "Copy and Insert use only the reply's own text" (three scenarios);
  - cancel while a tool runs → the tool is stopped;
  - an error after a tool → the block stays, with the error below;
  - "Could not save the conversation" at error.
- [ ] 7.6 Compact and verbose: a toolbar button and the command "Toggle verbose transcript" in `main.ts` (no hotkey, acts on the active chat view, else the first). The flag is per view and not saved. A debug log line on each toggle. Verify:
  - a test that the command toggles the view's flag and re-renders;
  - a reopened view starts compact;
  - `plugin-load.test.cjs` lists the new command;
  - the data file has no new key.
- [ ] 7.7 `styles.css`: the status-dot line, rows, IN and OUT, status line, todo list, the verbose meta line. Theme variables only. Verify: `npm run build:release`; the look is judged in 9.7.
- [ ] 7.8 Group check.

## 8. Documentation

- [ ] 8.1 `docs/architecture.md`:
  - Source files: the new `core/turn/`, `core/chat/transcript/`, `core/chat-session/` modules, `adapters/sdk/session.ts`, `ui/chat/`; remove `turnRunner.ts` and `chatSession.ts`;
  - Ports: `CopilotSession` built;
  - Key patterns: turns, the transcript, settings version 3;
  - Data flow (editor actions): step 3 to `TurnEvent`;
  - Migration of existing code: the `turnRunner` and `chatSession` lines done, and how far `chatView.ts` moved.

  Verify: every path named exists (`ls`).
- [ ] 8.2 `AGENTS.md` Pitfalls: `runTurn` and `RuntimeLost` now live in `src/core/turn/`, and the session type is the `CopilotSession` port. `docs/product-spec.md` Getting started: M1 started with chat-transcript. Verify: `grep -n turnRunner AGENTS.md docs/` finds only historical mentions.
- [ ] 8.3 `docs/known-gaps.md`: set the rows this change fixes when its code is in (FR-4 row, F14 "save while a reply streams", the chat-controls note row partly). Check the new rows added at proposal time against what was built. Verify: the rows read as in proposal.md, Known gaps.
- [ ] 8.4 Group check.

## 9. Manual checks

Through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks in Obsidian). The loop is `npm run build` → `obsidian plugin:reload id=copilot-agents`, then the act and verify steps below. Record each result here with the date.

- [ ] 9.1 Confirm the dev vault: `obsidian eval code="app.vault.getName()"` matches the vault in `copy-to-obsidian.sh`. Stop and ask if not.
- [ ] 9.2 **Denied tool call:**
  1. Open the chat (`obsidian command id=copilot-agents:open-copilot-chat`).
  2. Send "Read the file ./notes.txt and tell me its first line" through `eval` (set the input value, call `handleSendMessage()`).
  3. Expect: a tool row with the denied status appears before the answer text. Expanding it (click through `eval`) shows "Tools are not available in this plugin". `obsidian dev:errors` is empty.
  4. The log has "Turn ended … 1 tool call, 1 denied" at info.
  5. Take `obsidian dev:screenshot path=<scratch>/denied.png`.
- [ ] 9.3 **Reasoning model:**
  1. Pick `gpt-6-luna` in the model picker (`eval`).
  2. Send "What is 17 × 23 − 19?".
  3. Expect: "Thinking…" while it streams, then a collapsed "Thought for N s" (N ≥ 1) above the answer. Verbose shows the text.
  4. Take a screenshot.
- [ ] 9.4 **Cancel mid-tool:**
  1. Send a prompt that delegates to a sub-agent (probe "Extra").
  2. Call `handleAbort()` through `eval` while the sub-agent block is running.
  3. Expect: the block shows as stopped, the reply has the cancelled note, and the button is back to Send after the CLI confirms.
  4. Copy holds only the text (read the clipboard through `eval`).
- [ ] 9.5 **Verbose toggle:**
  1. Run `obsidian command id=copilot-agents:toggle-verbose-transcript`.
  2. Expect: block start times, duration and tokens, all arguments, reasoning expanded. Message times show in both modes.
  3. Run it again: compact.
  4. `data.json` has no new key.
  5. Take screenshots of both.
- [ ] 9.6 **Reload and saved transcript:**
  1. After 9.2 to 9.4, run `obsidian plugin:reload id=copilot-agents` and reopen the chat.
  2. Expect: the denied tool block and the stopped sub-agent block are shown and expand with their saved IN and OUT. There is no reasoning line, and Copy works.
  3. Then start a long reply and reload while it streams.
  4. Expect after reopening: that reply shows as interrupted, rendered as Markdown, with Copy and Insert.
  5. `settingsVersion` in `data.json` is 3.
- [ ] 9.7 **(human) Look:** judge the layout against the Claude Code transcript (status dots, bold tool name, spacing, the status line) in a light and a dark theme, from the screenshots of 9.2 to 9.5 or live.
- [ ] 9.8 **Todos:**
  1. Send the probe's three-step prompt.
  2. Expect: the checklist appears above the status line with three items, then all checked.
  3. The log has "Todos read" at debug when the level is debug.

## Workflow follow-up

- Run `openspec-verify-change` before archiving and after every fix. Archive only with no critical issues and every warning fixed or accepted by the human.
- Before archiving, check `docs/known-gaps.md` and the capability table in `docs/product-spec.md`.
- Next change: `chat-queue` (chat-session), which modifies "Chat turns do not overlap".
