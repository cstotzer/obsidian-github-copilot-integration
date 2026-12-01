# Tasks

Every group ends with `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` passing. Design references are to `design.md`.

## 1. Baseline tests and fixtures

- [x] 1.1 List the existing tests that cover the baseline requirements this change touches. Run them green against the current code, and record them here:
  - chat-session: "The reply streams into the chat", "Cancel stops the chat turn on the CLI", "A failed chat turn shows the error and stays final", "A cancel the CLI does not confirm drops the session";
  - conversation-history: "A conversation is saved when a reply ends", "The chat reopens the current conversation";
  - chat-controls: "Copy puts the reply on the clipboard", "Insert puts the reply into an open note".

  Verify: `npm test`; the list with `file:line` per requirement.
  - 2026-12-01, green against the code before the change (619 tests):
    - **The reply streams into the chat:** `tests/turn-runner.test.cjs:37`, `:67`; new in 1.2: `tests/chat-turns.test.cjs:276`, `:292`.
    - **Cancel stops the chat turn on the CLI:** `tests/turn-runner.test.cjs:104`, `:140`; `tests/chat-turns.test.cjs:189`, `:214`.
    - **A failed chat turn shows the error and stays final:** `tests/turn-runner.test.cjs:149`; `tests/chat-turns.test.cjs:320`.
    - **A cancel the CLI does not confirm drops the session:** `tests/turn-runner.test.cjs:124`; `tests/chat-turns.test.cjs:92`, `:116`.
    - **A conversation is saved when a reply ends:** `tests/settings-baseline.test.cjs:305`; new in 1.2: `tests/chat-turns.test.cjs:302`.
    - **The chat reopens the current conversation:** `tests/settings-baseline.test.cjs:314`; `tests/settings-plugin.test.cjs:286`.
    - **Copy puts the reply on the clipboard**, **Insert puts the reply into an open note:** none existed; added in 1.2.
- [x] 1.2 Add the missing baseline tests against the current code, before any code moves:
  - the chat view shows the text received after each chunk, and the final message for a reply without chunks (harness in `tests/chat-turns.test.cjs`);
  - a reply that ends completed, failed or cancelled is saved (`saveCount` and the saved message);
  - `renderMessages()` shows the saved messages in order. Use a minimal DOM fake.

  Verify: `npm test` green on the unchanged code.
  - 2026-12-01: added in `tests/chat-turns.test.cjs`: the text after each chunk and the final text; a reply without chunks; saved after completed, failed and cancelled; Copy and Insert (chat-controls) with a new `tests/helpers/fake-dom.cjs`; Insert without a note. 621 tests green on the unchanged code. The reopen order was already covered (`settings-baseline.test.cjs:314`).
- [x] 1.3 Add an opt-in integration test `tests-integration/turn-events.test.cjs` (needs `copilot login`, skips otherwise). With the plugin's session policy it checks probe results 1, 2 and 4 against the installed CLI:
  - `tool.execution_start` comes before `permission.requested`, and the denied call ends with `error.code === "denied"`;
  - `session.todos_changed` fires and `readSqlTodosWithDependencies` returns rows;
  - with no user-input handler, no `user_input.requested` arrives and the turn ends with `session.idle`.

  Verify: `npm run test:integration` on this Mac; the result and CLI version recorded here.
  - 2026-12-01, agent, macOS: `node --test tests-integration/turn-events.test.cjs` → 3 of 3 pass on CLI 1.0.117 (protocol 4), model `claude-sonnet-5.5` (override with `COPILOT_TEST_MODEL`); `todos_changed` fired 4 times.
- [x] 1.4 Record one redacted event log per probe case (denied tool, todos, reasoning on `gpt-6-luna`, question, sub-agent) as `tests/fixtures/turn-events/<case>.json`. The recorder script stays outside the repo.
  - Text, reasoning, prompts, arguments and output are replaced by placeholders of the same length.
  - Ids, types, order, `agentId` and `timestamp` are kept.

  Verify: `grep` for the probe prompts and for the user's home path in the fixtures finds nothing; a reviewer reads one file.
  - 2026-12-01: `denied-tool.json` (claude-haiku-4.5, 237 events: text, denied `view`, text), `todos.json` (claude-sonnet-5.5, 310 events, 3 × `sql`, 4 × `todos_changed`, plus the todo read), `reasoning.json` (gpt-6-luna, 219 events, 76 reasoning deltas), `question.json` (claude-sonnet-5.5, 90 events), `subagent.json` (claude-sonnet-5.5, 130 events, `task` → sub-agent). Events of types the transcript does not map keep only type, ids and time. No prompt text, home path or user name. Kept: names the model chose itself (the sub-agent's display name, the todo ids). Read by the agent; the human reviews one file at verify.

## 2. Core turn events and the session port

- [x] 2.1 `src/core/turn/events.ts`: the `TurnEvent` union with `at` and `agentId` (Decision 2). `src/core/ports/copilot-session.ts`: the `CopilotSession` port with `send`, `on`, `abort`, `disconnect`, `readTodos`, and `TodosUnavailable`. Verify: `npm run typecheck`, `npm run lint`.
- [x] 2.2 Move `src/turnRunner.ts` to `src/core/turn/run-turn.ts` (with `RuntimeLost` and `isRuntimeLost`) on the port. Add `onEvent`. `onDelta` gets root-agent text deltas only. `TurnResult.text` ignores sub-agent messages. Update the imports in `main.ts` and `chatView.ts`, and delete `src/turnRunner.ts`. Verify: `tests/turn-runner.test.cjs`, ported to `TurnEvent`s with unchanged assertions, plus new tests:
  - `onEvent` gets every event while running and none after the end;
  - an `activity` event re-arms inactivity;
  - a sub-agent's `message` never becomes the final text.
  - 2026-12-01: `tests/turn-runner.test.cjs` keeps its 11 tests unchanged in meaning; its fake session (`tests/helpers/fake-session.cjs`, shared with the chat tests) sends SDK-shaped events through the real `mapSessionEvent`. New: `onEvent` while running only, `activity` re-arms inactivity, a sub-agent's text never becomes the reply text, and a sub-agent's `session.idle` does not end the turn (mapped to `activity` by the adapter). The integration test `turn-lifecycle.test.cjs` wraps its sessions in `SdkSession`.
- [x] 2.3 Add a fixture case to `tests/architecture-rules.test.cjs`: an SDK import in `src/core/turn/` is reported. Verify: `npm test`.
  - 2026-12-01: fixtures `src/core/turn/forbidden.ts` (SDK type, `obsidian`, an adapter) and `src/ui/chat/forbidden.ts` (SDK type, an adapter) are reported; no lint change was needed.
- [x] 2.4 Group check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build:release`.

  - 2026-12-01: 629 tests, lint, typecheck and the release build pass. Task 3.2 (the runtime returns `SdkSession`) was done here, because `main.ts` passes the runtime's sessions to the moved `runTurn`.
## 3. SDK adapter

- [x] 3.1 `src/adapters/sdk/session.ts`:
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
  - 2026-12-01: `tests/sdk-session.test.cjs`, 10 tests: the mapped shape of the denied-tool and sub-agent fixtures, times from the CLI's timestamps, todos and reasoning, the question fixture, unmapped types (`model.*`, `streaming_delta`, `permission.*`, `user_input.*`), a sub-agent's `idle`, `error` and `todos_changed` not mapped, the MCP server and shell command, the dropped-type debug line once per type, and `readTodos` with its shape check.
- [x] 3.2 `SdkCopilotRuntime.createSession`/`resumeSession` return `SdkSession`. The runtime's session type becomes the port. Verify: `tests/sdk-copilot-runtime.test.cjs`, `tests/runtime-manager.test.cjs` green; `npm run typecheck`.
  - 2026-12-01: done with group 2. The SDK session is reachable as `SdkSession.sdk` for the adapter's tests. The sessions log under `chat-session` (`sessionLog` option of the factory, set in `main.ts`).
- [x] 3.3 Group check.

  - 2026-12-01: 639 tests, lint, typecheck and the release build pass.
## 4. Core transcript

- [x] 4.1 `src/core/chat/transcript/items.ts` (the item model, Decision 3) and `reducer.ts`:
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
  - 2026-12-01: `src/core/chat/transcript/items.ts`, `reducer.ts` (with `omit.ts`). The state is normalized: items by id plus one ordered list per agent (`ROOT`, or the sub-agent's `agentId`), so updates stay small. `transcriptTree()` gives the nested tree for rendering and saving. Tool items hold `argsText` (formatted JSON) instead of the raw arguments, so the saved limit cuts one string. `tests/transcript-reducer.test.cjs` (12 reducer tests on the fixtures and synthetic events). Also covered: a sub-agent event without its start (anomaly `agent-without-start`), deltas without a message id, shell output without ANSI, compaction as one notice, intent and context of the main agent only.
- [x] 4.2 `summary.ts` (title, main argument, path shortening at `/` and `\`), `fold.ts` (consecutive same MCP tool, worst status), `reply-text.ts` (root text items joined by a blank line), `ansi.ts` (the inlined `ansi-regex` pattern with its MIT notice), `markdown-blocks.ts` (`splitBlocks`, open fences). Verify: `tests/transcript-helpers.test.cjs`:
  - the summary per tool kind;
  - a Windows path;
  - folding three calls in a row, but not across another call;
  - the reply text for text, tool, text;
  - ANSI colour codes removed;
  - closed and open blocks, including an unclosed fence and `~~~`.
  - 2026-12-01: `tests/transcript-helpers.test.cjs`, 9 tests. Main-argument order: `command`, `pattern`, `path`, `file_path`, `filePath`, `url`, `description`, `query`, `prompt`, then the first string (a grep shows its pattern, `sql` its description). The ANSI pattern is that of ansi-regex 6.6.0 with its MIT notice.
- [x] 4.3 `saved.ts`: compact to `SavedItem` (limits 2,000 for output, 1,000 for arguments, 200 items, 3 levels; no reasoning; `truncated` counts) and `isSavedItem`. Verify: `tests/transcript-saved.test.cjs`, one test per limit and per dropped field.
  - 2026-12-01: `tests/transcript-saved.test.cjs`, 8 tests. The overflow note has its own notice kind `not-saved` (added to the item model). `readSavedItems()` reads saved items for the chat data section (task 6.1).
- [x] 4.4 `ReplyTranscript` (core): reducer state per reply, anomalies logged at warn, live `items` refreshed at most once per second, `finish()`. Verify: tests with fake timers and the recording logger: "Tool event without a matching start" at warn from `chat-session` with the `toolCallId`.
  - 2026-12-01: `src/core/chat/transcript/reply-transcript.ts`; tests in `tests/transcript-reducer.test.cjs` (the warn line with the tool call id; the saved form refreshed at most once per second; the final text when no text arrived).
- [x] 4.5 Group check.

  - 2026-12-01: 670 tests, lint, typecheck and the release build pass.
## 5. Session manager and todos

- [x] 5.1 Move `src/chatSession.ts` to `src/core/chat-session/session-manager.ts` on the port. `sendMessage(thread, prompt, { onEvent, signal })`, and delete the old file. Verify: the `chat:` tests in `tests/chat-turns.test.cjs` green with the moved module, including unconfirmed-cancel drop, confirmed-cancel keep, `RuntimeLost` forget, and `beginActivity`.
  - 2026-12-01: `src/core/chat-session/session-manager.ts` with `CHAT_SYSTEM_MESSAGE` and `ChatRuntime`; `src/chatSession.ts` deleted. `sendMessage(thread, prompt, onEvent, signal)` keeps the positional form of the old `onDelta` signature, so the chat view and test harnesses change only the callback. The third constructor argument is now an options object (`timers`, `inactivityMs`, `abortConfirmMs`, `now`, `onTodos`); the old `{ timers }` still fits. The `chat:` tests in `tests/chat-turns.test.cjs` pass unchanged except for the callback of one test (it now picks the deltas out of the events).
- [x] 5.2 Turn log points (Decision 12): "Turn started" and "Turn ended" at info with status, duration, tool calls, denied calls and tokens; event counts at debug; tool start and end at debug with arguments and output. Verify with the recording logger:
  - a fixture turn with one denied call logs "1 tool call" and "1 denied" at info;
  - no info line holds the prompt or reply placeholders;
  - a registered secret inside a tool argument is masked in the debug line.
  - 2026-12-01: `tests/chat-session-manager.test.cjs`. The denied-tool fixture logs "Turn ended: completed, 4200 ms, 1 tool call, 1 denied, tokens … in / … out"; no info line holds the prompt or reply placeholders. "Turn events" (counts) and "Tool started"/"Tool ended" at debug. A secret registered with `logger.addSecret` inside a tool argument is masked.
- [x] 5.3 `src/core/chat-session/todos.ts`, `TodoTracker`:
  - coalesced reads (one in flight, one queued);
  - a read at turn end;
  - disabled on the first failure, with a warn line;
  - re-enabled for a new session;
  - a debug line per read.

  Verify: `tests/todo-tracker.test.cjs` with a fake port: three changes in a row → at most two reads; a failure → hidden and one warn line; a new session → reads again.
  - 2026-12-01: `src/core/chat-session/todos.ts`. Tests in `tests/chat-session-manager.test.cjs`: three changes → two reads; a failure → hidden, one warn line, later changes read nothing; the debug line has the row count, not titles; a new session after a failure reads again; a turn without changes reads nothing. Read at turn end only when the list changed during that turn (design.md Decision 8 says "once at the turn's end"; reading after every turn would cost one experimental call per message for nothing).
- [x] 5.4 Group check.

  - 2026-12-01: 680 tests, lint, typecheck and the release build pass.
## 6. Stored chat data

- [x] 6.1 `src/core/chat/types.ts`: `items` and `turn` on `ChatMessage`. `src/core/chat/settings.ts`: validate the items (malformed dropped one by one, unknown kinds and fields kept), and normalize a message saved while streaming to interrupted (Decision 7). Verify: `tests/settings-sections.test.cjs` (or a new `tests/chat-data.test.cjs`):
  - a streaming message loads as interrupted, with stopped tools and the notice;
  - a malformed item is dropped and the others kept;
  - an unknown kind is kept.
  - 2026-12-01: `ChatMessage.items` (`SavedItem[]`) and `turn` (`ReplyTurn`). `chatSection.read()` reads each message's items with `readSavedItems`, drops a `turn` without a status, and normalizes a reply saved while it streamed. `tests/chat-data.test.cjs`, 4 tests (also: a streaming reply without items becomes text plus the note; items that are not a list are dropped).
- [x] 6.2 Migration step 2 → 3 in `src/core/settings/migrations.ts`, `SETTINGS_VERSION = 3`. Verify: `tests/settings-migrations.test.cjs`:
  - a completed reply → one text item;
  - `…\n\n_Cancelled_` → text plus a cancelled notice, `content` without the note;
  - `_Error: x_` alone → only an error notice, and `content` is empty;
  - the crash note → `stopped-unexpectedly`;
  - user messages unchanged;
  - data at version 3 unchanged;
  - `readVersion` and the store's newer-version rule with version 4.
  - 2026-12-01: the step recognizes exactly the notes the old `finalMessageText` wrote, at the end, alone or after a blank line; italic text that is not such a note stays text. The step is self-contained (no import from the transcript modules), so later changes there cannot change it. 7 new tests in `tests/settings-migrations.test.cjs`; the 1 → 2 tests now check that step alone (`MIGRATIONS[1]`). Tests that pinned "the current version" moved from 2 to 3 (`settings-sections`, `settings-plugin`, `plugin-data`); the newer-version test now uses version 4.
- [x] 6.3 Group check.

  - 2026-12-01: 691 tests, lint, typecheck and the release build pass.
## 7. Chat UI

- [x] 7.1 `src/ui/chat/transcript-view.ts`: keyed mount and update by id, one renderer per kind, an error line and an error log when a renderer throws, follow the bottom only within 40 px. Verify with a DOM fake (`tests/transcript-view.test.cjs`):
  - updates touch only the changed ids;
  - a throwing renderer leaves the other items and logs "A part of the reply could not be shown" at error.
  - 2026-12-01: `src/ui/chat/transcript-view.ts` on `keyed-list.ts` (entries by id, updated only when their object changed, moved into order, an error line plus an error log when a view throws) and `context.ts` (`RenderContext`: Markdown renderer, `setIcon`, log, timers, verbose). `tests/transcript-view.test.cjs` on `tests/helpers/fake-dom.cjs`. Following the bottom only within 40 px lives in the chat view (`isNearBottom`, `scrollToBottom(force)`), which owns the scrolled element; sending a message and reopening a conversation still scroll to the end. Test in `tests/chat-turns.test.cjs`.
- [x] 7.2 `src/ui/chat/markdown-stream.ts`: closed blocks rendered once, the open block throttled at 100 ms (trailing), an open fence closed for display, a full render at the end, renders serialized, a plain-text fallback with a warn line. Verify with a fake `MarkdownRenderer` and fake timers:
  - five deltas within 100 ms → one render of the open block;
  - a closed block is rendered exactly once;
  - a rejecting render shows text and logs a warn line once.
  - 2026-12-01: `src/ui/chat/markdown-stream.ts` with `OPEN_BLOCK_MS = 100`; tests in `tests/transcript-view.test.cjs` (five deltas → one render; a finished block rendered exactly once and its element kept; an open fence rendered as code and the end rendered whole once; a failing render as plain text with one warn line per item).
- [x] 7.3 Renderers in `src/ui/chat/renderers/`:
  - text;
  - reasoning ("Thought for N s", at least 1, "Thinking…" while running);
  - tool (row, IN and OUT, 40 lines or 4,000 characters, "Show all", diff detection, MCP tag, duration, denied reason);
  - subagent (nested);
  - notice;
  - fold (count, expand).

  Verify: renderer tests on the DOM fake for each scenario of the requirements "Tool calls show as compact blocks that expand", "A denied tool call shows as denied, with the reason", "Calls in a row of the same MCP tool fold into one row", "Sub-agent work is grouped under its sub-agent" and "Reasoning shows collapsed, only when the model sends it".
  - 2026-12-01: `src/ui/chat/renderers/simple.ts` (text, reasoning, notice, user, hidden kinds) and `renderers/blocks.ts` (tool, sub-agent, fold). Tests for every scenario of the five requirements named, plus a saved block that was cut and verbose IN. Built differently from design.md Decision 9: a sub-agent block is open while it runs and closes when it ends, unless the user opened or closed it. The spec scenario "the sub-agent's answer shows inside that block when it arrives" needs it visible while running. With a title, the row also shows the shortened main argument, so a file read names its file.
- [x] 7.4 `src/ui/chat/status-line.ts` and `todo-list.ts`.
  - Status line, running: spinner, intent (else "Working"), elapsed time at 1 Hz, "Esc to stop". Idle: model and context %, hidden when unknown.
  - Todo list: checklist, hidden when empty or unavailable.

  Verify: tests with fake timers and the scenarios of "The chat shows a status line" and "The chat shows the agent's todo list" (30,000 / 200,000 → "15%").
  - 2026-12-01: `src/ui/chat/status-line.ts`, `todo-list.ts`; tests with fake timers ("12 s", "Working", "Esc to stop"; "15% context used" for 30,000 / 200,000; hidden without a report; the checklist pending → done, hidden when empty or unavailable).
- [x] 7.5 Wire into `src/chatView.ts`:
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
  - 2026-12-01: `src/chatView.ts`: `ReplyTranscript` per running reply; `TranscriptView` per shown reply (`renderMessage`); `finalMessageText` replaced by `replyOutcome()` and the reply's notice; `content` is the reply text, kept current during the turn, with the saved items refreshed at most once per second; `turn` with status, duration and tokens; the status line and the todo list between the messages and the input; message times in both modes, hover-revealed as before, plus the verbose meta line; `saveSettings()` catches and logs. `STARTING_TEXT` is now plain text in the reply's starting line. Tests in `tests/chat-turns.test.cjs`: the assertions that read a note from `content` now read the notice (10 tests, `noteOf`). New: Copy and Insert text across a tool block, cancel while a tool runs, error after a tool, no buttons on a note-only reply (real `renderMessage` on the fake DOM), "Could not save the conversation" at error.
- [x] 7.6 Compact and verbose: a toolbar button and the command "Toggle verbose transcript" in `main.ts` (no hotkey, acts on the active chat view, else the first). The flag is per view and not saved. A debug log line on each toggle. Verify:
  - a test that the command toggles the view's flag and re-renders;
  - a reopened view starts compact;
  - `plugin-load.test.cjs` lists the new command;
  - the data file has no new key.
  - 2026-12-01: toolbar button (`list-tree` icon) and the command `toggle-verbose-transcript` in `main.ts` (`toggleVerboseTranscript()`). Tests: this view only, a debug line, a new view starts compact, the command acts on the active view else the first; `plugin-load.test.cjs` lists the command. Verbose also sets `is-verbose` on the view, which shows the block start times and the reply meta line through CSS.
- [x] 7.7 `styles.css`: the status-dot line, rows, IN and OUT, status line, todo list, the verbose meta line. Theme variables only. Verify: `npm run build:release`; the look is judged in 9.7.
  - 2026-12-01: transcript styles appended to `styles.css`: the dot line, rows, IN, OUT and DENIED sections, nested blocks, notices, the todo list, the status line, the verbose meta line. Theme variables only.
- [x] 7.8 Group check.

  - 2026-12-01: 720 tests, lint, typecheck and the release build pass.
## 8. Documentation

- [x] 8.1 `docs/architecture.md`:
  - Source files: the new `core/turn/`, `core/chat/transcript/`, `core/chat-session/` modules, `adapters/sdk/session.ts`, `ui/chat/`; remove `turnRunner.ts` and `chatSession.ts`;
  - Ports: `CopilotSession` built;
  - Key patterns: turns, the transcript, settings version 3;
  - Data flow (editor actions): step 3 to `TurnEvent`;
  - Migration of existing code: the `turnRunner` and `chatSession` lines done, and how far `chatView.ts` moved.

  Verify: every path named exists (`ls`).
  - 2026-12-01: Source files (new `core/turn/`, `core/chat-session/session-manager.ts` and `todos.ts`, `core/chat/transcript/`, `ui/chat/`, `adapters/sdk/session.ts`; `turnRunner.ts` and `chatSession.ts` removed), the crash bullet's `RuntimeLost` path, Key patterns (turns, the transcript, settings version 3), Tests (fake session, fake DOM, fixtures, `turn-events.test.cjs`), Ports (`CopilotSession` built), Modules per capability (chat-session), Data flow step 3, Migration of existing code. Every path named exists.
- [x] 8.2 `AGENTS.md` Pitfalls: `runTurn` and `RuntimeLost` now live in `src/core/turn/`, and the session type is the `CopilotSession` port. `docs/product-spec.md` Getting started: M1 started with chat-transcript. Verify: `grep -n turnRunner AGENTS.md docs/` finds only historical mentions.
  - 2026-12-01: AGENTS.md (Copilot runtime pitfall: the `CopilotSession` port, the adapter mapping, `src/core/turn/`, ADR 0019); `docs/product-spec.md` Getting started (M1 started with chat-transcript; next `chat-queue`). `grep turnRunner` finds only the migration notes.
- [x] 8.3 `docs/known-gaps.md`: set the rows this change fixes when its code is in (FR-4 row, F14 "save while a reply streams", the chat-controls note row partly). Check the new rows added at proposal time against what was built. Verify: the rows read as in proposal.md, Known gaps.
  - 2026-12-01: FR-4 row → fixed; F14 "save while a reply streams" → fixed; the chat-controls note row → partly fixed. The four rows added at proposal time match what was built.
- [x] 8.4 Group check.

  - 2026-12-01: 721 tests, lint, typecheck and the release build pass.
## 9. Manual checks

Through the Obsidian CLI against the dev vault (AGENTS.md, Manual checks in Obsidian). The loop is `npm run build` → `obsidian plugin:reload id=copilot-agents`, then the act and verify steps below. Record each result here with the date.

- [x] 9.1 Confirm the dev vault: `obsidian eval code="app.vault.getName()"` matches the vault in `copy-to-obsidian.sh`. Stop and ask if not.
  - 2026-12-01, agent: `obsidian eval code="app.vault.getName()"` → `data-engineering-wiki-main`, the vault in `copy-to-obsidian.sh`. `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors` → none.
- [x] 9.2 **Denied tool call:**
  1. Open the chat (`obsidian command id=copilot-agents:open-copilot-chat`).
  2. Send "Read the file ./notes.txt and tell me its first line" through `eval` (set the input value, call `handleSendMessage()`).
  3. Expect: a tool row with the denied status appears before the answer text. Expanding it (click through `eval`) shows "Tools are not available in this plugin". `obsidian dev:errors` is empty.
  4. The log has "Turn ended … 1 tool call, 1 denied" at info.
  5. Take `obsidian dev:screenshot path=<scratch>/denied.png`.
  - 2026-12-01, agent, `claude-sonnet-5.5`: the reply showed text, then the `view` block as denied ("Viewing file …/workspace/notes.txt"), then text, in that order. Expanded: IN with the path, DENIED with "The user rejected this tool call. User feedback: Tools are not available in this Obsidian plugin. …". Log: "Turn started" and "Turn ended: completed, 3274 ms, 1 tool call, 1 denied, tokens 49181 in / 182 out" at info from `chat-session`. `dev:errors` empty. Screenshot `denied.png`.
- [x] 9.3 **Reasoning model:**
  1. Pick `gpt-6-luna` in the model picker (`eval`).
  2. Send "What is 17 × 23 − 19?".
  3. Expect: "Thinking…" while it streams, then a collapsed "Thought for N s" (N ≥ 1) above the answer. Verbose shows the text.
  4. Take a screenshot.
  - 2026-12-01, agent. `gpt-6-luna` answered once without reasoning (no reasoning line, correct), then sent one `assistant.reasoning` with empty content and no deltas. The first build showed that as an empty "Thought for 1 s". Fixed: the reducer ignores reasoning without text (test in `tests/transcript-reducer.test.cjs`; recorded in design.md, Probe results 3). With `claude-haiku-4.5`: "Thinking…" while it streamed, then a collapsed "Thought for 1 s" that expanded to 406 characters; the saved reply holds only the text item. Screenshot `reasoning.png`.
- [x] 9.4 **Cancel mid-tool:**
  1. Send a prompt that delegates to a sub-agent (probe "Extra").
  2. Call `handleAbort()` through `eval` while the sub-agent block is running.
  3. Expect: the block shows as stopped, the reply has the cancelled note, and the button is back to Send after the CLI confirms.
  4. Copy holds only the text (read the clipboard through `eval`).
  - 2026-12-01, agent, `claude-sonnet-5.5`, polling inside Obsidian every 50 ms: the sub-agent block was open and running; `handleAbort()` at 3.9 s. The saved reply: the sub-agent `stopped` and the note "Cancelled"; the button read Send again (enabled) after the CLI confirmed. The reply had no text of its own, so no Copy or Insert ("Reply with only a note"). Found and fixed here: the `task` tool block that becomes a sub-agent block (same id) was updated in place by the tool renderer. The transcript view now keys items by kind and id (test in `tests/transcript-view.test.cjs`). Screenshot `cancel.png`.
- [x] 9.5 **Verbose toggle:**
  1. Run `obsidian command id=copilot-agents:toggle-verbose-transcript`.
  2. Expect: block start times, duration and tokens, all arguments, reasoning expanded. Message times show in both modes.
  3. Run it again: compact.
  4. `data.json` has no new key.
  5. Take screenshots of both.
  - 2026-12-01, agent: `obsidian command id=copilot-agents:toggle-verbose-transcript` on the denied-tool conversation. Verbose: the reply's meta line "4.4 s · in 49k · out 182", block start times shown, every argument as JSON in IN, the message time shown. Toggled again: meta and block times hidden, the message time still shown. `data.json`: `settingsVersion` 3, no new key, no `verbose` anywhere. Screenshots `verbose.png`, `compact.png`. Reasoning expanded in verbose is covered by `tests/transcript-view.test.cjs` (reasoning is not saved, so a re-rendered conversation has none to show).
- [x] 9.6 **Reload and saved transcript:**
  1. After 9.2 to 9.4, run `obsidian plugin:reload id=copilot-agents` and reopen the chat.
  2. Expect: the denied tool block and the stopped sub-agent block are shown and expand with their saved IN and OUT. There is no reasoning line, and Copy works.
  3. Then start a long reply and reload while it streams.
  4. Expect after reopening: that reply shows as interrupted, rendered as Markdown, with Copy and Insert.
  5. `settingsVersion` in `data.json` is 3.
  - 2026-12-01, agent, partly: after `obsidian plugin:reload`, the saved current conversation showed the stopped sub-agent and "Cancelled". The denied-tool conversation showed its block and expanded to the saved IN and DENIED, with no reasoning line and with Copy and Insert. `settingsVersion` 3. A reload during a streaming reply does not leave it running: closing the view cancels it, and it is saved as cancelled with its text (rendered headings), the note, and Copy and Insert. A save made while a reply streams writes `streaming: true` with a streaming text item (read from `data.json`). That is the state the load step turns into "interrupted" (`tests/chat-data.test.cjs`). Not run: seeing it end to end needs Obsidian to quit mid-reply without a clean unload (killing the app), which the agent did not do to the human's running Obsidian. Open for the human: start a long reply, force-quit Obsidian (Cmd+Option+Esc) while it streams, reopen the chat, and expect the reply rendered as Markdown with "The reply was interrupted", Copy and Insert. The human could not run it (replies finished too fast) and asked the agent to.
  - 2026-12-01, agent, end to end (asked by the human). Started a 2000-word reply. At 464 characters, saved the chat data (`settingsStore.save('chat')`, as a model change or settings change does mid-turn), then `kill -9` the Obsidian main process. On disk: the reply with `streaming: true`, one text item. `open -a Obsidian`, then opened the chat. The reply showed as ended: headings rendered as Markdown, the note "The reply was interrupted", Copy and Insert (shown on hover, as before), no streaming class, `turn.status` `interrupted`. Screenshot `interrupted.png`. A force-quit with no save during the turn leaves no record of the running reply at all; that is the F18/conversation-history area, not this change. The restart also ended the CLI the killed Obsidian left behind ("Ended a Copilot CLI left behind by an earlier instance (pid 5820, started 8 min ago)", ADR 0018).
- [x] 9.9 **Links in replies** (found by the human while testing, 2026-12-01): `[[links]]` in a reply were not clickable. `MarkdownRenderer` draws them as `a.internal-link`, and a custom view has to open them itself. The chat view now opens a clicked link with `openLinkText` (from the active note; Cmd/Ctrl or a middle click opens a new tab), and sends `hover-link` for page previews (`registerHoverLinkSource`, Cmd/Ctrl by default). Test in `tests/chat-turns.test.cjs`.
  - 2026-12-01, agent: a reply with `See [[SQL Guide]].` rendered in the dev vault (in memory, not saved); a real click on the link opened `Guides/SQL Guide.md`; `dev:errors` empty. 724 tests, lint and typecheck pass. Hover: a `mouseover` with Cmd/Ctrl on the link sent `hover-link` (source `copilot-chat`, link `SQL Guide`), and the Page preview popover opened about 300 ms later. It closed again because a synthetic event leaves no real pointer over it. Spec requirement "Links in a reply open their note" and design.md Decision 13 added after verify (openspec-update-change, 2026-12-01).
- [x] 9.7 **(human) Look:** judge the layout against the Claude Code transcript (status dots, bold tool name, spacing, the status line) in a light and a dark theme, from the screenshots of 9.2 to 9.5 or live.
  - Open (human). Screenshots for the review are in the agent's scratchpad (`denied.png`, `reasoning.png`, `cancel.png`, `verbose.png`, `compact.png`, `todos.png`). Noted by the agent: in the narrow sidebar the row's summary and main argument are cut early; durations of denied and `sql` calls read "0.0 s".
  - 2026-12-01, human: likes the look and feel; it looks appealing and less "techy" than Claude Code's own transcript. Accepted as is.
- [x] 9.8 **Todos:**
  1. Send the probe's three-step prompt.
  2. Expect: the checklist appears above the status line with three items, then all checked.
  3. The log has "Todos read" at debug when the level is debug.

  - 2026-12-01, agent, `claude-sonnet-5.5`: two `sql` blocks ("Create three todos", "Complete steps"), then the answer. The checklist above the status line showed "Naming a cat", "Picking a colour", "Writing a sentence", all done (struck through). Log at debug: three "Todos read {\"rows\":3,…}" lines; no warn. Screenshot `todos.png`.
## Workflow follow-up

- Run `openspec-verify-change` before archiving and after every fix. Archive only with no critical issues and every warning fixed or accepted by the human.
- Before archiving, check `docs/known-gaps.md` and the capability table in `docs/product-spec.md`.
- Next change: `chat-queue` (chat-session), which modifies "Chat turns do not overlap".
