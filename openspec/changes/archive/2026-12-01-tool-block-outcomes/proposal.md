# Proposal

## Why

A tool block's look follows the route its ending took, not the outcome. Christoph found it in the dev vault on 2026-12-01. A refused `vault_read_note` shows a red ✕ and "refused: config". A refused `vault_create_note` shows the orange "denied" icon, as if he had said no, and no reason at all.

The audit in the archived `vault-write-tools` design.md (Decision 13) shows this goes wider. The transcript only sees the CLI's `tool.execution_complete`, which reports every rejected permission request as `denied`, whoever rejected it. A denial without a card sends no event. A cancel ends in one of two looks, depending on timing. A failed sub-agent shows its reason on a line below its row.

This runs before `vault-undo`, so the Undo button lands on a settled card line.

## Decisions

Christoph, 2026-12-01 (as given in the request):

- **Six endings:** succeeded, failed, refused by the plugin, denied by the user, denied by policy, cancelled. No other kinds.
- **The look is fixed per ending** (design.md, Decision 3). Every ending other than a success shows a short reason on its row. The full text shows only when the block is expanded, and never twice on the collapsed row.
- **A call while vault tools are off is a refusal by the plugin**, on both routes.
- **Cancelled looks the same whatever the CLI's timing**, and names why on the row (follow-up answer, 2026-12-01).
- **The ending follows who decided, not the route** (follow-up answer, 2026-12-01): a hook that throws is *failed*; *denied by policy* only for a rule that denies without asking.
- **The card line uses the same words as the block.**

## What Changes

- **Endings are set by whoever knows them.**
  - A tool or sub-agent item keeps its ending and a short reason. It also keeps a detail text, shown when expanded.
  - The permission broker emits an event for every request it denies without a card, with who decided and why.
  - An answered card's ending comes from its outcome.
  - A plugin tool's failure result says whether the plugin refused the call or the call failed.
  - The CLI's `denied` code no longer decides the look.
- **One mapping from ending to look**, in core, used by the tool and sub-agent renderers and the card line.
- **Sub-agent blocks** show their reason on the row, as tool blocks do. The blocks inside a sub-agent block follow the same rules.
- **Vault refusal reasons** take the form "refused: <reason>" everywhere: "refused: vault tools off", "refused: note changed", "refused: no approved change", and the reasons of a write refused before its card ("refused: old text found 2 times").
- **Saved replies keep the ending, the short reason and the detail** as optional fields, so a block looks the same after a restart. Replies saved without them keep today's look. No settings version raise (design.md, Decision 6).
- **Cancels:** a block whose call was cancelled shows a muted marker and its reason on the row: "cancelled: turn stopped" (Stop, Escape, a turn that ends while the call runs or is being prepared), "cancelled: chat closed", "cancelled: conversation switched". The card line keeps its wording.
- **The ending follows who decided:** a denied sub-agent start is *denied by you* (it has a card); a hook that throws is *failed*. *Denied by policy* is for a policy rule that denies without asking.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`:
  - new requirement "A tool block shows how the call ended and why, whatever the route", with one scenario per ending;
  - "Tool calls show as compact blocks that expand", "A denied tool call shows as denied, with the reason" and "Sub-agent work is grouped under its sub-agent" are modified where they name a look.
- `tool-permissions`:
  - "An answered card shrinks to one line": the card line uses the block's words, and a cancelled card reads "Cancelled".
  - "A plugin write that cannot be done is denied without a card": the block shows as refused by the plugin, not as denied.
- `vault-tools`:
  - "A refused or failed vault tool call tells the agent why": a refusal's row reads "refused: <reason>".
  - "A write runs only if the note is still as shown": the row reads "refused: note changed".
- `conversation-history`:
  - "A saved reply keeps its timeline in compact form": a block keeps how it ended and why; older replies keep today's look.

## Settings and log output

- **Settings:** none added or changed. The saved conversations gain optional fields (design.md, Decision 6).
- **Log output:**
  - `chat-session`, debug: when an ending arrives through the broker's denial event, a line with the request kind, the ending and the reason code, never arguments;
  - `chat-session`, warn: when a tool call ends without a known ending (for example `denied` with no broker event), a line naming the tool call id. The block falls back to *failed*.

## Out of scope

- The `explore` sub-agent that gets no tools (known gap; its own change).
- The Undo button and the undo journal (`vault-undo`).
- New ending kinds, and any change to what is allowed or denied (the policy).
- The look of anything but tool blocks, sub-agent blocks and the card line: text, notes, reasoning, the status line.
- Wording of the feedback the agent gets: unchanged, including the CLI's "The user rejected this tool call" prefix.

## Known gaps

From `docs/known-gaps.md`:

- **Fixes:** "A tool block's look follows the route its ending took, not the outcome" (found in `vault-write-tools`). Its status becomes "in progress (tool-block-outcomes)".
- **Touches:** "A failed tool block showed the full message for the model … and not the short reason" (fixed in `vault-read-tools`). The same rule now holds for every ending, not only *failed*.
- **Adds:** the `chat-session` info line "Turn ended: …, N denied" counts the CLI's `denied` code, so plugin refusals count as denied; left for the next change that touches turn logging (Christoph, 2026-12-01).

## Libraries

None. The change uses the existing Obsidian icon set (`check`, `x`, `ban`, `square`) and CSS variables.

## Impact

- New:
  - `src/core/chat/transcript/ending.ts`: the ending type, the mapping to status and look words, and the card-line words;
  - [ADR 0023](../../../docs/adr/0023-a-tool-block-ending-is-set-where-it-is-known.md) (Proposed): endings are set where they are known, not inferred from the CLI's error code.
- Changed:
  - `src/core/permissions/broker.ts`, `types.ts`: the `ended` event for denials without a card;
  - `src/core/ports/copilot-runtime.ts`: `PluginToolResult` failures carry `refused`;
  - `src/core/turn/events.ts`: the `tool-ending` turn event;
  - `src/core/chat/transcript/items.ts`, `reducer.ts`, `saved.ts`;
  - `src/core/vault-tools/results.ts`, `write-tools.ts`, `plan.ts` (reasons);
  - `src/core/chat-session/session-manager.ts` (the two log points);
  - `src/adapters/sdk/session.ts`, `plugin-tools.ts`, `copilot-runtime.ts` (a per-session endings sink);
  - `src/ui/chat/renderers/blocks.ts`, `permission.ts`, `styles.css`;
  - tests that assert the old reasons, including `tests-integration/vault-tools.test.cjs`;
  - `docs/architecture.md`, `docs/known-gaps.md`.
- Depends on `vault-write-tools` (archived): the broker's prepare path and the write tools.
