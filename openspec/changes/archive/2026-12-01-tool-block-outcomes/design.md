# Design

## Context

See proposal.md, Why. The full audit, one row per way a block can end, is the archived `vault-write-tools` design.md, Decision 13. The state it found:

- **The reducer decides the look from the CLI alone.** `src/core/chat/transcript/reducer.ts`, `tool-complete`: `success` → `succeeded`; `errorCode === 'denied'` → `denied`; anything else → `failed`. `finish()` turns a running item into `stopped`. `subagent-end` maps `failed`/`cancelled` to `failed`/`stopped`.
- **The broker knows who denied, but tells only for cards.** `PermissionBroker` (`src/core/permissions/broker.ts`) resolves every request with a `BrokerResult` (`by: 'user' | 'rule' | 'plugin' | 'session-approval'`). It emits `opened`, `resolved` and `covered`. A deny without a card (rule, refused write, plugin failure, cancel while preparing) emits nothing. The SDK session adapter (`src/adapters/sdk/session.ts`) maps the three events to `permission-request`, `permission-resolved` and `permission-covered`.
- **A plugin tool's failure** (`PluginToolResult`, `{ ok: false, forModel, reason }`) reaches the transcript only as the CLI's `error.message` (the reason) and `result.content` (the text for the model). Whether it was a refusal shows only in the wording: `refusal()` texts start with "Not a user decision".
- **The renderer** (`src/ui/chat/renderers/blocks.ts`): `Row.set` shows the error on the row only for `failed`. A `denied` block's body shows `item.error` under DENIED, which is the CLI's "The user rejected this tool call. User feedback: …" for every route. `SubagentView` shows its error on its own line below the row.
- **The card line** (`permission.ts`, `outcomeText`) has its own wording ("Denied: the turn was stopped (…)") that no block uses.
- **The saved form** (`saved.ts`) keeps every tool item field except output, arguments, progress and detail, which it cuts or drops. `readSavedItems` checks `status` only as a string. Old versions render `ItemStatus` values they know (`running`, `succeeded`, `failed`, `denied`, `stopped`).

Relies on ADR 0011 (layers), 0019 (transcript items and their saved form), 0021 (broker, policy, card) and 0022 (plugin tools, refusals). Proposes [ADR 0023](../../../docs/adr/0023-a-tool-block-ending-is-set-where-it-is-known.md).

## Goals / Non-Goals

**Goals:**

- The ending is a value in core, set by the part that knows it. It is never parsed from text, and never inferred from the CLI's error code when a better source exists.
- One mapping from ending to look, tested in core. The renderers only apply it.
- Saved replies look the same after a restart, and older versions still render them.

**Non-Goals:**

- No change to which calls are allowed or denied, or to the feedback the agent gets.
- No new item kinds or statuses (`ItemStatus` keeps its five values).

## Decisions

### 1. Where the code goes

| Folder / file | New or changed |
|---|---|
| `src/core/chat/transcript/ending.ts` (new) | `ToolEnding`, `EndingInfo`, `statusFor(ending)`, `endingFromCard(outcome, comment)`, `endingFromComplete(event)`, `cardLineLabel(state)`, `shortReason(text)` (Decisions 2, 3, 5) |
| `src/core/chat/transcript/items.ts` | `ToolItem` and `SubagentItem` gain `ending?`, `endingReason?`, `endingDetail?` |
| `src/core/chat/transcript/reducer.ts` | the `tool-ending` case; `tool-complete`, `permission-resolved`, `subagent-end` and `finish()` set the ending (Decision 4) |
| `src/core/chat/transcript/saved.ts` | cuts `endingDetail`; reads the three fields leniently (Decision 6) |
| `src/core/turn/events.ts` | `{ type: 'tool-ending'; toolCallId; kind; ending; reason; reasonCode; detail? }`; `kind` is the request kind (`custom-tool` for a plugin tool's result, the ask's kind for the broker's), for the log line of Decision 8 |
| `src/core/permissions/types.ts`, `broker.ts` | `BrokerEvents.ended`: every denial without a card; `noteHookDecision` takes the tool call id (Decision 4) |
| `src/core/ports/copilot-runtime.ts` | `PluginToolResult` failure gains `refused?: true` |
| `src/core/vault-tools/results.ts`, `write-tools.ts` | refusal results carry `refused: true` and "refused: <reason>" (Decision 7) |
| `src/core/chat-session/session-manager.ts` | the debug and warn lines (Decision 8) |
| `src/adapters/sdk/plugin-tools.ts` | `toSdkTool(tool, log, onEnding?)`: reports a failure's ending to the session |
| `src/adapters/sdk/copilot-runtime.ts`, `session.ts` | a per-session endings sink, created next to the broker; `SdkSession` maps the broker's `ended` event and the sink to `tool-ending`; the pre-tool hook passes `input.toolCallId` |
| `src/ui/chat/renderers/blocks.ts` | `Row.set` shows the reason for every non-success ending in its colour; the expanded body's section per ending; `SubagentView` puts its reason on the row (Decision 5) |
| `src/ui/chat/renderers/permission.ts` | `outcomeText` uses the block's words; the line's marker follows the call's ending (Decision 5) |
| `styles.css` | reason colours per ending |

`eslint.config.mjs` needs no new block: every file sits in `src/core/`, `src/adapters/` or `src/ui/`.

### 2. The ending model

```ts
// src/core/chat/transcript/ending.ts
export type ToolEnding = 'succeeded' | 'failed' | 'refused' | 'denied-user' | 'denied-policy' | 'cancelled';
export interface EndingInfo {
  ending: ToolEnding;
  /** Short, for the collapsed row: "refused: config", "denied by you", "cancelled". Empty for succeeded. */
  reason: string;
  /** The full text for the expanded body: the refusal, the comment, the error. */
  detail?: string;
}
```

- **`status` stays and follows the ending** (`statusFor`):
  - succeeded → `succeeded`;
  - failed and refused → `failed`;
  - denied-user and denied-policy → `denied`;
  - cancelled → `stopped`.

  The fold rule, the status severity and older plugin versions keep working on `status`. The ending adds what `status` cannot tell apart.
- **First source wins, with one exception.** An item's ending, once set, is not overwritten by a later, weaker source (the CLI's `tool-complete`, `finish()`). A later `tool-ending` event replaces it. This settles the cancel race: the card's or the broker's *cancelled* arrives before the CLI's `denied`, and the CLI's code then changes nothing.
- **An item without an ending** (a reply saved by an earlier version, or a running item) keeps today's look, derived from `status` as now.

*Alternative:* new `ItemStatus` values (`refused`, `cancelled`). Rejected: an older version that opens a reply saved by this one would meet unknown statuses (no icon). It would also break `STATUS_SEVERITY` and the fold rule.

### 3. The mapping (final, from the `vault-write-tools` audit)

Audit rows refer to the archived `vault-write-tools` design.md, Decision 13.

| Ending | Audit rows | Icon, colour | Short reason on the row | Expanded |
|---|---|---|---|---|
| succeeded | 1, 16 | ✓ `check`, green | — | IN, OUT |
| failed | 2, 3, 8, 10, 11, 15; sub-agent failed | ✕ `x`, red (`--text-error`) | the plugin tool's short reason ("failed inside the plugin", "write failed"); "card could not be shown"; for MCP, built-in tools and sub-agents, the error's first line, cut to 80 characters | ERROR: the full text |
| refused | 4, 5, 7 | ✕ `x`, red | "refused: <reason>" ("refused: config", "refused: old text found 2 times", "refused: note changed", "refused: vault tools off") | REFUSED: the refusal ("Not a user decision: …"), without the CLI's "The user rejected this tool call. User feedback:" prefix |
| denied-user | 6 | `ban`, orange (`--color-orange`) | "denied by you" | DENIED: the comment, or "No comment." |
| denied-policy | 9 (and a policy rule that denies a sub-agent start without asking, which no rule does today) | `ban`, orange | "not allowed: <reason>" ("not allowed: excluded tool", "not allowed: unknown request") | DENIED: the feedback the agent got, without the CLI prefix |
| cancelled | 12, 13, 14, 17; sub-agent cancelled | `square`, faint (`--text-faint`) | "cancelled: turn stopped" (Stop, Escape, a turn that ends while the call runs or its card is open), "cancelled: chat closed" (view closed, model change, Reconnect, unload), "cancelled: conversation switched" (a new conversation); a cancelled sub-agent: "cancelled: sub-agent stopped" | CANCELLED: "The turn was stopped before you answered.", "The turn ended before the call finished.", "The chat was closed.", "You started another conversation.", "The sub-agent was stopped." |

- A call while vault tools are off is *refused* on both routes: a read through its result, a write through the broker.
- **The ending follows who decided** (Christoph, 2026-12-01). A sub-agent start asks through the hook, so a denied start normally has a card: *denied by you*. If the hook itself throws, the start is denied by the plugin: *failed*, "failed inside the plugin". *Denied by policy* is kept for a policy rule that denies without asking; for sub-agent starts no such rule exists today.
- The short reason shows once, on the row, in the ending's colour. Expanding adds the full text. The row's reason and the expanded text are never the same string twice on the collapsed row.
- **Inside a sub-agent block**, the same table applies to its tool blocks and cards. The sub-agent's own row shows its reason on the row (failed: the error's first line; cancelled: "cancelled"). The full error shows first in its expanded body.

### 4. Who sets the ending

| Route | Source | Ending, reason, detail |
|---|---|---|
| Card answered | `permission-resolved` (exists), applied by the reducer to the card's tool item (by `toolCallId`) | `denied-user` → denied-user, "denied by you", the comment or "No comment."; `denied-stopped` → cancelled, "cancelled: turn stopped", "The turn was stopped before you answered."; `denied-closed` → cancelled, "cancelled: chat closed", "The chat was closed."; `denied-left` → cancelled, "cancelled: conversation switched", "You started another conversation."; `denied-error` → failed, "card could not be shown"; allowed → none (the tool's own ending follows). A denied sub-agent start is a card like any other: *denied by you* |
| Denied without a card | new broker event `ended` → `tool-ending` | rule `excluded` / `unknown` / `action-session` → denied-policy, "not allowed: excluded tool" / "unknown request" / "editor action"; rule `refused` → refused, "refused: <rule reason>" (the prefix added when missing), detail the feedback; plugin (deciding threw, prepare threw, no tool call id) → failed, "failed inside the plugin"; a `denyOpen` during prepare → cancelled, with the reason of that `denyOpen` (`cancelled`/`turn-ended` → "cancelled: turn stopped", `closed` → "cancelled: chat closed", `left` → "cancelled: conversation switched") |
| Hook denies `task` (the hook threw) | `noteHookDecision(toolName, 'deny', toolCallId)` → `ended` | failed, "failed inside the plugin" (the plugin denied it by failing, not by a rule) |
| Plugin tool result | the per-session endings sink, fed by `toSdkTool` → `tool-ending` | `ok: false, refused: true` → refused, the result's reason (already "refused: …"), detail `forModel`; `ok: false` otherwise → failed, the reason, detail `forModel`; success → none |
| CLI `tool-complete` | reducer, only when the item has no ending | success → succeeded; a failure code → failed, the error's first line, detail the full message; `denied` → failed with "ended without a known reason", and a warn line (Decision 8) |
| Turn ends while running | `finish()` | cancelled, "cancelled: turn stopped", "The turn ended before the call finished." |
| Sub-agent ends | `subagent-end` | completed → succeeded; failed → failed, the error's first line, detail the error; cancelled → cancelled, "cancelled: sub-agent stopped", "The sub-agent was stopped." |

- **The broker's `ended` event** carries `{ requestId, toolCallId?, kind, ending, reasonCode, reason, detail? }`. Without a tool call id it still logs, but the session drops it: there is no item to attach it to.
- **The order** (probe 2 of `vault-write-tools`): the permission request, and so the broker's decision, comes after `tool.execution_start` and before `tool.execution_complete`. A plugin tool's handler returns before the CLI emits `tool.execution_complete`. So the ending is normally there when the CLI's event arrives. A `tool-ending` for an unknown call creates the item as other early events do (an anomaly).
- **`reasonCode`** is a fixed token (`excluded`, `unknown`, `action-session`, `refused`, `plugin-error`, `hook-error`, `tool-failed`, `cancelled`, `turn-ended`, `closed`, `left`, `render-failed`) for the log line. `tool-failed` is a plugin tool's plain failure ("not found", "is a folder", "write failed"): neither a refusal nor a failure inside the plugin. `reason` and `detail` are display text.
- **The CLI's `denied` without the broker's event:** a CLI denial the broker did not make (none is known today) ends as *failed*, "ended without a known reason", with the warn line of Decision 8; this is the intended fallback. A recorded fixture of raw SDK events (`denied-tool`) holds no broker event, so the tests that expect its call to show as denied by policy add the broker's `tool-ending` before the CLI's end, as a live session sends it.

*Alternative:* map the ending in the SDK adapter from `BrokerResult` and the CLI event. Rejected: the cancel race and the card answers live in core, and core tests could not cover the routes.

*Alternative:* infer *refused* from the "refused: " or "Not a user decision" wording. Rejected: text as a protocol breaks with the next reworded refusal (ADR 0023).

### 5. Card line words

The card line uses the block's words. `outcomeText(item)`:

| Card state | Line | The block's row |
|---|---|---|
| allowed-once | "Allowed once: <tool> <main argument>" | the tool's own ending |
| allowed-session | "Allowed for this session (<scope>): <tool>" | the tool's own ending |
| allowed-by-session | "Allowed by session approval (<scope>): <tool>" | the tool's own ending |
| denied-user | "Denied by you: <tool>" / "… : “<comment>”" | "denied by you" |
| denied-stopped | "Cancelled: <tool>" | "cancelled: turn stopped" |
| denied-closed | "Cancelled: <tool> (the chat was closed)" | "cancelled: chat closed" |
| denied-left | "Cancelled: <tool> (you left the conversation)" | "cancelled: conversation switched" |
| denied-error | "Failed: <tool> (card could not be shown)" | "card could not be shown" |

The card line keeps this wording (Christoph, 2026-12-01); the reason on the row is the shorter form. **The line's marker follows the call's ending** as the block's does: allowed → green ✓; denied-user → orange `ban`; denied-stopped, denied-closed and denied-left → the muted `square` (cancelled); denied-error → red ✕. The sub-agent suffix ("· from sub-agent <label>") stays. The card's saved states are unchanged, so saved card lines from earlier versions show with the new words.

### 6. The saved form

- `ending`, `endingReason` and `endingDetail` are saved with the tool and sub-agent items. `endingDetail` is cut at 500 characters (`SAVED_ENDING_DETAIL_MAX`); the reason is short by construction (at most 80 characters).
- **Read:**
  - an `ending` that is not one of the six, or a reason or detail that is not a string, is dropped on its own; the item keeps its `status` and shows today's look;
  - an item saved by an earlier version has none of the fields and shows as today.
- **Older versions** read `status`, which still holds one of the five values they know, and keep the unknown fields (ADR 0019: unknown fields are kept).
- **No settings version raise and no migration.** The fields are optional, nothing is renamed or removed, and older versions keep working (ADR 0013, Consequences: "A change that only adds a setting with a default needs no migration"; the same reasoning as `subagentLabel` in `vault-write-tools`).

### 7. Vault refusal reasons

Every vault refusal sets `refused: true` and a reason of the form "refused: <reason>":

| Where | Before | After |
|---|---|---|
| `TURNED_OFF` | "vault tools off" | "refused: vault tools off" |
| `scopeRefused` | "refused: <rule>" | unchanged |
| `NO_APPROVED_CHANGE` | "no approved change" | "refused: no approved change" |
| `noteChanged` | "note changed" | "refused: note changed" |
| a write refused before its card | (no row reason) | "refused: <plan reason>": "refused: old text not found", "refused: old text found 2 times", "refused: note exists", "refused: note missing", … |

- Plain failures keep their reasons and are not refusals: "not found", "is a folder", "invalid arguments", "failed inside the plugin", "write failed".
- The plan's own reasons stay without the prefix, because they also feed the warn line `Write refused (<reason>)`. The broker adds the prefix (Decision 4).
- **Exception: a plan refusal built from a shared result** (`refuseWhenOff`, `checkScoped`) takes that result's reason, which already carries the prefix: "refused: config", "refused: allowed", and "refused: vault tools off" when vault tools are off while a write is planned. The broker does not double it.
- Every refusal result is built by one helper, `refused(reason, message)` in `results.ts`, which sets `refused: true` and the prefix.
- Tests that assert the old reasons change with them: `tests/vault-*.test.cjs`, `tests/sdk-plugin-tools.test.cjs`, and `tests-integration/vault-tools.test.cjs` ("note changed").

### 8. Log points

| Source | Level | When | What | Redaction |
|---|---|---|---|---|
| `chat-session` | debug | a `tool-ending` from the broker or the endings sink reaches the session manager | `Tool ending {toolCallId, kind, ending, reasonCode}` | never arguments, the reason text or the detail |
| `chat-session` | warn | `tool-complete` with `denied` (or an unknown error code) for an item without an ending | `Tool ended without a known ending, shown as failed {toolCallId, code}` | — |
| `tool-permissions` | info | unchanged: the decision line already names each denial | — | — |

No info lines are added. The reducer stays pure: it returns the warn as an anomaly, which `ReplyTranscript` logs, as for the existing anomalies.

### 9. Platform differences

None. Endings travel inside the plugin's process. Transport (TCP on Windows, stdio elsewhere) does not change the order of the events Decision 4 relies on.

## Risks / Trade-offs

- **A CLI update reorders events** (for example `tool.execution_complete` before the permission decision is noted) → the CLI's `denied` would set a fallback ending first, and the broker's `tool-ending` then replaces it (Decision 2: a later `tool-ending` wins). The integration test asserts the order for a refused write.
- **A plugin tool forgets `refused: true`** → it shows as *failed* instead of *refused*: still red ✕ with its reason, so nothing reads as the user's decision. A test checks that every `refusal()`-built result sets it.
- **Two sources of truth (`status` and `ending`)** → `status` is always derived from the ending when one is set (`statusFor`), never set on its own for an item with an ending.
- **Saved detail texts can quote a refusal that names a path** → paths are already saved in arguments and outputs; no note text is in any refusal (vault-tools).

## Migration Plan

- No settings migration (Decision 6). Replies saved before this change keep today's look; new replies keep their endings.
- **Rollback:** the fields are ignored by the older renderer, and `status` still holds a known value, so a downgrade shows today's look.
