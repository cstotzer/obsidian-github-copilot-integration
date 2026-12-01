# 0023. A tool block's ending is set where it is known, not inferred from the CLI's error code

- Status: Proposed
- Date: 2026-12-01
- Capabilities: chat-session, tool-permissions, vault-tools, conversation-history

## Context

The chat shows each tool call and sub-agent as a block (ADR 0019). Until now the block's look came from the CLI's `tool.execution_complete` alone: `success`, or an error code, where `denied` covers every rejected permission request. The CLI cannot tell who rejected a call or why. The plugin can: the permission broker decides (ADR 0021), the plugin's tools refuse or fail (ADR 0022), and the card records the user's answer.

The `vault-write-tools` audit (its design.md, Decision 13) found the consequences:

- a refusal by the plugin looks like the user's denial;
- most endings carry no reason;
- a cancel ends in one of two looks depending on event timing.

## Decision

- **A tool or sub-agent item carries an ending:** succeeded, failed, refused (by the plugin), denied by the user, denied by policy, or cancelled. It also carries a short reason for its row and a detail text.
- **The ending is set by the part that knows it.** The broker reports every denial it makes without a card. The card's answer sets the ending of its call. A plugin tool's failure says whether it is a refusal. The CLI's error code is the fallback when no better source spoke, and an unexplained `denied` falls back to *failed* with a warning.
- **The item's `status` keeps its five values and follows the ending,** so folding, older plugin versions and saved replies keep working.
- **One mapping in core** turns the ending into the look (icon, colour, short reason, expanded text) and into the card line's words. Renderers only apply it.
- **Never parse text to find an ending.** A refusal's wording ("Not a user decision", "refused: ") is for people and the model, not a protocol.

## Alternatives considered

- **New statuses** (`refused`, `cancelled`): older versions would meet unknown statuses in saved replies, and the fold and severity rules would need new cases.
- **Infer the ending from wording**: breaks with the next reworded refusal or CLI message.
- **Decide in the SDK adapter**: the card answers and the cancel race live in core, and core tests could not cover the routes.

## Consequences

- Every new route that ends a tool call (a new kind of tool, a new policy rule, a question card) states its ending, or falls back to *failed* with a warning.
- Plugin tools mark refusals with `refused: true` on their failure result.
- Saved replies gain three optional fields; no settings version raise (ADR 0013).
