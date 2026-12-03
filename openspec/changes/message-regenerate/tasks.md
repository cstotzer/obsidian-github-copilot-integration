# Tasks: message-regenerate

Known gaps (register kept outside this repo):
- Fixed: roadmap row 13 / FR-5, the "regenerate a reply" part (edit was fixed by message-edit; deleting one middle turn stays impossible, the CLI cuts only a suffix).
- Fixed: chat-session, the "earlier turns" divider label colour (muted grey next to a warning-toned line and glyph): the label is orange (Christoph, 2026-12-03).
- Still open, extended: chat-session, the same conversation in two chat views: Regenerate in the second view while the first runs a turn fails safely (`session-busy`, notice, nothing removed), as Edit.
- Still open, extended: chat-controls, messages Copilot cannot rewind to reset Copilot's memory: also for Regenerate (follow-up `rewind-older-turns`).
- Still open, extended: chat-controls, the agent's note edits and todo list from removed turns stay: also for a regenerated reply (follow-up `rewind-note-edits`).
- Found: the note context and selection sent with a message are not saved with it, so a regenerate resends with the context of now (design.md Decision 6).

Every group ends with `npm test` and `npm run build:release` passing; groups that touch types also run `npm run lint` and `npm run typecheck`. Commands run one at a time, from the repo root.

## 1. Baseline first

- [ ] 1.1 Check that the touched baseline requirements have tests against the current code, and add any that are missing before changing code: chat-controls "A completed reply offers Copy and Insert" (incl. "Reply with only a note" shows none, `tests/message-view.test.cjs`), "The user's message offers Edit", "An edit Copilot does not confirm changes nothing", "Editing a message Copilot cannot rewind to resets Copilot's memory" (`tests/message-edit.test.cjs`, `tests/chat-turns.test.cjs`); chat-session "Chat turns do not overlap" (`tests/chat-turns.test.cjs`, `tests/chat-session-manager.test.cjs`). Record what exists under "Records". Verify: `npm test` and `npm run build:release` pass.

## 2. Core decisions

- [ ] 2.1 New `src/core/chat-session/message-regenerate.ts`, tested first in new `tests/message-regenerate.test.cjs`: `regenerableReplyId` (last message an ended reply after a user message, any status, also without text; null while streaming, for a last user message, an empty conversation, a reply not preceded by a user message); `planRegenerate` (reuses `planEdit`: `removed` 2, rewind vs reset as for Edit, `text` as typed, `ask` only for a reset with earlier messages); `regenerateDialogText` (design.md Decision 4 texts). Decisions 1, 2, 4. Verify: `npm test` and `npm run build:release` pass.

## 3. Shared step and the regenerate flow

- [ ] 3.1 Extract `forgetFrom(deps, thread, plan, failedNotice)` from `editMessage` in `src/ui/chat/message-edit.ts` (rewind or reset, `not-resumable` → reset, drop, save; returns null or the outcome) with no change in Edit's behaviour: the existing edit cases in `tests/message-edit.test.cjs` and `tests/chat-turns.test.cjs` stay green unchanged; add direct `forgetFrom` cases (failed, not running, other rejection, reset, not-resumable). Decision 5. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.
- [ ] 3.2 New `src/ui/chat/message-regenerate.ts`, `regenerateReply(deps, thread, replyId)`, tested first in `tests/message-regenerate.test.cjs` with fake deps and a recording Log: rewind path drops both messages, saves before `send`, calls `messagesRemoved` with `reset: false`, sends the text as typed, logs info "Reply regenerated" (conversation, session, events) with no message text, never touches the input; failed rewind and `session-busy` send nothing, show "Could not regenerate this reply: Copilot did not rewind the conversation", no "Reply regenerated"; `RuntimeNotRunning` shows its message; reset with earlier messages asks (Cancel changes nothing), reset of the only turn does not ask; reset and `not-resumable` set `newSessionNext` and log "Rewind not possible; session reset", and `not-resumable` opens no dialog; `busy(true)` before the rewind, `send` called before `busy(false)` (record the call order) and not awaited, `busy(false)` without a send on every early return. Also `ChatQueue.hold(reason)` in `src/core/chat/queue.ts`, tested first in `tests/chat-queue.test.cjs`: a non-empty, not held queue with no turn running becomes held and logs info "Queue held" with `{ count, reason: 'regenerate-failed' }` (no message text); no-op on an empty queue, an already held queue (no second log line) and while a turn runs. Decisions 2–4, 7, 9. Verify: `npm test` and `npm run build:release` pass.

## 4. Chat UI

- [ ] 4.1 `MessageView.setRegenerate(offered)` and `MessageActions.regenerate(message)`: a `refresh-cw` icon "Regenerate" (`copilot-message-regenerate`) after Copy and Insert, also as the only icon on a reply without text; removed again with `false`; `styles.css` hides it under `copilot-turn-running` (`tests/message-view.test.cjs`, `tests/chat-styles.test.cjs`). Decision 1. Verify: `npm test` and `npm run build:release` pass.
- [ ] 4.2 Wire it in `src/chatView.ts` (tests first in `tests/chat-turns.test.cjs`): only the reply `regenerableReplyId` names offers Regenerate after `renderMessages`, after a turn ends (the previous last reply loses it) and after `messagesRemoved`; extract the new helper `sendOrQueue(text, selection)` from `handleSendMessage` (queues when a turn runs or a regenerate is busy, else `sendText`; typed sends unchanged); the click runs `regenerateReply` with `send` = `sendText(text, null)` directly, not `sendOrQueue` (current model, note context of now, no selection, chip and input untouched), so the resend starts its turn and is not queued behind its own busy state; text typed while busy is queued and sent after the regenerated turn; text typed while busy during a regenerate that ends without a send (failed rewind, `session-busy`, not running) ends up held with Play (`queue.hold('regenerate-failed')` when no turn runs after `busy(false)`), and nothing is sent; the container carries `copilot-turn-running` while busy; a second chat view on the conversation re-renders without the removed messages; queued held messages stay held. Decisions 1, 2, 6, 7. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 5. The "earlier turns" divider label

- [ ] 5.1 `styles.css`: `--copilot-divider-label` on `.copilot-transcript-divider.is-not-resumed` (`var(--color-orange, var(--text-warning, var(--text-muted)))`, full strength) and the label rule using it; `tests/chat-styles.test.cjs` (red first): the not-resumed label rule takes its colour from `--copilot-divider-label` built on `--color-orange`/`--text-warning`, no colour literal, no red or green, the "Resumed" label stays muted. Decision 10. Verify: `npm test` and `npm run build:release` pass.

## 6. Docs

- [ ] 6.1 Update `docs/architecture.md`: `src/core/chat-session/message-regenerate.ts`, `src/ui/chat/message-regenerate.ts`, `forgetFrom` shared by Edit and Regenerate, the `sendOrQueue` helper and the regenerate busy state in the chat view. AGENTS.md unchanged (the `session-rewind.test.cjs` pitfall already guards the rewind Regenerate uses). Verify: `npm test` and `npm run build:release` pass.

## 7. Checks in Obsidian (run in VERIFY)

- [ ] 7.1 UI checks in the dev Obsidian with the `obsidian-ui` MCP (AGENTS.md, Manual checks; screenshots `.ui-checks/message-regenerate-*.png`): (a) in a new conversation send "My cat is called Miso", "My dog is called Rex", "Name one pet of mine in one word."; hover the third reply: Copy, Insert and Regenerate show, Regenerate's tooltip reads "Regenerate"; the first and second replies show no Regenerate; (b) type "draft text" into the input, click Regenerate: no dialog, the old third reply is replaced by a new one after the same prompt, the input still holds "draft text", the saved file has 6 messages and the same session id, the log has info "Reply regenerated" with no message text; (c) send "What pets do I have? Answer in one line.": the reply names the cat and the dog; (d) while a reply streams, no reply shows Regenerate and no user message shows Edit; (e) in a conversation saved before message-edit (no `cli`) with two turns, Regenerate on the last reply opens "Regenerate reply" with a red "Reset and regenerate"; Cancel changes nothing; confirming resends and the new reply starts with the "Copilot no longer has the earlier turns of this conversation" divider; (f) with two chat views on the same conversation, Regenerate in one updates the other; (g) click Regenerate and type and send "Thanks" at once: "Thanks" is queued and sent after the new reply, never between the removal and the resend; then stop Copilot (Settings) and click Regenerate on the last reply and send "Thanks again" at once: the not-running notice shows, no message is removed, "Thanks again" is held in the queue with Play and is not sent, and the log has info "Queue held" with reason `regenerate-failed` (if the rewind answers too fast to type in between, record that and rely on the `tests/chat-turns.test.cjs` case); (h) the "earlier turns" divider's label is orange like its glyph and line, readable, in a light and in a dark theme. The look of the icon, the dialog and the orange label is Christoph's (human).

## Records

(filled in by APPLY and VERIFY)

## Accepted warnings

(none yet)
