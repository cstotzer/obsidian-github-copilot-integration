# Tasks: message-edit

Known gaps (register kept outside this repo):
- Fixed: open product question 1 / roadmap row 13 ("Edit and resend"), answered with rewind in place (ADR 0028, accepted by Christoph on 2026-12-03).
- Found, not fixed: the agent's todo list from removed turns stays after a rewind (probe P9; no SDK call clears it).
- Found, not fixed: the agent's note edits from removed turns stay in the notes (follow-up `rewind-note-edits`).
- Found, not fixed: messages sent before this change, or in an earlier session of the conversation, can be edited only with a reset of Copilot's memory (follow-up `rewind-older-turns`).

Every group ends with `npm test` and `npm run build:release` passing; groups that touch types also run `npm run lint` and `npm run typecheck`. Commands run one at a time, from the repo root.

## 1. Baseline first

- [x] 1.1 Check that the touched baseline requirements have tests against the current code, and add any that are missing before changing code: chat-session "Chat turns do not overlap" and "Each conversation has its own session" (`tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs`); conversation-history "A conversation is saved when a reply ends" and "A conversation records the Copilot sessions it started" (`tests/conversation-store.test.cjs`); chat-session "The user's message keeps the text as typed" (Copy on the user's message, `tests/message-view.test.cjs`). Verify: `npm test` and `npm run build:release` pass.

## 2. Record where each message is

- [x] 2.1 In `tests/sdk-session.test.cjs` (red, then green): `mapSessionEvent` maps the main agent's `user.message` with an id to `{ type: 'user-turn', eventId }` and leaves a sub-agent's `user.message` unmapped; add `user-turn` to `TurnEventBody` and make the transcript reducer ignore it (`tests/transcript-reducer.test.cjs`). Design Decision 2. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [x] 2.2 `ChatMessage.cli` and `ChatThread.newSessionNext` in `src/core/chat/types.ts`; `readMessage` keeps `cli` only with two non-empty strings, `readThread` keeps `newSessionNext` only as `true` (`tests/conversation-format.test.cjs`); the session manager adds `sessionId` to `user-turn` and logs debug "User turn recorded" (event id only), and the chat view sets `cli` on the turn's user message from the first `user-turn` only (`tests/chat-session-manager.test.cjs`, `tests/chat-turns.test.cjs`, recording Log). Decision 2. Verify: `npm test` and `npm run build:release` pass.

## 3. Rewind on the port

- [x] 3.1 `CopilotSession.rewindTo(eventId)` and `RewindAnswer` in core; `SdkSession.rewindTo` calls `rpc.history.rewind({ eventId, mode: 'conversation' })` (`SdkSessionLike` extended; `tests/sdk-session.test.cjs`); `tests/helpers/fake-session.cjs` gets `rewindTo` with a set answer or error and records calls. Decision 3. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [x] 3.2 New `tests-integration/session-rewind.test.cjs` with the plugin's runtime and chat options (pattern: `tests-integration/session-resume.test.cjs`): the `user-turn` event id of each turn matches a point of `history.listRewindPoints()`; `rewindTo` at turn 2 of 3 answers success and the next turn knows only turn 1; the cut holds after a new CLI process and resume; `session-busy` while a turn runs. Add the AGENTS.md pitfall line (re-run it after every CLI or SDK update). Run `npm run test:integration` against the installed CLI and record the result under "Records".

## 4. Core edit logic

- [x] 4.1 New `src/core/chat-session/message-edit.ts` with `planEdit`, `rewindResult`, `dropFrom` and `editDialogText`, tested first in new `tests/message-edit.test.cjs`: rewind vs reset (`no-record`, `older-session`, `newSessionNext` set), removed count, every outcome mapping (success, the two cleanup outcomes, `session-busy`, unknown, missing, rejection), the drop leaving `sessionIds` unchanged, and each dialog text variant of design.md Decision 10 (N = 0, N > 0, reset, draft). Decisions 4, 8, 10. Verify: `npm test` and `npm run build:release` pass.
- [x] 4.2 `ChatSessionManager.rewind(thread, eventId)` (tests first in `tests/chat-session-manager.test.cjs` with the fake session and a recording Log): uses the open session, else resumes the last one without ever creating one; `not-resumable` and warn "Session could not be resumed for a rewind" on a rejected resume; `RuntimeNotRunning` propagates; `failed: 'turn-running'` during a turn of the thread; activity counted; warn "Rewind failed" and warn "Rewind cleanup failed" with outcome and ids, no text. Decision 5. Verify: `npm test` and `npm run build:release` pass.
- [x] 4.3 Reset (tests first in `tests/chat-session-manager.test.cjs` and `tests/conversation-store.test.cjs`): `resetSession(threadId)` drops the open session like an unconfirmed cancel; `openSession` creates a new session when `thread.newSessionNext` is set, also in a fresh manager (restart), and sends `session-not-resumed` only when messages precede the turn; `recordSession` clears `newSessionNext` and saves; the old id stays in `sessionIds`. Decision 6. Verify: `npm test` and `npm run build:release` pass.

## 5. Chat UI

- [x] 5.1 Edit icon (`pencil`, "Edit") after Copy on every user message (`MessageActions.edit`), hidden while a turn runs through `copilot-turn-running` on the messages container, styles in `styles.css` with theme variables (`tests/message-view.test.cjs`, `tests/chat-styles.test.cjs`). Decision 9. Verify: `npm test` and `npm run build:release` pass.
- [x] 5.2 New `src/ui/chat/message-edit.ts` and its wiring in `src/chatView.ts` (tests first in `tests/chat-turns.test.cjs`): Cancel changes nothing; confirm runs the rewind, then drops, saves at once, logs info "Conversation rewound" (ids, messages dropped, events removed), puts the text as typed into the input with focus and the caret at the end, keeps queued messages; a failed rewind shows the notice of Decision 10 and changes nothing; Copilot not running shows the `RuntimeNotRunning` message; a reset (also after `not-resumable`) drops the session, sets `newSessionNext`, logs info "Rewind not possible; session reset"; a reset edit while Copilot is stopped succeeds (messages dropped, text in the input, `newSessionNext` saved). Decisions 5–8, 10. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [x] 5.3 `plugin.messagesRemoved(id, { reset })` in `src/main.ts` and `messagesRemoved` on the chat view (tests in `tests/chat-turns.test.cjs` with two views): every view showing the conversation re-renders and refreshes its title; on a reset every view drops its open session of it; only the editing view changes its input. Decision 7. Verify: `npm test` and `npm run build:release` pass.

## 6. Docs

- [ ] 6.1 Update `docs/architecture.md` (the `user-turn` event, `rewindTo` on the port, `message-edit.ts` in core and UI, `messagesRemoved`), add ADR 0028 (Accepted) to `docs/adr/README.md`. Verify: `npm test` and `npm run build:release` pass.

## 7. Checks in Obsidian (run in VERIFY)

- [ ] 7.1 UI checks in the dev Obsidian with the `obsidian-ui` MCP (AGENTS.md, Manual checks; screenshots `.ui-checks/message-edit-*.png`): (a) in a new conversation send "My cat is called Miso", "My dog is called Rex", "My bird is called Kiwi"; hover the second user message: Copy and Edit show, Edit's tooltip reads "Edit"; (b) click Edit: the dialog says the message and the 3 messages after it are removed, Copilot forgets them, note edits stay, with a red "Remove and edit"; Cancel changes nothing; (c) Edit again and confirm: the chat shows only the first turn, the input holds "My dog is called Rex" with focus and the caret at the end, the log has "Conversation rewound"; (d) send "What pets do I have? Answer in one line.": the reply names the cat only; (e) while a reply streams, no user message shows Edit; (f) in a conversation saved before this change (no `cli` in its file), Edit's dialog says Copilot's memory is reset; after confirming and sending, the reply starts with the red "Copilot no longer has the earlier turns of this conversation" divider and `sessionIds` in its file holds both ids; (g) with two chat views on the same conversation, an edit in one updates the other. The look of the icon and dialog is Christoph's (human).

## Records

(filled in by APPLY and VERIFY)

- 1.1: every touched baseline requirement already has a test against the current code (chat-session manager and turns: `tests/chat-session-manager.test.cjs` 'baseline: …', `tests/chat-turns.test.cjs` 'no second turn while the first is ending'; conversation saved at reply end: `tests/chat-turns.test.cjs`; recorded sessions: `tests/conversation-store.test.cjs`; Copy: `tests/message-view.test.cjs`). Nothing added; 1541 tests and `build:release` green before any change.

- 3.2: `node --test tests-integration/session-rewind.test.cjs` against the installed CLI 1.0.117 (protocol 4), signed in, 2026-12-03: 5 pass, 0 fail (event ids match `listRewindPoints()`; rewind at turn 2 of 3 answered `success`, 20 events removed, next turn answered "Miso"; same after a new CLI process and resume; `session-busy` while a turn runs, no turn removed). The whole `npm run test:integration` directory was not run to the end.
