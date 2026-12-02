# Tasks: conversation-resume

Known gaps (register kept outside this repo):
- Fixed for chat: "Sessions are not resumed" (chat-session) and the chat part of F18. Editor actions keep their own sessions; the F18 editor-actions row is unchanged.
- Unchanged, now on purpose: F18 retention. Sessions are kept so that they can be resumed (ADR 0026); `conversation-delete` deletes them with their conversation.
- Partly fixed: status line and todos after a reload. The todo list comes back from a resumed session; the context indicator still fills only after the first turn.
- Found (new row): the same conversation open in two chat views can resume one Copilot session in both. This is for tabs (row 12).

## 1. Baseline first

- [x] 1.1 Check that the touched baseline requirements have tests against the current code, and add any that are missing before changing code. The requirements are chat-session "Each conversation has its own session", "The user picks the model per conversation" (a model change closes the session; the next message runs with the new model), "A session that cannot be created fails the turn and is retried" and "A cancel the CLI does not confirm drops the session" (`tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs`), and conversation-history "A conversation records its Copilot sessions" (`tests/conversation-store.test.cjs`, `tests/chat-turns.test.cjs`). Verify: `npm test` and `npm run build:release` pass.

## 2. Runtime: resume through the runtime manager

- [x] 2.1 In `tests/runtime-manager.test.cjs` (red, then green), add `RuntimeManager.resumeSession(sessionId, options, signal?)` (design.md Decision 2). It waits while Copilot starts and resolves with the runtime's resumed session. It throws `RuntimeNotRunning` when stopped and after shutdown, rejects with an `AbortError` when the signal aborts, and passes a resume failure through `afterRequestFailed()`: a signed-out CLI becomes `RuntimeNotRunning`, other errors pass on unchanged. Add `resumeSession` to `ChatRuntime` in `session-manager.ts`, and to the fake runtimes in `tests/helpers/` that need it. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 3. Core: resume or create in the session manager

- [x] 3.1 In `tests/chat-session-manager.test.cjs` (red, then green), make `getOrCreateSession` resume or create (Decision 1).
  - A conversation with `sessionIds` and no open session resumes the last id, with the same options a create would get now: model, system message for the current "Agents can change notes", tools, agents and hidden built-in agents.
  - It does not call `onSessionCreated`, and reads the todo list once after the resume (Decision 7).
  - A conversation without `sessionIds` creates a session as today.
  - A second message reuses the open session.
  - After `closeSession`, `closeAll` or `forgetAllSessions`, the next message resumes.

  Verify: `npm test` and `npm run build:release` pass.
- [x] 3.2 Fallback (Decision 3), red then green.
  - A resume that rejects with any error other than `RuntimeNotRunning` or `AbortError` creates a new session, calls `onSessionCreated` with the new id, and makes `sendMessage` emit a `session-not-resumed` turn event before the turn's own events.
  - `RuntimeNotRunning` and `AbortError` from a resume pass on without a create.
  - A failed create after a failed resume fails the turn as today, and the next message tries the resume again.

  Verify: `npm test` and `npm run build:release` pass.
- [x] 3.3 Dropped and closing sessions (Decisions 4 and 6), red then green.
  - After a cancel the CLI did not confirm (`dropSession`), the next message in that conversation creates a session instead of resuming, and the mark clears after that create.
  - A message sent while `closeSession`'s `disconnect()` is still pending resumes only after it has settled, also when the disconnect fails.

  Verify: `npm test` and `npm run build:release` pass.
- [x] 3.4 Log points (design.md Log points), with the recording `Log` fake, red then green.
  - info `Session resumed`, with `conversation`, `session` and `model`.
  - warn `Session could not be resumed; starting a new one`, with `conversation`, `session` and the error as a detail.
  - The existing debug `Session created` carries `resumed: true` on the resume path.
  - No message text in any of them.

  Verify: `npm test` and `npm run build:release` pass.
- [x] 3.5 Approvals start empty (Decision 8). A test in `tests/chat-session-manager.test.cjs` or `tests/sdk-copilot-runtime.test.cjs` shows that a resumed session gets its own new permission broker, so an earlier "Allow for this session" does not cover its calls. Verify: `npm test` and `npm run build:release` pass.

## 4. Transcript: the "earlier turns" line

- [x] 4.1 In `tests/transcript-reducer.test.cjs` (red, then green), add the `session-not-resumed` `TurnEvent` (`src/core/turn/events.ts`) and the `NoticeKind` `not-resumed` (Decision 5). The reducer adds a root notice "Copilot no longer has the earlier turns of this conversation" as the reply's first item. The notice survives `saved.ts` save and load (`tests/transcript-saved.test.cjs`), and the renderer gives it the neutral marker (`tests/transcript-view.test.cjs`). Verify: `npm test` and `npm run build:release` pass.
- [x] 4.2 In `tests/chat-turns.test.cjs` (red, then green), test the chat view end to end with the fake runtime.
  - Switching to an earlier conversation and sending resumes its last session, and the sent message reaches it.
  - Only switching opens nothing.
  - A model change and the next message resume with the new model.
  - A missing session gives a reply whose first item is the notice, and the conversation's saved `sessionIds` gain the new id.
  - A resumed conversation's `sessionIds` stay unchanged after a restart of the view.

  Verify: `npm test` and `npm run build:release` pass.

## 5. Integration tests against the installed CLI

- [x] 5.1 Add `tests-integration/session-resume.test.cjs` (opt-in, `npm run test:integration`). It covers these cases:
  - Result 2026-12-02, CLI 1.0.117 (protocol 4), macOS, `node --test tests-integration/session-resume.test.cjs`: 5/5 passed in 27 s. Same CLI and a new CLI process both answered "Heron". Resume with `claude-sonnet-5.5` and the read-write system message was accepted; the usage events name that model. An unknown id rejects with "Request session.resume failed with message: Failed to load session events: Session not found: <id>". No earlier reply was replayed into the first turn after the resume. The test deletes its session afterwards.
  - **A resumed session keeps the earlier turns.** Tell the agent a word, disconnect, resume by id on the same client and on a new client, ask for the word.
  - **Resume with another model and another system message.** It succeeds and runs with the new model. If the CLI rejects it, record that and make sure the fallback covers it.
  - **Resume of an unknown id rejects.** Record the error text.
  - **No replay.** The first turn after a resume gets only that turn's events.

  Record the CLI version and the results in this file. Verify: `npm run test:integration` passes on this machine; `npm test` and `npm run build:release` pass.

## 6. Docs and checks

- [x] 6.1 Write [ADR 0026](../../../docs/adr/0026-a-conversation-resumes-its-last-copilot-session.md) from `docs/adr/template.md`: a conversation resumes its last recorded Copilot session, and sessions are kept until their conversation is deleted. Status Proposed; capabilities chat-session, conversation-history, later editor-actions and tabs. Add it to `docs/adr/README.md`. Update `docs/architecture.md` (resume in the session manager, `RuntimeManager.resumeSession`, the `session-not-resumed` event). Check `AGENTS.md`: add the resume integration test to the pitfall about re-checking after a CLI update. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass; `openspec validate conversation-resume --strict` passes.
- [x] 6.2 Manual checks in the dev Obsidian instance, with the `obsidian-ui` UI tooling (AGENTS.md, Manual checks). Run `npm run dev:obsidian -- status` (start if needed), `npm run build` and `npm run dev:obsidian -- reload`. Take a screenshot at each step that matters into `.ui-checks/conversation-resume-<step>.png` and check `browser_console_messages` for errors. Record each step and its result here.
  - a) **Switch back.** In conversation A, send "Remember the word Heron. Reply OK." Start a new conversation B and send anything. Switch back to A in the history and ask "Which word did I ask you to remember?" Expected: the reply names Heron, and the log has `Session resumed`.
  - b) **Restart.** Reload the plugin (`dev:obsidian -- reload`), open A and ask again. Expected: Heron, and A's saved `sessionIds` still hold one id.
  - c) **Model change.** In A, pick another model and ask again. Expected: Heron, with the new model.
  - d) **Gone session.** Set A's last session id to an unknown one in its conversation file, with the dev instance stopped (`dev:obsidian -- stop`, edit, `start`). Then send. Expected: the reply starts with the "earlier turns" line, the reply comes, and the log has the warn line. Restore nothing: the new id is recorded.
  - e) **Look.** The "earlier turns" line in compact and verbose views. (human) Christoph confirms it reads as a quiet note, not an error.
  - Finally run `npm run dev:obsidian -- stop`.
  - **Run 2026-12-02** (dev instance through `scripts/dev-obsidian.mjs`, CLI 1.0.117). The `obsidian-ui` MCP tools were not loaded in this session, so the steps were driven over the same CDP port with a small script: `Runtime.evaluate` on the chat view, and `Page.captureScreenshot` for the screenshots in `.ui-checks/`.
    - a) Passed. A got "OK" for "Remember the word Heron", B got "hi". After switching back, A answered "Heron". Log: `Session resumed {"conversation":"1796244941144","session":"ce8cb9e9-…","model":"claude-haiku-5.5"}`. `sessionIds` stayed one id. Screenshot `conversation-resume-a-switch-back.png`.
    - b) Passed. After `dev:obsidian -- reload`, which starts a new CLI, A answered "Heron". `Session resumed` was logged, and the saved file still holds one id.
    - c) Passed. The picker was set to GPT-6.1 Terra (a `change` event on the select) and A answered "Heron". Log: `Session resumed … "model":"gpt-6.1-terra"`. Screenshot `conversation-resume-c-model-change.png`.
    - d) Passed. With the instance stopped, A's `sessionIds` was set to an unknown UUID, then the instance was started. The reply's first item is the `not-resumed` notice "Copilot no longer has the earlier turns of this conversation", followed by "I do not know.", and the turn completed. The warn line was logged with the error "Request session.resume failed … Session not found". `sessionIds` is now [unknown, new id]. Screenshot `conversation-resume-d-gone-session.png`.
    - e) Screenshots taken in compact and verbose view (`conversation-resume-d-gone-session.png`, `conversation-resume-e-verbose.png`): the line shows in italic grey with a neutral dot, as compaction does. Waiting for Christoph's look (human). No ERROR lines in the plugin log during the run.

## Workflow follow-up

- Run `openspec-verify-change`, fix what it reports, archive, and open the PR from `feat/conversation-resume` into `release/1.5`.

## Verify record

- 2026-12-02, first run (`openspec-verify-change`), before the manual checks:
  - Completeness: 11 of 12 tasks done. 5 ADDED or MODIFIED requirements, all with code and tests. 1 removal confirmed: the old "A conversation records its Copilot sessions" said the plugin never resumes; `getOrCreateSession` now resumes.
  - Correctness: every scenario has a unit test (`tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs`, `tests/transcript-*.test.cjs`, `tests/sdk-copilot-runtime.test.cjs`). "Change the model" and "After a restart" are also covered by `tests-integration/session-resume.test.cjs`.
  - Coherence: Decisions 1 to 8 are followed, and the log points match the design table.
  - Issues: 1 critical, task 6.2 (manual checks) still open. It is waiting for the dev vault to be closed in the normal Obsidian, so that the dev instance can start. No warnings.
- 2026-12-02, second run, after the manual checks: 12 of 12 tasks done, no critical issues, no warnings. Only item e (how the line looks) is still open, for Christoph.
