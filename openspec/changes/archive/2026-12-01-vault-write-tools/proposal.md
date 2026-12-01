# Proposal

## Why

After `vault-read-tools` the agent can read, list and search notes, but it still can't change one. FR-11 and the M3 gate ("every agent write to the vault is approved, diffed and undoable") ask for writes that the user approves on a card that shows the change. `tool-permissions` left a slot on the card for that diff and moved the diff library here (tool-permissions design.md, Decision 9). This change adds the first two write tools and the diff. Undo follows in `vault-undo`.

## Decisions

Christoph, 2026-12-01 (as given; the full list is in `vault-read-tools/proposal.md`):

- **Writing:** every write asks on the approval card with a diff; no "allow for this session" for writes.
- **Tools:** `create_note` and `edit_note` (replaces an exact text that must match once). Delete, rename and move wait for M3.

## What Changes

- **Two write tools:** `vault_create_note` (path, content; fails if the note exists) and `vault_edit_note` (path, old text, new text; fails unless the old text matches exactly once). Both use the scope check of `vault-read-tools`.
- **The change is planned before the card.** When the permission request arrives, the plugin computes the text before and after from the arguments and the note. It keeps that plan for the tool call. A plan that can't be made (outside the scope, note missing or present, old text not found or found twice) is denied without a card. The reason goes to the agent in feedback that starts "Not a user decision: the plugin refused this call because …", so the model doesn't read the CLI's "The user rejected this tool call" prefix as the user's answer ([ADR 0022](../../../docs/adr/0022-plugin-tools-and-writes-against-an-approved-plan.md), Proposed).
- **Plans are cleaned up.** A plan is dropped when its card is denied, the turn is cancelled or ends, the conversation switches, or the view closes. A write can never run later from a stale plan.
- **Sub-agents' writes.** Sub-agents get the write tools too (decided by Christoph, 2026-12-01). Their cards show inside the sub-agent's block and name the sub-agent.
- **The card shows the diff.** It is a read-only unified diff with unchanged lines collapsed, in plain text. A new note shows its whole text as added. The diff is not saved with the reply.
- **The write runs only against the approved plan.** After Allow once, the plugin writes only if the note still holds the planned before text (or still doesn't exist, for a new note). Otherwise the call fails with "the note changed, read it again".
- **New chat system message.** With vault tools on, the "read and suggest" wording of `vault-read-tools` is replaced: the agent may create and edit notes only through the vault tools, and the user approves every change. With vault tools off, the old wording stays.
- **Library:** `@codemirror/merge` 6.13.0 (MIT) for the diff. `build.js` gains the externals `@codemirror/language`, `@lezer/common` and `@lezer/highlight`, which Obsidian provides; `style-mod` is bundled.

## Capabilities

### New Capabilities

None. `vault-tools` is created by `vault-read-tools`; this change adds requirements to it.

### Modified Capabilities

- `vault-tools`: create and edit a note after approval, the diff on the card, the changed-note refusal, refusals before the card, write log points.
- `tool-permissions`: a plugin write that the plugin refuses before asking is denied without a card, with "Not a user decision: …" feedback; a card from a sub-agent names the sub-agent.
- `chat-session`: "Chat sessions are told to suggest content, not change files" becomes "Chat sessions are told how they may change notes", with the write wording for vault tools on.

## Settings and log output

- **Settings:** none added or changed. "Vault tools in chat" and "Allowed folders" (`vault-read-tools`) cover the write tools too.
- **Log output:** `vault-tools` adds:
  - info: a write applied;
  - warn: a write refused (old text not found or found more than once, note exists or missing, note changed);
  - error: a vault write that throws;
  - debug: a plan with its size in lines.

  `tool-permissions` adds the deny reason `refused` to its decision line (design.md Decision 8).

## Out of scope

- Undo, the undo journal, the Undo button and the "Undo last agent edit" command (`vault-undo`).
- Delete, rename, move, frontmatter and attachment tools (M3).
- Writes through an open editor (its undo history, Ctrl+Z).
- Markdown highlighting in the diff (known gap, decided in tool-permissions).
- Several edits in one call, or a patch format.
- "Allow for this session" for writes (ADR 0021).

## Known gaps

From `docs/known-gaps.md`:

- **Touches:** "The diff on an approval card for a write will be plain text…" (tool-permissions). It now applies, so its notes are updated. It stays open by decision.
- **Adds:**
  - no delete, rename or move tools;
  - agent writes bypass the editor's undo history (no Ctrl+Z; an open editor just shows the new text);
  - one edit per call: several changes to one note need several cards;
  - a refused write reaches the agent as "The user rejected this tool call. User feedback: Not a user decision: the plugin refused this call because …", because the CLI prefixes every rejection (probe 2). The plugin's first words correct it, but the prefix stays.

## Impact

- New:
  - `src/core/vault-tools/plan.ts`, `pending.ts`, `write-tools.ts`;
  - `src/ui/chat/renderers/diff-view.ts`;
  - unit tests, and cases in `tests-integration/vault-tools.test.cjs`.
- Changed:
  - `src/core/ports/vault.ts` and `src/adapters/obsidian/vault.ts` (write methods);
  - `src/core/permissions/` (`ToolRule.prepare`/`release`, the broker, card data, deny reason `refused`);
  - `src/core/turn/events.ts`, `src/core/chat/transcript/` (the diff on an open card, not saved);
  - `src/ui/chat/renderers/permission.ts` (the detail section);
  - `src/core/chat-session/session-manager.ts` (the "on" wording of the system message);
  - `styles.css`, `package.json`, `package-lock.json`, `build.js`;
  - `docs/architecture.md`, `docs/known-gaps.md`, AGENTS.md.
- Depends on `vault-read-tools`: the port, the scope, the settings, `PluginTool` and `SessionOptions.tools`.
