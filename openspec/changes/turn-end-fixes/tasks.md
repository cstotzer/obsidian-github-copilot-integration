# Tasks

Known gaps this change fixes (register kept outside this repo; updated after the merge, not here):
- *chat-session:* "After a new conversation is started while a turn runs, the status line of the new, empty conversation shows the earlier conversation's context use once that turn ends: the ended turn's `statusLine.stop()` uses its own conversation." Status after this change: **fixed (turn-end-fixes)**, tasks 2.1 and 4.2.
- *chat-session:* "The `chat-session` info line 'Turn ended: …, N denied' counts every call the CLI ends with code `denied`, so a refusal by the plugin (a write refused before its card, a refused hook) counts as denied, though its block shows it as refused or failed." Status after this change: **fixed (turn-end-fixes)**, task 3.1.
- Found while applying: none yet (add each new gap here and in proposal.md, with its status).

## 1. Tests first for the touched baseline (green on today's code)

- [x] 1.1 Pin today's behaviour before changing it: in `tests/chat-turns.test.cjs` give `createChat` an optional recording status-line fake (`start`, `setIntent`, `stop`, `showIdle`) and add a test that a turn ending in the current conversation stops the status line with that conversation's model and the context use from its `context` event ("Idle after a turn"); in `tests/chat-session-manager.test.cjs` add a test that a turn with a broker `tool-ending` `denied-policy` before the CLI's `denied` end logs "1 tool call, 1 denied" ("A turn at level info"). Verify: `npm test` passes on unchanged code.

## 2. Status line at the turn end (Decision 1)

- [x] 2.1 Write the failing test first in `tests/chat-turns.test.cjs`: a turn reports a `context` event, the user starts a new conversation (`createNewThread()`), then the turn ends; the last `stop()` gets the new conversation's model and no context use, and the view's `contextUse` still holds the earlier conversation's value ("A new conversation while a turn runs"). Then change `runTurnFor()` in `src/chatView.ts` to stop the status line with the current conversation's idle values through one helper shared with `updateIdleStatus()`. Verify: the new test fails before and passes after; `npm test` and `npm run build:release` pass.

## 3. Turn counts from the known endings (Decisions 2 and 3)

- [x] 3.1 Write the failing tests first in `tests/chat-session-manager.test.cjs` with the recording Log (source `chat-session`, level info, full text): a turn with a user denial (`permission-resolved` `denied-user`), a refusal (`tool-ending` `refused`) and a success logs "3 tool calls, 1 denied, 1 refused"; a turn whose open card is cancelled (`denied-stopped`, then the CLI's `denied`) logs "0 denied" and no refused field; a bare CLI `denied` with no strong ending counts as neither; the line holds no reason or detail text. Update the existing `denied-tool` log test to send the broker's `tool-ending` (`denied-policy`) before the fixture's CLI end. Then make `TurnStats` keep each call's ending (card answer first, `tool-ending` replaces, `tool-complete` no longer counts denied) and `logTurnEnd()` write the counts; the counting stays in `src/core/`. Verify: the new tests fail before and pass after; `npm test` and `npm run build:release` pass.

## 4. Full check and manual checks (Obsidian CLI, dev vault)

- [ ] 4.1 Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release`; all pass. Record the test count here.
- [ ] 4.2 Manual check of the status line. First `obsidian eval code="app.vault.getName()"` must name the dev vault that `copy-to-obsidian.sh` copies into; stop and ask otherwise. Then `npm run build`, `obsidian plugin:reload id=copilot-agents`, `obsidian dev:errors` (empty). In the chat, send a prompt that runs long enough to start a new conversation mid-turn (for example "List the folders at the vault root with your vault tools, then summarise two notes."), driven through `obsidian eval` (set `.copilot-chat-input`'s value, dispatch `input`, click Send). Wait until the status line has shown context use in an earlier turn of the same conversation (or let one turn complete first), start a second turn, click New conversation while it runs, wait until the button reads Send. Expected: the status line's context part is hidden (no "% context used") and the model shown is the new conversation's model; `obsidian dev:screenshot path=…` taken; `obsidian dev:console level=error` and `obsidian dev:errors` empty. Record the commands and results here.
- [ ] 4.3 Manual check of the turn log (log level debug or info, log file from `diagnostics.path`): with "Agents can change notes" already on (do not change settings through `eval`; if it is off, mark this step "(human)" for turning it on), in one prompt ask the agent to create `.obsidian/Notes.md` (its block shows "refused: config") and to fetch a URL, denying the fetch card. Expected: that turn's "Turn ended" line shows "1 denied" and "1 refused"; a turn with no refusals shows no refused field. Record the log lines (counts only) here.
- [ ] 4.4 Run `openspec validate turn-end-fixes --strict` and the verify workflow (`openspec-verify-change`); fix every critical issue and warning, re-run verify after each fix; record any warning Christoph accepts, with its reason, here. Confirm the known-gaps list at the top is complete with statuses.

## Workflow follow-up

- Archive the change (`openspec-archive-change`) only when verify reports no critical issues and every warning is fixed or accepted by Christoph.
- Commit on `claude/project-thread-ubro2w`, push, open the PR into `release/1.5`; the PR description notes that the denied count no longer includes cancelled cards and plugin refusals, and that Decision 3's wording awaits Christoph's decision.
- After the merge, update the known-gaps register (outside this repo) with the two gaps above as fixed.
