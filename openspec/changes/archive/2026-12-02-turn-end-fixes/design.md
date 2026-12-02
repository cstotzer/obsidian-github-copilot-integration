# Design

## Context

See proposal.md, Why. The code as it is (2026-12-02, `release/1.5` at `6f3402a`):

- **Status line at the turn end.** `runTurnFor()` in `src/chatView.ts` ends with `this.statusLine?.stop(this.modelName(currentThread.model), this.contextUse.get(currentThread.id))`, where `currentThread` is the conversation the turn ran in. `createNewThread()` denies the earlier conversation's cards, calls `handleAbort()` and closes its session, then switches `currentThreadId` and calls `updateIdleStatus()`. While the turn still runs, `StatusLine.showIdle()` returns early (`if (this.running) return`), so the new conversation's idle state is never drawn; the ended turn's `stop()` then draws the earlier conversation's model and context use. `updateIdleStatus()` already reads the current conversation (`getCurrentThread()`). The view's `contextUse` map is keyed by conversation id and is filled from the turn's `context` events for the turn's own conversation.
- **Turn counts.** `TurnStats.count()` in `src/core/chat-session/session-manager.ts` increments `denied` on every `tool-complete` with `!success && errorCode === 'denied'`. `logTurnEnd()` writes `Turn ended: <status>, <ms> ms, <n> tool call(s), <d> denied[, tokens <in> in / <out> out]` from `chat-session` at info. Every plugin denial reaches the CLI as `denied`: a refused rule (`endingFromRule('refused')`), a plugin failure, a cancelled card (`denied-stopped`, `denied-closed`, `denied-left`), a `denyOpen` while preparing. A plugin tool that returns a refused result ends with `refused` through `tool-ending` (`endingFromToolResult`).
- **Endings the turn already knows (ADR 0023).** The SDK adapter emits `permission-resolved` (a card's answer, `outcome: PermissionOutcome`) and `tool-ending` (the broker's `ended` for denials without a card, a plugin tool's result; `ending: ToolEnding`). `endingFromCard()` in `src/core/chat/transcript/ending.ts` maps a card outcome to an ending. The reducer applies them with one rule: the first strong source sets the ending, a later `tool-ending` replaces it, and the CLI's `tool-complete` only fills in when no ending is set (`denied` alone → *failed*, "ended without a known reason", with a warn line from the transcript).
- **Tests.** `tests/chat-session-manager.test.cjs` plays the raw SDK fixture `denied-tool` and asserts "1 tool call, 1 denied". That fixture holds no broker event, so in a live session the broker's `tool-ending` (denied by policy) comes before the CLI's end (tool-block-outcomes, design.md, the CLI fallback note). `tests/chat-turns.test.cjs` sets `chat.statusLine = null` in `createChat`.

## Goals / Non-Goals

**Goals:**
- The idle status line at a turn's end reads the conversation on screen, with no extra draw and no change to what is recorded per conversation.
- The "Turn ended" counts follow the same endings the blocks show, from the same events, with the counting in `src/core/`.

**Non-Goals:**
- No change to which calls are allowed, denied or refused, to the feedback the agent gets, or to how blocks look.
- No change to the debug lines (`Turn events`, `Tool started`, `Tool ended`, `Tool ending`).
- No new port, folder or module; no ADR.

## Decisions

### Decision 1: The turn end draws the idle state of the current conversation — Proposed

`runTurnFor()` stops the status line with the model and context use of `getCurrentThread()`, not of the turn's `currentThread`. One private helper (for example `idleStatus(): [model, context]`) gives both `updateIdleStatus()` and the turn end their arguments, so the two cannot drift again. `contextUse.set(currentThread.id, …)` stays keyed by the turn's own conversation, so the earlier conversation keeps its recorded context use for when it can be shown again (today the chat has no way back to an earlier conversation, F14; any future switch draws through `updateIdleStatus()`).

*Alternatives:* (a) call `stop()` with the old arguments and then `updateIdleStatus()`: two draws and the old values flash; (b) skip `stop()` when the turn's conversation is not current: the timer would keep running, the status line would stay "Working"; (c) let `showIdle()` draw while running: breaks the running state of the line. Rejected.

*Why it is safe:* turns do not overlap ("Chat turns do not overlap"; a message typed in the new conversation before the earlier turn ends is queued and held), so the `stop()` of the ended turn never stops another turn's timer.

### Decision 2: Count from the endings the turn knows, not from the CLI's code — Proposed

`TurnStats` keeps each call's ending by tool call id, with the reducer's precedence:
- `permission-resolved` with a `toolCallId`: `endingFromCard(outcome)?.ending` when no ending is set yet (an allow sets none; the tool's own ending follows).
- `tool-ending`: its `ending`, replacing an earlier one.
- `tool-complete`: no longer counts toward denied. A CLI `denied` with no strong source is shown as *failed* ("ended without a known reason") and is not counted as denied; the transcript already warns about it.

At the turn end: **denied** = calls with `denied-user` or `denied-policy` (the block shows the denied icon, as in "A denied tool call shows as denied, with the reason"); **refused** = calls with `refused`. *Failed* (a plugin failure, a card that could not be shown, a hook that threw) and *cancelled* (Stop, chat closed, conversation switched) count as neither. A card resolution without a tool call id sets no block's ending and is not counted.

The helper that says which endings count (for example `countsAsDenied(ending)`, or the tally itself as a small pure function) lives next to `ToolEnding` in `src/core/chat/transcript/ending.ts` or inside `TurnStats`; both are `src/core/` and import nothing outside it (ADR 0011). Applying picks the smaller of the two.

*Alternatives:* (a) keep counting `tool-complete` `denied` and subtract refusals: depends on event order and still counts cancelled cards; (b) match `REFUSAL_PREFIX` in the CLI's error text: text matching, which ADR 0023 rules out; (c) reuse the view's transcript (`ReplyTranscript.counts()` / `toolCounts()`): the session manager has no transcript, and a second reducer per turn only for two numbers is heavy. Rejected.

*Policy denials count as denied:* the brief left this open "if design shows it fits". It fits: the block of a policy denial shows the denied icon ("not allowed: …"), so the log matches what the user sees. The user's own denials are not split from policy denials in the line (Decision 3).

### Decision 3: The line keeps "N denied" and adds "M refused" when M > 0 — Accepted (Christoph, 2026-12-02, at PR review: "Log wording is fine")

```
Turn ended: completed, 4200 ms, 3 tool calls, 1 denied, 1 refused, tokens 1200 in / 80 out
Turn ended: cancelled, 900 ms, 1 tool call, 0 denied
```

"N denied" stays in every line (readers and the existing scenario expect it); "M refused" follows it only when M > 0, so turns without refusals log as today.

*Alternatives:* (a) always "M refused", also "0 refused": steadier to grep, one more field on every line; (b) split "N denied by you, P denied by policy": more detail than the bug needs; (c) drop refusals from the line entirely: the plugin's refusals would vanish from the info log. If Christoph picks (a) or (c), only this decision, the log test and the spec requirement "Chat turns are logged without their content" (it names a refused count when there are any) change.

## Logging

| Source | Level | Point | Change |
|---|---|---|---|
| `chat-session` | info | `Turn ended: …` (`logTurnEnd`) | "N denied" counts only `denied-user` and `denied-policy` endings; ", M refused" added after it when M > 0 (Decision 3). |

No log point is added or removed. The line holds only counts, so nothing new needs redaction. Tested with the recording Log in `tests/chat-session-manager.test.cjs`: source, level and text of the line for a turn with a user denial, a refusal and a success; a turn with a cancelled card; a turn with no refusals (no refused field).

## Libraries

None needed: both fixes use code the plugin already has (`ToolEnding`, `endingFromCard`, `getCurrentThread`).

## Platforms

No platform difference: neither fix touches the CLI process, the transport (Windows TCP, macOS/Linux stdio) or file paths.

## Risks / Trade-offs

- [The fixture `denied-tool` holds no broker event, so the existing log test would log "0 denied"] → the test adds the broker's `tool-ending` (denied by policy) before the CLI's end, as a live session sends it, and a new test pins that a bare CLI `denied` counts as neither.
- [A future denial route that reaches the CLI as `denied` without a `tool-ending` is no longer counted] → intended: its block shows *failed* "ended without a known reason" and the transcript logs a warning; the counts follow the block.
- [The denied count changes meaning for old log files: cancelled cards were counted before] → logs are diagnostics, not data; the change is noted in the PR description.

## Open Questions

- Decision 3's wording is Christoph's call at review; the alternatives change only the line, one test and one scenario.
