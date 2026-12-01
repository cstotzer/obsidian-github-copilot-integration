# Proposal

## Why

The "edit early" step of the build order (product spec, Build order, Christoph 2026-12-01) asks that a chat agent can read, search and edit notes, with approval, a diff and undo (FR-11). `tool-permissions` built the approval card and the policy. The agent still can't reach the vault: sessions run in an empty folder outside it (ADR 0009), and the CLI's built-in file tools are excluded (ADR 0021). This change gives the agent its first plugin tools, the read side. Every vault access goes through code the plugin controls. Two later changes build on it: `vault-write-tools` (create and edit, with a diff on the card) and `vault-undo` (the undo journal).

## Decisions

Christoph, 2026-12-01 (as given):

- **Reading:** read, list and search inside the scope run without asking; they show as tool blocks in the transcript.
- **Writing:** every write asks on the approval card with a diff; no "allow for this session" for writes. *(Built in `vault-write-tools`.)*
- **Scope:** the whole vault except the config folder (`app.vault.configDir`) and `.trash`, plus an optional list of allowed folders in settings (empty means the whole vault). Only Markdown notes.
- **Tools:** `read_note`, `list_folder`, `search_notes`, `create_note`, `edit_note` (replaces an exact text that must match once). Name them so they can't clash with CLI built-ins (for example a `vault_` prefix; say which in design.md). Delete, rename and move wait for M3.
- **Undo:** for the current Obsidian run only: an Undo button on each applied write's card and a command "Undo last agent edit"; undo is refused when the note changed since the write. *(Built in `vault-undo`.)*

## What Changes

- **A vault port and its Obsidian adapter.** `VaultPort` in core (`src/core/ports/vault.ts`) covers reading, listing, the note list, tags and Obsidian's simple search. `ObsidianVault` (`src/adapters/obsidian/vault.ts`) implements it. The planned port name `VaultAccess` in docs/architecture.md becomes `VaultPort`.
- **One scope check** (`src/core/vault-tools/scope.ts`), used by every vault tool: normalize the path; refuse absolute paths, `..`, the config folder, `.trash`, files that are not Markdown notes, and anything outside the allowed folders.
- **Three read tools**, defined in core and registered with tool-permissions as read rules: `vault_read_note`, `vault_list_folder`, `vault_search_notes`. They run without a card and show as tool blocks. A refused call returns a clear failure to the model. The failure starts with "Not a user decision: the plugin refused this call because …", so the model doesn't take it for the user's answer.
- **Sub-agents get the vault tools too.** Starting a sub-agent already asks (ADR 0021), and reads stay inside the scope. The integration test asserts this.
- **Plugin tools reach chat sessions.** `SessionOptions` gains `tools` (core `PluginTool`s, [ADR 0022](../../../docs/adr/0022-plugin-tools-and-writes-against-an-approved-plan.md), Proposed). The SDK adapter maps them to custom tool definitions. Only chat sessions get them.
- **A "Vault tools" settings section** with two settings: "Vault tools in chat" (on, the default) and "Allowed folders" (empty, the default). Turning the tools off removes them from new sessions and makes their calls fail in open ones. When every allowed-folder entry is invalid, a warning under the field says that no folder is available, so "nothing in scope" is never silent.
- **The chat system message names the read tools.** With vault tools on, a new chat session is told that it can read, list and search notes with the vault tools, and that it still only suggests changes, for the user to apply. With vault tools off, the message keeps today's wording. The write tools change this message again in `vault-write-tools`.
- **Spec fix:** `plugin-settings` still says the plugin writes settings version 2. It has written 3 since `chat-transcript`. The delta corrects the text; the code doesn't change.

## Capabilities

### New Capabilities

- `vault-tools`: the scope, the read tools, their settings and log points. The write tools (`vault-write-tools`) and undo (`vault-undo`) are added by later changes.

### Modified Capabilities

- `tool-permissions`: plugin read tools run without a card or a decision line.
- `chat-session`: "Chat sessions are told to suggest content, not change files" gets a second wording for vault tools on (read and search with the vault tools, still only suggest changes).
- `plugin-settings`: the tab gains the "Vault tools" section between "Chat" and "Editor actions"; the settings version text is corrected to 3 (spec drift, no behaviour change).

`diagnostics-logging` is not modified: the new log source and its points belong to `vault-tools`.

## Settings and log output

- **Settings (plugin-settings):** a new data section `vaultTools` with two new top-level keys, `vaultToolsEnabled` (boolean, default `true`) and `vaultToolsFolders` (list of strings, default empty). Both are new settings with defaults, so there is no migration and no version change (ADR 0013, Consequences; AGENTS.md, Settings versions). Confirmed by Christoph on 2026-12-01 (design.md Decision 7).
- **Log output (diagnostics-logging):** a new source `vault-tools` (ADR 0015). Reads, lists and searches at debug. Refused paths at warn. Failures inside a tool at error. Never note content or query text (design.md Decision 9).

## Out of scope

- The write tools, the diff on the card, the changed-note check, and the system message wording for writes (`vault-write-tools`).
- The undo journal, the Undo button and the "Undo last agent edit" command (`vault-undo`).
- Delete, rename, move, frontmatter and attachment tools; a persisted journal (M3).
- Semantic search (`semantic-context`), `@note` mentions (`vault-context`), and Omnisearch as a search backend.
- Non-Markdown files (canvas, PDFs, images, attachments).
- Tools for editor actions and inline edit (ADR 0021: they keep no tools).

## Known gaps

From `docs/known-gaps.md`:

- **Partly fixes:** none of the existing rows. This change starts FR-11 (read and search); writes, diff and undo follow in the next two changes.
- **Adds:**
  - non-Markdown files are invisible to the agent;
  - search scans note text in the plugin with Obsidian's simple search, so results differ from Obsidian's search view (no operators, no `path:` or `tag:` syntax);
  - the spec drift of the settings version, fixed here.

  Rows for what the write and undo changes leave out are added by those changes.

## Impact

- New: `src/core/ports/vault.ts`, `src/core/vault-tools/` (`scope.ts`, `read-tools.ts`, `search.ts`, `settings.ts`, `service.ts`), `src/adapters/obsidian/vault.ts`, `src/ui/settings/vault-tools-section.ts`, `tests-integration/vault-tools.test.cjs`, unit tests.
- Changed: `src/core/ports/copilot-runtime.ts` (`PluginTool`, `SessionOptions.tools`), `src/adapters/sdk/copilot-runtime.ts` (tool definitions), `src/core/chat-session/session-manager.ts` (a tool provider and a system message provider; no note text in its debug lines), `src/ui/chat/renderers/blocks.ts` and `styles.css` (a failed block's short reason on its row), `src/chatView.ts`, `src/main.ts` (section, tab section, rules, the service), `docs/architecture.md`, `docs/known-gaps.md`, `docs/adr/0022-…` (Proposed).
- No new dependency, no `build.js` change.
