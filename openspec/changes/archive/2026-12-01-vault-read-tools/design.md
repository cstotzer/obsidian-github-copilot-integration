# Design

## Context

See proposal.md, Why. The state this change builds on:

- Chat sessions get `tools.availableTools` = `CHAT_AVAILABLE_TOOLS`, which already holds `custom:*` (`src/adapters/sdk/permissions.ts`). Nothing passes `tools.definitions` yet. `SessionOptions` (`src/core/ports/copilot-runtime.ts`) has `kind`, `model` and `systemMessage` only.
- `ToolRuleRegistry` (`src/core/permissions/rules.ts`, `plugin.toolRules` in `main.ts`) holds no rule. The policy allows a `custom-tool` request whose rule is `read`, and asks without a session option for `write` (tool-permissions design.md, Decision 3; ADR 0021).
- `ChatSessionManager.getOrCreateSession` creates every chat session with `CHAT_SYSTEM_MESSAGE` and no tools. Sessions are never resumed.
- Tool blocks take their main argument from `path`, `query` and similar argument names (`src/core/chat/transcript/summary.ts`). The block of a failed call shows `error.message` from `tool.execution_complete` (`src/adapters/sdk/session.ts`).
- Settings sections are flat top-level keys (ADR 0012); the tab orders sections by `order`: Copilot CLI 100, Chat 200, Editor actions 300, Diagnostics 900 (ADR 0014). `SETTINGS_VERSION` is 3, but the `plugin-settings` spec still says 2 (spec drift; fixed in this change's delta).

This change relies on ADR 0011 (core without Obsidian or SDK types), 0012, 0013, 0014, 0015, 0019 and 0021, and proposes [ADR 0022](../../../docs/adr/0022-plugin-tools-and-writes-against-an-approved-plan.md) for the plugin-tool contract that `vault-write-tools` and `semantic-context` reuse.

## Goals / Non-Goals

**Goals:**

- One scope check in core, tested as a pure function, that every vault tool uses.
- Tools whose logic runs in unit tests against a fake `VaultPort`, without Obsidian or the CLI.
- A plugin-tool contract that the write tools and `semantic-context` reuse without touching the SDK adapter again.

**Non-Goals:**

- Writes, the diff, undo (the next two changes).
- A search index of our own. Each search reads the notes it scans through Obsidian's cache.
- Showing vault tools in action or inline-edit sessions.

## Probe results

Probe of 2026-12-01: CLI 1.0.117 (`/opt/homebrew/bin/copilot`), protocol 4, SDK 2.0.4, macOS, model `auto` (served by `gpt-6-luna`), user signed in. The setup matched the plugin's spawn: stdio, `mode: 'coding-agent'`, the plugin's working directory, `availableTools` = `CHAT_AVAILABLE_TOOLS`. A throwaway script outside the repo defined one custom tool with `defineTool` (`skipPermission: true`, `defer: 'never'`, JSON-schema parameters).

**Probe 1: a custom tool whose handler returns a failure.** The handler returned `{ resultType: 'failure', textResultForLlm: 'Refused: ".obsidian/app.json" is in the config folder, which vault tools cannot access.', error: 'path refused by scope' }`.

- Events: `tool.execution_start` → (handler runs, ~10 ms) → `tool.execution_complete` with `success: false`, `error: { message: "path refused by scope", code: "failure" }`, `result: { content: <textResultForLlm> }`.
- The model got `textResultForLlm` verbatim and called it an error. It did not retry.
- No permission request was raised (`skipPermission`).
- **Variant: the handler throws** `new Error('Refused: …')`. The event has `error: { message: "Tool execution failed", code: "failure" }`. The model got only "Failed to execute `vault_probe_read` tool with arguments: {…} due to error: Error: Tool execution failed". **The thrown message is lost.**
- The `tool.execution_complete` telemetry names `large_output_threshold_bytes: 20480`: larger results are spilled to a file unless `skipLargeOutputProcessing` is set, and chat sessions have no tool to read that file.

**Consequences:**

- Tools never throw. They return a failure result (Decision 3). `textResultForLlm` holds the full reason for the model. `error` holds the short reason that the transcript's block shows on its row (the mapping: `errorMessage` from `error.message`). The block's expanded body shows the full message (`result.content`); before this change the renderer showed only that, so the row now carries the short reason (Decision 3, "Failed blocks").
- Results set `skipLargeOutputProcessing: true` and keep below the caps of Decision 5 on their own.

## Decisions

### 1. Where the code goes

| Folder / file | New or changed |
|---|---|
| `src/core/ports/vault.ts` (new) | `VaultPort` (Decision 2) |
| `src/core/ports/copilot-runtime.ts` | `PluginTool`, `PluginToolResult`, `PluginToolCall`; `SessionOptions.tools?: readonly PluginTool[]` (Decision 3) |
| `src/core/vault-tools/` (new) | `scope.ts` (Decision 4), `read-tools.ts` (`vault_read_note`, `vault_list_folder`), `search.ts` (`vault_search_notes`), `settings.ts` (section and tab section, Decision 7), `service.ts` (`VaultTools`: settings, port, log; `tools()`, `registerRules(registry)`), `results.ts` (the failure texts), `context.ts` (`VaultToolContext`: port, `vault-tools` log, live settings, clock, `yieldNow`; the shared scope, "turned off" and failure helpers) |
| `src/adapters/obsidian/vault.ts` (new) | `ObsidianVault implements VaultPort` on `app.vault`, `app.metadataCache`, `normalizePath`, `prepareSimpleSearch`, `getAllTags` |
| `src/adapters/sdk/copilot-runtime.ts` | `sessionConfig` maps `options.tools` to `tools.definitions`; runtime option `pluginToolLog` (the `vault-tools` log of the handler guard, default the runtime's log) (Decision 3) |
| `src/adapters/sdk/plugin-tools.ts` (new) | `toSdkTool(tool, log)`: the mapping and the handler guard |
| `src/core/chat-session/session-manager.ts` | options `tools?: () => readonly PluginTool[]` and `systemMessage?: () => string`, called for each new chat session; `chatSystemMessage(vaultToolsOn)` (Decision 8); the debug lines' content rules for plugin tools and sub-agent tools (Decision 9) |
| `src/chatView.ts` | passes `() => plugin.vaultTools.tools()` and `() => chatSystemMessage(plugin.vaultTools.enabled)` to the manager |
| `src/main.ts` | the `vaultTools` data section, `vaultToolsTabSection`, `plugin.vaultTools` (created after the store opens), its rules registered in `plugin.toolRules`, the `vault-tools` log |
| `src/ui/settings/vault-tools-section.ts` (new) | the tab section (Decision 7) |
| `src/ui/settings/context.ts` | `checkFolders(entries)` in `SettingsTabContext`: `effectiveFolders` on the vault port, supplied by `main.ts` (Decision 7) |
| `src/ui/chat/renderers/blocks.ts`, `styles.css` | a failed tool block's row shows its short reason (Decision 3, "Failed blocks") |

`eslint.config.mjs` needs no new block: all new files sit in `src/core/`, `src/adapters/` and `src/ui/`.

### 2. The vault port

```ts
interface VaultPort {
  readonly configDir: string;                       // app.vault.configDir
  normalize(path: string): string;                  // Obsidian's normalizePath
  stat(path: string): { type: 'note' | 'folder' | 'file' } | null;   // 'file' = not Markdown
  readNote(path: string): Promise<string>;          // cachedRead
  listFolder(path: string): { folders: string[]; notes: string[] } | null;  // direct children, Markdown notes only, full paths
  notes(): string[];                                // getMarkdownFiles(), paths
  tagsOf(path: string): string[];                   // getAllTags(metadataCache.getFileCache(file)), with '#'
  prepareSearch(query: string): (text: string) => { score: number; matches: [number, number][] } | null;  // prepareSimpleSearch
}
```

- `normalize` is the port's, not a copy in core, so paths match Obsidian's own exactly (`\` to `/`, repeated and edge slashes removed, NFC, non-breaking spaces). Core applies it in the scope check only.
- The adapter only sees what Obsidian indexes: dot folders (other than the config folder, which Obsidian also does not index) are invisible.
- `vault-write-tools` adds the write methods, `vault-undo` the trash method.

*Alternative:* `vault-tools` code calls `app.vault` directly from `src/core`. Rejected by ADR 0011, and it could not be tested without Obsidian.

### 3. Plugin tools and the SDK mapping

Core type ([ADR 0022](../../../docs/adr/0022-plugin-tools-and-writes-against-an-approved-plan.md)):

```ts
interface PluginTool {
  name: string;
  description: string;                       // written for the model
  parameters: Record<string, unknown>;       // JSON schema, type 'object'
  access: 'read' | 'write';
  handler(args: unknown, call: PluginToolCall): Promise<PluginToolResult>;
}
interface PluginToolCall { toolCallId: string }
type PluginToolResult =
  | { ok: true; text: string }
  | { ok: false; forModel: string; reason: string };   // reason: short, shown on the block
```

`toSdkTool` builds the SDK `Tool` object `{ name, description, parameters, handler, skipPermission: true (read tools only), defer: 'never', idempotent: access === 'read' }`. It writes the object out, typed as `Tool`, instead of calling `defineTool`: `defineTool` only returns `{ name, ...config }`, and a type-only import keeps the SDK's runtime out of the tests that stub `@microsoft/copilot-sdk`. The handler:

- returns `{ resultType: 'success', textResultForLlm: text, skipLargeOutputProcessing: true }` for success;
- returns `{ resultType: 'failure', textResultForLlm: forModel, error: reason, skipLargeOutputProcessing: true }` for a failure;
- catches any exception: failure with forModel "The tool failed inside the plugin. Tell the user; do not retry." and reason "failed inside the plugin", and logs an error from `vault-tools` with the error as a detail (probe 1: a throw loses its message).

`defer: 'never'`: five small tools are always loaded, so the model never needs tool search to find them.

`sessionConfig` sets `tools.definitions` only for `kind: 'chat'`. An `action` session ignores `options.tools`. The tool filter is unchanged: `custom:*` is already in `CHAT_AVAILABLE_TOOLS`. The guard logs through the runtime option `pluginToolLog`, which `main.ts` sets to the `vault-tools` log.

**Failed blocks** (decided by Christoph, 2026-12-01, after manual check 4). The collapsed row of a failed tool block shows the short reason (`error`, e.g. "refused: config") after the main argument. The full message ("Not a user decision: the plugin refused this call because …") appears only in the expanded body, under ERROR. This applies to every failed tool call that has an `error`; calls that did not fail show nothing there.

**Names:** `vault_read_note`, `vault_list_folder`, `vault_search_notes` (and `vault_create_note`, `vault_edit_note` in the next change). The CLI's file built-ins are `view`, `create`, `edit`, `apply_patch`, `glob`, `grep`, `rg` (tool-permissions P0). The `vault_` prefix keeps them apart now and from built-ins a later CLI adds. The SDK reports an error for a clash unless `overridesBuiltInTool` is set; the plugin never sets it. The integration test checks the names in `getCurrentMetadata()`.

**Rules:** `VaultTools.registerRules(registry)` registers each tool once at plugin load, whatever the setting. A read rule's `describe` gives `mainArg`: the path, or for a search the query's length ("query of 13 characters"), never the query.

**When the setting is off**, `tools()` returns `[]`, so new sessions get none. The handlers check `vaultToolsEnabled` on each call and fail with the "turned off" refusal (Decision 6). Sessions stay open, and their tool list doesn't change.

*Alternatives:*
- Close or recreate open sessions when the setting changes. Rejected: it would end the conversation's context for a settings toggle.
- Register tools globally on the client. The SDK has no client-level tool option, and action sessions must not get them.

### 4. The scope check

`checkPath(raw, kind: 'note' | 'folder', ctx) → { ok: true; path } | { ok: false; rule; message }`, pure. `ctx` holds `normalize`, `configDir` and the allowed folders as normalized by `effectiveFolders` (below). Steps, first failing rule wins:

| # | Rule | Refused when | Message for the model |
|---|---|---|---|
| 1 | `type` | not a string, or (for a note) empty after trimming | "Give a vault path such as `Folder/Note.md`." |
| 2 | `absolute` | starts with `/` or `\`, a drive letter (`C:`), `~`, or a URL scheme (`file:`) — checked on the raw text | "Only paths inside the vault are allowed, relative to the vault root." |
| 3 | `parent` | a segment of the raw path, split at `/` or `\`, is `..` | same as 2 |
| 4 | — | normalize with the port | — |
| 5 | `config` | the first segment equals `configDir` | "The config folder `<configDir>` is not available to vault tools." |
| 6 | `trash` | the first segment is `.trash` | "`.trash` is not available to vault tools." |
| 7 | `markdown` | `kind` is `note` and the path does not end in `.md` (case-insensitive) | "Vault tools read and write Markdown notes (`.md`) only." |
| 8 | `allowed` | allowed folders are set and the path is neither one of them nor below one (segment-wise prefix) | "`<path>` is outside the folders the user allows: `<list>`." |
| 9 | `allowed` | the list has entries, but every entry was ignored | "No folder is available: every entry in "Allowed folders" is invalid." |

- `.` segments are left to `normalize`. A path that still contains `.` or `..` after normalizing fails rule 3.
- `effectiveFolders(entries, ctx)` normalizes each entry and drops (with a reason) those that fail rules 2, 3, 5 or 6. The settings section shows the dropped entries (Decision 7). Rule 9 makes "all entries invalid" mean "nothing", not "the whole vault".
- **Folder listing** (`kind: 'folder'`): the root (`''`) and the ancestors of an allowed folder pass rule 8 as *pass-through* folders. Their listing shows only the subfolders on the way to an allowed folder, and no notes (spec: "Allowed folders deeper in the tree").
- **Case.** Paths compare as written. Obsidian's `getFileByPath` is case-sensitive, also on case-insensitive file systems (macOS, Windows). So `notes/a.md` with an allowed folder `Notes` is refused, and a read of `notes/a.md` when only `Notes/a.md` exists is "not found". The message names the rule, so the model can retry with the listed path.
- Each refusal is logged at warn (Decision 9).

### 5. The read tools

| Tool | Parameters (JSON schema, `additionalProperties: false`) | Returns | Caps |
|---|---|---|---|
| `vault_read_note` | `path` (string, required); `start_line` (integer ≥ 1); `end_line` (integer ≥ `start_line`) | A header line `<path> · lines <a>–<b> of <n>` and the raw text of those lines (frontmatter included) | At most 40,000 characters per call, cut at the end of a line. The header then adds `· cut: read on with start_line <b+1>`. A single line longer than the cap is cut inside the line, and the header says so. |
| `vault_list_folder` | `path` (string, optional; `''` or absent = vault root) | `<path>/` header, then one entry per line: subfolders first (ending in `/`), then notes, each sorted by name, as full vault paths | At most 500 entries; then `… and <n> more`. |
| `vault_search_notes` | `query` (string, 1–200 characters); `tag` (string, optional, with or without `#`); `folder` (string, optional); `limit` (integer 1–50, default 20). At least one of `query` and `tag`. | One result per line: `<path>` and, for a content match, ` — "<excerpt>"` | `limit` results. Excerpt at most 160 characters around the first content match, on one line (line breaks become spaces). Scanning stops after 3 s; the result then says `searched <k> of <m> notes (time limit)`. |

Search details (`search.ts`):

- The candidates are `port.notes()` that pass the scope (and lie in `folder`, which is scope-checked as a folder). A `tag` filters them first. `tagsOf` holds `#project/alpha`; the filter `#project` matches equal tags and those starting with `#project/`, ignoring case, as Obsidian's tag search does.
- With a `query`: `prepareSearch(query)` runs on the path first. Path matches rank first, by score. Then the note's text (`readNote`, Obsidian's cache) is searched; content matches rank next, by score. The scan reads notes one by one and yields to the event loop every 50 notes, so Obsidian stays responsive.
- With only a `tag`: the tagged notes, sorted by path.

Descriptions for the model (the full text is in `read-tools.ts` and `search.ts`; the gist):

- `vault_read_note`: "Read a Markdown note from the user's Obsidian vault. Paths are relative to the vault root, e.g. `Projects/Plan.md`. Long notes come in parts; the header says how to read on."
- `vault_list_folder`: "List the subfolders and Markdown notes of a vault folder. Use `''` for the vault root."
- `vault_search_notes`: "Search the vault's Markdown notes by text (matches paths and content, all words must appear), by tag, or both. Returns paths with a short excerpt. Use vault_read_note to read a result."

*Alternatives:*
- `prepareFuzzySearch` for paths: it matches scattered letters, so a search for "plan" also hits "p…l…a…n" anywhere. Too noisy for a model, which then reads the wrong notes. Kept for a later quick-switcher-like tool if one is wanted.
- Omnisearch's API (`omnisearch.search`): better ranking, but it's another plugin the user may not have. It could be an optional backend later, behind `prepareSearch`. Not a dependency now.
- Obsidian's own search view (`search:open`): UI only, no results API.

### 6. Failure texts

`results.ts` holds every failure as `{ forModel, reason }`.

**Refusals vs. user rejections.** The CLI starts every *rejected permission request* with "The user rejected this tool call" (`vault-write-tools` probe 2). Read tools raise no request, so their failures don't get that prefix. Still, every refusal by the plugin starts the same way, in read and write tools alike, so the model never mistakes one for the user's answer: `Not a user decision: the plugin refused this call because <reason>.` Refusals are a scope rule, vault tools off, and, from the write change, a passage that does not match, a note that exists or changed, and no approved change. A plain failure (not found, a folder, invalid arguments, an error inside the plugin) states the problem directly. `results.ts` exports `refusal(reason)`, which builds the prefix, so the wording lives in one place.

Examples:

- Not found: "Note not found: <path>. Use vault_list_folder or vault_search_notes to find it." / "not found". The path is written without backticks, as in the spec's scenario.
- Not a note: "`<path>` is a folder; use vault_list_folder." / "is a folder".
- Turned off: "Not a user decision: the plugin refused this call because vault tools are turned off in the plugin settings." / "vault tools off".
- Scope: `refusal(<the rule's message>)` (Decision 4), e.g. "Not a user decision: the plugin refused this call because the config folder `.obsidian` is not available to vault tools." / "refused: <rule>".
- Invalid arguments (`end_line` < `start_line`, a too long `query`, neither `query` nor `tag`): what is wrong / "invalid arguments".

The CLI validates arguments against the schema before the handler only loosely, so each handler checks its arguments itself.

### 7. Settings

Data section `vaultTools` (`src/core/vault-tools/settings.ts`, ADR 0012):

| Setting (tab) | Key | Values | Default |
|---|---|---|---|
| Vault tools in chat | `vaultToolsEnabled` | boolean | `true` |
| Allowed folders | `vaultToolsFolders` | list of strings (vault folder paths) | `[]` |

- `read` uses `readBoolean` and `readList(…, isString, () => [])`; entries are kept as typed (trimmed, empty lines dropped). Validation of the entries is the scope's (Decision 4), so an entry that is invalid now stays stored and visible.
- **No migration, no version change** (confirmed by Christoph, 2026-12-01). Both keys are new and have defaults. ADR 0013 (Consequences) and AGENTS.md (Settings versions) say that "a change that only adds a setting with a default needs no migration". Raising the version would make a downgraded plugin (a BRAT tester going back one RC) open the data read-only, for nothing. Tests guard this: data at version 3 without the keys loads the defaults, and the next save writes version 3 with the keys.
- Tab section `{ id: 'vault-tools', heading: 'Vault tools', order: 250 }`, between Chat (200) and Editor actions (300). It always applies.
- Renderer `src/ui/settings/vault-tools-section.ts`:
  - Toggle "Vault tools in chat". Description: "Lets agents in the chat read, list and search your notes, without asking. New conversations get the tools; in open conversations they stop working when this is off."
  - Text area "Allowed folders", one folder per line. Description: "Empty: the whole vault. The config folder and .trash are never available."
  - Below the field, when entries are ignored: "Ignored: `../outside` (outside the vault), `.obsidian` (config folder)".
  - When every entry is ignored, a warning under the field, in Obsidian's warning text style (`mod-warning`): "No folder is available to vault tools: every entry is ignored. Agents can't read any note until you fix or clear this list." So "nothing in scope" is never silent.
  - Both lines update as the field changes, before it is saved. The renderer gets them from the tab context's `checkFolders(entries)`, which `main.ts` implements as `effectiveFolders(entries, plugin.vaultPort)`; the port reads Obsidian's config folder only when an entry is checked.
  - Changes save on blur, like "Extra PATH entries". No buttons, so the button-style rule has nothing to apply.
- `VaultTools` reads `store.get('vaultTools')` on each call (ADR 0012: never keep a copy), so a change applies to the next call.

### 8. Where the session gets its tools and its system message

`ChatSessionManager` gets `tools?: () => readonly PluginTool[]` and `systemMessage?: () => string`. It calls both for each new session: `tools: this.options.tools?.() ?? []`, `systemMessage: this.options.systemMessage?.() ?? CHAT_SYSTEM_MESSAGE`. The chat view supplies `() => plugin.vaultTools.tools()` and `() => chatSystemMessage(plugin.vaultTools.enabled)`. `semantic-context` will add its tools to the same provider in `main.ts`.

**The system message per setting** (chat-session, "Chat sessions are told to suggest content, not change files"):

- **Off:** `CHAT_SYSTEM_MESSAGE`, unchanged.
- **On** (this change):

  > You are a helpful AI assistant integrated into Obsidian. You can read, list and search the user's Markdown notes with the vault tools (vault_read_note, vault_list_folder, vault_search_notes); use them to find and read the notes the user refers to. When helping users with their documents, provide suggestions, explanations, and content they can use. Never attempt to create, modify, or save files yourself - only provide the content or suggestions. If the user asks you to make changes to their document, provide the modified content that they can review and apply.

`vault-write-tools` replaces the "on" text when it ships the write tools, so no change promises tools that don't exist yet. Open sessions keep the message they were created with.

**Sub-agents.** Custom tools have `exposure: 'automatic'`, so a sub-agent started with `task` gets the vault tools too (decided by Christoph, 2026-12-01). Starting it already asks (ADR 0021), its reads stay in the scope, and `vault-write-tools` shows its write cards inside its block. The integration test asserts this.

### 9. Log points

Source `vault-tools` (new, ADR 0015), created in `main.ts` with `logger.forSource('vault-tools')`. Log where an error is translated into a tool result: in the tool handlers and in `toSdkTool`'s guard.

| Level | Where | What | Redaction |
|---|---|---|---|
| debug | `read-tools.ts` | `vault_read_note <path>: lines <a>–<b> of <n>, <chars> characters[, cut], <ms> ms` | no text |
| debug | `read-tools.ts` | `vault_list_folder <path>: <folders> folders, <notes> notes[, cut], <ms> ms` | — |
| debug | `search.ts` | `vault_search_notes: query of <len> characters, tag <yes/no>, folder <yes/no>: <n> results, <k> of <m> notes scanned[, time limit], <ms> ms` | never the query or the tag |
| debug | each tool | `<tool>: <reason>` for "not found", "is a folder", "invalid arguments" | — |
| warn | `scope.ts` callers | `Path refused (<rule>): <tool> <path>` | path only |
| warn | `service.ts` | `Called while vault tools are off: <tool>` | — |
| error | `toSdkTool` guard | `<tool> failed inside the plugin`, error as a detail | logger redaction |
| error | `read-tools.ts`, `search.ts` | a vault read that throws (`readNote`): `Reading <path> failed`, error as a detail; the call fails, the turn goes on | logger redaction |

Never note content or the query's text, at any level. The `tool-permissions` log is unchanged; it logs a read call only if a request arrives anyway (spec: "Plugin read tools run without a card").

**Other logs that would carry note content** (found during apply; decided by Christoph, 2026-12-01):

| Log line | Before | Now |
|---|---|---|
| `chat-session` debug "Tool started" / "Tool ended" for a plugin tool (the tool names of the session's `tools`) | arguments and output (up to 2,048 characters): queries and note text | `[plugin tool: not logged]` for both |
| `chat-session` debug "Tool ended" for `task`, `read_agent`, `write_agent` | the sub-agent's reply, which can quote or paraphrase notes it read with the vault tools (seen in manual check 8) | its length only: `[sub-agent output: 1,234 characters]` |
| `chat-session` debug "Tool started" for `task`, `write_agent` | the arguments, with the prompt the main agent writes for the sub-agent; it can quote notes the main agent read (found by verify) | `name`, `agent_type`, `mode` and `agent_id` as they are; `prompt` and `message` as `[sub-agent prompt: N characters]`; any other text as `[N characters]`. That includes `description`: the main agent writes it freely ("Answer 2+2", "Read VT/Plan.md"), so it can carry note content. `read_agent` sends no text; its arguments stay |
| `chat-session` debug lines for other built-in and MCP tools | arguments and output, redacted | unchanged: they do not read the vault |
| `tool-permissions` debug "Arguments: …" for a plugin tool's request | redacted arguments | unchanged here: read tools raise no request. A write tool's request carries note text; `vault-write-tools` task 3.3 logs `[plugin tool: not logged]` for it |

### 10. Libraries

| Option | Verdict |
|---|---|
| Obsidian `prepareSimpleSearch` | **Picked** for paths and content: Obsidian's own word matching, no dependency. |
| Obsidian `prepareFuzzySearch` | Not for this change (Decision 5). |
| Omnisearch API | An optional backend later; not a dependency (Decision 5). |
| Obsidian `normalizePath` | **Picked**, through the port (Decision 2). |
| Zod (schemas, `defineTool` type inference) | Rejected: a dependency for five small schemas. Plain JSON schema is what the SDK sends to the CLI anyway, and the handlers check their arguments themselves (Decision 6). |
| A glob or path library (`minimatch`, `path-posix`) | Not needed: the scope is segment prefixes. |

**This change adds no dependency and does not touch `build.js`.**

### 11. Platform differences

- **Paths.** Vault paths are always `/`-separated (`normalizePath`). A model on Windows may send `Projects\Plan.md`: rule 2 checks the raw text for `\` at the start, and `normalize` turns the rest into `/`.
- **Case.** Obsidian's lookups are case-sensitive on every OS, so the scope compares as written (Decision 4).
- **Line endings.** A note written on Windows may hold `\r\n`. `vault_read_note` returns the text as stored and counts lines on `\n`. The write change handles `\r\n` when matching (its design.md).
- Transport (TCP on Windows, stdio elsewhere) does not matter here: tools run in the plugin's process, called through the SDK connection on either transport.

## Risks / Trade-offs

- **Large vaults make content search slow** → the 3 s limit, yielding every 50 notes, and the "searched k of m" note. `semantic-context` brings an index later.
- **Obsidian's cache can be stale for a moment after an outside edit** (`cachedRead`) → acceptable for reads. The write change reads fresh text (`vault.read`) for its plans.
- **A sub-agent gets the custom tools too** (Decision 8) → by decision. Reads stay in the scope, and the integration test asserts that a sub-agent reads through `vault_read_note` without a card. If a CLI update stops passing custom tools to sub-agents, that test fails.
- **The model guesses paths** → failures name the rule and point to `vault_list_folder` and `vault_search_notes`.
- **A path refused at warn could be noisy** if a model loops → it is one line per call, and the turn's own limits apply.

## Migration Plan

- No settings migration (Decision 7). Older plugin versions keep the two unknown keys (plugin-settings, "Saved data the plugin does not know is kept").
- **Rollback:** drop `tools` from `SessionOptions` and the provider; the keys stay unused in `data.json`.
