# Design

## Context

See proposal.md, Why. This change builds on `vault-read-tools`:

- `VaultPort`, the scope check (`checkPath`, `effectiveFolders`), the `vaultTools` settings section, `VaultTools` (service) and the `vault-tools` log.
- `VaultToolContext` (`src/core/vault-tools/context.ts`): port, `vault-tools` log, live settings, clock, `yieldNow`, built once in the `VaultTools` constructor. Its helpers are what every tool uses: `refuseWhenOff(ctx, tool)` (the "turned off" refusal and its warn line `Called while vault tools are off: <tool>`), `scopeOf(ctx)`, `checkScoped(ctx, scope, tool, raw, kind)` (the scope refusal and its warn line `Path refused (<rule>): <tool> <path>`), `argsObject(args)` and `failed(ctx, tool, result)` (a plain failure at debug). The write tools use the same helpers.
- `results.ts`: `refusal(reason)` (the one "Not a user decision: the plugin refused this call because …" wording), `TURNED_OFF`, `scopeRefused`, and the plain failures. A `PluginToolResult` failure is `{ ok: false, forModel, reason }`: `forModel` goes to the model, `reason` is the short text on the block's row.
- `PluginTool` / `SessionOptions.tools` with the SDK mapping in `src/adapters/sdk/plugin-tools.ts`. `toSdkTool` writes the SDK `Tool` object out (typed, with a type-only SDK import), not through `defineTool`. A write tool gets no `skipPermission` and `idempotent: false`, so each call raises a `custom-tool` permission request. The handler guard logs a throw through the runtime option `pluginToolLog` (the `vault-tools` log, set in `main.ts`). Nothing in the adapter changes for the write tools.
- **Logs of plugin tool calls** (vault-read-tools Decision 9): the `chat-session` debug lines "Tool started" and "Tool ended" log a plugin tool's (any tool in the session's `tools`) arguments and output as `[plugin tool: not logged]`, so the write tools' `content`, `old_text` and `new_text` never reach them. Sub-agent prompts (`task`, `write_agent`) and sub-agent output are logged as lengths only. Only the `tool-permissions` debug "Arguments" line still logs a plugin tool's arguments (redacted); task 3.3 closes that.
- **Blocks** (vault-read-tools Decision 3, "Failed blocks"): a *failed* call's row shows its short `reason` after the main argument; the full message is in the expanded body under ERROR. A *denied* call shows no reason on its row; its expanded body shows the feedback under DENIED. So a write refused before its card (denied) shows "Not a user decision: …" when expanded, and a write that fails in its handler (e.g. note changed) shows `note changed` on its row.

From `tool-permissions` (ADR 0021):

- **Policy and broker.** The policy asks for a `custom-tool` request whose rule is `write`, with no session option. `ToolRule` has `describe(args) → { mainArg? }`, which is synchronous. The broker's `handle(ask)` is async and emits `opened`; `toCardData` builds `PermissionCardData`.
- **The card's detail section.** The card renderer (`src/ui/chat/renderers/permission.ts`) builds the card from sections. The detail section is empty for every kind; this change fills it.
- **The saved form.** A `PermissionItem` keeps a fixed list of fields (no arguments); an open item loads as `denied-closed`.

## Goals / Non-Goals

**Goals:**

- What the user approves is exactly what is written, or nothing is.
- The diff fits a sidebar and looks like Obsidian (CodeMirror 6, which Obsidian ships).
- Write logic tested against the fake `VaultPort`, without Obsidian or the CLI.

**Non-Goals:**

- Undo (`vault-undo`). This change records nothing for undo, but `write-tools.ts` returns the before and after text of each applied write, so `vault-undo` only adds the journal call.
- Editing in the diff (accepting single chunks). The card answers the whole change.

## Probe results

Probe of 2026-12-01: CLI 1.0.117, protocol 4, SDK 2.0.4, macOS, model `auto` (`gpt-6-luna`), signed in. Same setup as `vault-read-tools` probe 1. The custom tool `vault_probe_edit` (`path`, `old_text`, `new_text`) had no `skipPermission`. The permission handler computed a before/after preview from `request.args` and a fixed text, then waited 1.5 s, then answered. Two runs: approve once, and reject.

**Probe 2: the permission request comes before the handler and carries the arguments.**

- Order with approve-once:
  - `tool.execution_start`;
  - then within 1 ms the handler's request: `kind: "custom-tool"`, `toolName`, `toolCallId` (equal to the start event's), `args: { path, old_text, new_text }` complete, `invocation.requestId`;
  - `permission.requested`;
  - 1.5 s later `permission.completed` (`approved`);
  - then the tool handler runs (1 ms later);
  - then `tool.execution_complete` (`success: true`).
- The handler had run **0 times** when the request arrived, so the preview was computed from the arguments before any write. `permission.requested` also carries `toolDescription` and `promptRequest` with the same arguments.
- With reject (`{ kind: 'reject', feedback }`), the handler **never ran**. `tool.execution_complete` had `success: false` and `error: { code: "denied", message: "The user rejected this tool call. User feedback: <feedback>" }`. The model quoted that text, including the prefix.
- **Probe holds.** The card can show a diff computed before the answer, and a denial means the handler never runs.
- **Consequences:**
  - The handler receives only the arguments, so it can't know what the card showed. The plan is kept by `toolCallId` (Decision 3).
  - The CLI puts "The user rejected this tool call" in front of every rejection, so the feedback for a plugin refusal starts with "Not a user decision: the plugin refused this call because …" (Decision 4; the wording comes from `refusal()` in `results.ts`, `vault-read-tools` Decision 6).

## Decisions

### 1. Where the code goes

| Folder / file | New or changed |
|---|---|
| `src/core/ports/vault.ts` | write methods (Decision 2) |
| `src/core/vault-tools/plan.ts` (new) | `planCreate(ctx, args)`, `planEdit(ctx, args)` on the `VaultToolContext` → `{ ok: true; plan }` or `{ ok: false; feedback; reason }` (Decision 5) |
| `src/core/vault-tools/pending.ts` (new) | `PendingWrites`: approved-to-be plans by tool call id (Decision 3) |
| `src/core/vault-tools/write-tools.ts` (new) | `vault_create_note`, `vault_edit_note`: definitions, rules with `prepare`/`release`/`describe`, handlers (Decision 6); they use `refuseWhenOff`, `checkScoped` and `argsObject` from `context.ts` |
| `src/core/vault-tools/results.ts` | the write failures (`noApprovedChange`, `noteChanged`, `writeFailed`), built with `refusal()` where the plugin refuses |
| `src/core/vault-tools/service.ts` | the one `PendingWrites`; `tools()` adds the write tools; `registerRules` adds their rules |
| `src/adapters/sdk/plugin-tools.ts`, `copilot-runtime.ts` | nothing: write tools already map without `skipPermission`, and the guard logs through `pluginToolLog` |
| `src/core/permissions/types.ts`, `broker.ts`, `card.ts`, `feedback.ts` | `ToolRule.prepare`/`release`, `WritePreview`, deny reason `refused`, `PermissionAsk.preview`, `PermissionCardData.diff` (Decisions 4, 7) |
| `src/core/chat/transcript/items.ts`, `reducer.ts`, `saved.ts` | `PermissionItem.diff` while open, never saved; `PermissionItem.subagentLabel`, saved (Decision 7) |
| `src/core/chat-session/session-manager.ts` | the "on" text of `chatSystemMessage` (Decision 9) |
| `src/adapters/obsidian/vault.ts` | the write methods on `Vault.process`, `Vault.create`, `Vault.createFolder`, `Vault.read` |
| `src/ui/chat/renderers/diff-view.ts` (new) | the CodeMirror diff (Decision 7) |
| `src/ui/chat/renderers/permission.ts` | the detail section shows the diff |
| `src/chatView.ts`, `src/main.ts` | nothing (tools, rules and the message provider come through `VaultTools` and `vault-read-tools`) |
| `build.js`, `package.json`, `styles.css` | Decision 10 |

### 2. Write methods of the port

```ts
// added to VaultPort
readFresh(path: string): Promise<string>;                                       // vault.read, not the cache
replaceIfUnchanged(path: string, expected: string, next: string): Promise<'written' | 'changed' | 'missing'>;
createIfAbsent(path: string, text: string): Promise<'created' | 'exists'>;      // creates missing parent folders
findIgnoringCase(path: string): string | null;                                  // an existing note or folder whose path equals `path` ignoring case
```

- `replaceIfUnchanged` runs `vault.process(file, data => data === expected ? next : throw CHANGED)`. `process` reads and writes in one step, so no edit can slip in between the check and the write. The sentinel throw is caught in the adapter and becomes `'changed'`; any other error is rethrown.
- `createIfAbsent` checks `getAbstractFileByPath` and `findIgnoringCase`, creates each missing ancestor folder with `createFolder`, then `vault.create`. A "file already exists" from `create` (a race) becomes `'exists'`.
- These are the only methods that write. `vault-undo` adds `trashIfUnchanged`.

### 3. Plans and the approved-plan rule

[ADR 0022](../../../docs/adr/0022-plugin-tools-and-writes-against-an-approved-plan.md) (Proposed).

```ts
interface WritePlan { toolCallId: string; tool: 'vault_create_note' | 'vault_edit_note'; path: string; before: string | null; after: string; preparedAt: number }
```

- `PendingWrites` holds at most 20 plans, keyed by `toolCallId`. When a 21st arrives, the oldest is dropped. Its handler would then fail with "no approved change for this call", which writes nothing.
- `put` happens in `prepare`. `take(toolCallId)` removes the plan in the handler. `release(toolCallId)` removes it if it is still there; releasing twice, or after `take`, does nothing.

**Cleanup.** A plan never outlives the card or the turn it belongs to. The broker remembers the tool call ids it prepared, and releases them as follows:

| Event | Broker path | Released |
|---|---|---|
| The card is denied, by the user or because it could not be shown | `answer(… deny …)` → `resolved` | that plan |
| The turn is cancelled (Stop, Escape) | `denyOpen('cancelled')` | every plan the broker prepared and the handler hasn't taken, including one allowed but not yet run |
| The turn ends (idle, error, runtime lost) | `denyOpen('turn-ended')`, which `runTurn`'s `finish` always calls | every plan not yet taken |
| The conversation switches (new conversation) | `denyOpen('left')` | every plan not yet taken |
| The view closes, the model changes, Reconnect, unload | `denyOpen('closed')` before the session closes | every plan not yet taken |

At turn end the handlers have run, so a plan still there is stale. On cancel, an allowed plan whose handler has not run yet is released, so a late handler finds no plan and writes nothing. That is the safe side of a cancel. The cap of 20 remains a backstop only.
- One `PendingWrites` per `VaultTools`, so one per plugin. Tool call ids are unique across sessions (`call_<uuid>`, probe). The plans are never saved.

*Alternatives:* see ADR 0022 (recompute in the handler; allow refused writes and let them fail).

### 4. Preparing before the card (tool-permissions)

`ToolRule` gains:

```ts
prepare?(args: unknown, ctx: { toolCallId: string }): Promise<{ type: 'planned'; preview: WritePreview } | { type: 'refused'; feedback: string; reason: string }>;
release?(toolCallId: string): void;
// WritePreview = { path: string; before: string | null; after: string }
```

In `PermissionBroker.handle(ask)`, before `decide`:

1. If the ask is a `custom-tool` and its rule is a `write` with `prepare`:
   - no `toolCallId` → deny by plugin, fail closed ("cannot prepare the change"), error log;
   - `await prepare(ask.args, { toolCallId })` inside a try:
     - a throw → deny by plugin, fail closed, error log (spec "Preparing fails");
     - `refused` → deny by rule with the new reason `refused` and the rule's `feedback` as it is. The rule builds it with `refusal()`, so it reads `Not a user decision: the plugin refused this call because <reason for the model>.` The CLI puts its "The user rejected this tool call. User feedback:" in front (probe 2). The first words after it tell the model that the user did not decide. The broker passes the feedback through `refusedFeedback(feedback)`, which adds the prefix only when it is missing, so a rule that forgets it still never reads as the user's answer;
     - `planned` → `ask.preview = preview`, then `decide` as before. A write rule always gives `ask` without a session scope.
2. On `resolved` with any outcome but `allowed-once`, the broker calls `rule.release(toolCallId)`. On every `denyOpen`, it releases every plan it prepared (Decision 3, Cleanup).

- `decide` stays pure; preparing is I/O, so it lives in the broker.
- The `tool-permissions` decision line for a refusal reads `Decision: custom-tool vault_edit_note → denied by rule (refused) after <n> ms`. Neither the reason nor the path is in that line. `vault-tools` logs them (Decision 11).
- A refusal is a rule denial, so it is not attributed as a human answer (ADR 0021). The transcript's block shows "denied" with the feedback (chat-session, "A denied tool call shows as denied, with the reason").

*Alternative:* do the preparing in the SDK adapter before `broker.handle`. Rejected: the policy's input would then depend on the adapter, and core tests could not cover the refused path.

### 5. Planning a write

Each step runs in order; the first failing one refuses. The texts follow `results.ts` (vault-read-tools Decision 6): each refusal below is sent as rejection feedback built with `refusal(<text>)`, so it starts with "Not a user decision: the plugin refused this call because". The texts are written to fit after "because". Unlike a read tool's plain failures (not found, a folder, invalid arguments), every reason a plan can't be made is a refusal, because it reaches the model as a rejection behind the CLI's "The user rejected this tool call" (probe 2).

The off check and the scope check reuse `refuseWhenOff` and `checkScoped` from `context.ts`, with their warn lines; the refusal's `forModel` becomes the feedback. The planner's result is `{ ok: false, feedback, reason }`, where `reason` is the warn line's reason (Decision 11), or `{ ok: true, plan }`.

**`vault_edit_note`** (`path`, `old_text`, `new_text`):

1. Check that the setting is on (`refuseWhenOff`).
2. Check the arguments (`argsObject`): `old_text` a string of 1–50,000 characters; `new_text` a string of 0–200,000; otherwise "the arguments are invalid: <problem>". An `old_text` equal to `new_text` → "old_text and new_text are the same, so there is nothing to change".
3. The scope (`checkScoped(…, path, 'note')`).
4. `stat`: a missing note → "no note exists at `<path>`. Use vault_create_note for a new note, or vault_search_notes to find the right path"; a folder → "`<path>` is a folder".
5. `before = await readFresh(path)`. A throw is not caught here: the broker's `prepare` catch denies the call (fail closed) and logs the error.
6. Count the occurrences of `old_text` in `before`, overlaps included (`indexOf` from `i + 1`):
   - 1 → `after = before` with that one occurrence replaced by `new_text`.
   - 0, and `before` holds `\r\n` while `old_text` holds `\n` but no `\r` → convert `old_text` and `new_text` to `\r\n` and count again (Windows line endings, spec scenario). Still 0 → "old_text was not found in `<path>`. Read the note again and copy the passage exactly, including spaces and line breaks."
   - more than 1 → "old_text occurs `<n>` times in `<path>`. Include more of the surrounding text so it occurs once."
7. `after.length` above 1,000,000 → "the note would be larger than 1,000,000 characters".

**`vault_create_note`** (`path`, `content`):

1. Check that the setting is on.
2. `content` a string of 0–200,000 characters.
3. The scope.
4. The path exists → "`<path>` exists. Use vault_edit_note to change it". Otherwise `findIgnoringCase` finds `<other>` → "`<other>` exists with a different case; use that path".
5. Each parent folder on the path, from the top: a folder as written passes; a missing one passes (it is created with the note); one that is a note or another file → "`<folder>` is not a folder"; one that exists only in another case → "`<other>` exists with a different case; use that path" (added in apply, accepted by Christoph, 2026-12-01).
6. `before = null`, `after = content`.

Each plan logs a debug line with its size in lines: the tool-permissions "diff size in lines" moved here.

### 6. The tools

| Tool | Parameters (JSON schema, `additionalProperties: false`) | Approval | Result on success | Caps |
|---|---|---|---|---|
| `vault_create_note` | `path` (string, required, ends in `.md`), `content` (string, required) | card with diff, Allow once / Deny | `Created <path> (<n> characters).` | `content` ≤ 200,000 characters |
| `vault_edit_note` | `path` (string, required), `old_text` (string, required, non-empty), `new_text` (string, required) | card with diff, Allow once / Deny | `Edited <path>: replaced 1 passage (<before> → <after> characters).` | `old_text` ≤ 50,000; `new_text` ≤ 200,000; resulting note ≤ 1,000,000 characters |

Read tools for comparison: `vault-read-tools` design.md Decision 5.

**The handler** (after Allow once; the CLI never runs it otherwise, probe 2):

1. `plan = pending.take(call.toolCallId)`. None → failure `refusal("there is no approved change for this call (it was denied, cancelled or expired); nothing was written")`, reason `no approved change` (warn).
   The handler takes the plan first, before any other check, so a call refused in step 2 never leaves its plan behind.
2. Check that the setting is on (`refuseWhenOff`) and the scope again (`checkScoped` on `plan.path`; either may have changed while the card was open) → `TURNED_OFF` (reason `vault tools off`) or the scope refusal (reason `refused: <rule>`), nothing written.
3. Edit: `replaceIfUnchanged(plan.path, plan.before, plan.after)`. Create: `createIfAbsent(plan.path, plan.after)`.
4. The outcomes:
   - `written`/`created` → success, info log;
   - `changed`/`exists`/`missing` → failure `refusal("`<path>` changed after the change was proposed, so nothing was written. Read the note again and propose the change again")`, reason `note changed`, warn;
   - a throw → failure "Writing `<path>` failed inside the plugin; nothing may have been written. Tell the user; do not retry.", reason `write failed`, error log with the error.

   The `reason` is what the failed block's row shows (Context, Blocks); the full text is in its expanded body.
5. The handler returns a `WriteToolResult` = `PluginToolResult & { applied?: { path, before, after } }`; `toSdkResult` ignores `applied`, and `vault-undo` will record it.

**Descriptions for the model** (gist):

- `vault_create_note`: "Create a new Markdown note in the user's vault. The user sees the full text and must approve it. Fails if the note exists."
- `vault_edit_note`: "Change a note by replacing one passage. old_text must be copied exactly from the note's current text (read it first with vault_read_note) and must occur exactly once; include surrounding lines to make it unique. The user sees a diff and must approve it. For several changes, call it once per change."

The rules' `describe` gives the path as `mainArg`.

### 7. The diff on the card

- **Sub-agent name** (tool-permissions, "A card from a sub-agent names the sub-agent"; decided by Christoph, 2026-12-01):
  - When the reducer places a `permission-request` (or `permission-covered`) item in a sub-agent's list, it sets `PermissionItem.subagentLabel` from that `SubagentItem`: `name`, and `description` when there is one, cut to 80 characters.
  - The card's header reads `Allow vault_edit_note? · from sub-agent <label>`, and the one line ends with `· from sub-agent <label>`.
  - `subagentLabel` is saved with the one-line fields (an optional field; older versions ignore it, ADR 0019; no settings version change).
  - It applies to every card kind, since the code is the same; write cards are the reason.
- **Data flow:**
  - `PermissionAsk.preview` → `PermissionCardData.diff = { path, before: string | null, after: string }` (`toCardData`) → `permission-request` turn event → `PermissionItem.diff`.
  - The saved form's field list does not include `diff`, so it is never saved. When the item resolves, the reducer drops `diff`, so a long note does not stay in memory per answered card.
- **Renderer** (`diff-view.ts`), called by the card's detail section when `item.diff` is set and the state is `open`:

  ```ts
  new EditorView({
    parent,
    doc: diff.after,
    extensions: [
      unifiedMergeView({ original: diff.before ?? '', mergeControls: false, highlightChanges: true, gutter: true, syntaxHighlightDeletions: false,
                         collapseUnchanged: { margin: 3, minSize: 4 } }),
      EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping,
    ],
  });
  ```

  - No language extension, so the diff is plain text (known gap, decided in tool-permissions).
  - For a new note, `original` is empty, so every line shows as added.
  - The view is destroyed when the card resolves or the item is removed (the keyed list's cleanup).
  - A header line above it reads `<path> · <removed> lines removed, <added> added` (or `new note · <n> lines`).
- **Too large:** with `before` or `after` above 200,000 characters, no editor is built. The section says "Too large to show as a diff: `<a>` → `<b>` lines." The buttons still work, and the arguments section still has the raw JSON.
- **CSS** (`styles.css`): the diff block gets `max-height: 320px; overflow: auto`, a border and Obsidian's font variables. The merge view's insert and delete colors map to `--background-modifier-success` and `--background-modifier-error`, so light and dark themes work.
- **Keyboard:** the editor is not focusable for typing (read-only). Enter and Escape on the card keep their meaning (tool-permissions Decision 8). The card's key handler ignores events from inside the editor except Escape.
- **Render failure** is handled by the card's existing wrapper: it denies with `render-failed` (tool-permissions). A throw inside the diff alone is caught in the detail section: the section then shows "The diff could not be shown" with an error log, and the card stays answerable. The user can still read the raw arguments.

### 8. Policy and log changes in tool-permissions

- `DenyRuleReason` gains `refused`. The decision line names it (Decision 4).
- `feedback.ts` gains `REFUSAL_PREFIX` ("Not a user decision: the plugin refused this call because ") and `refusedFeedback(feedback)` (Decision 4). `results.ts`'s `refusal()` builds its text from `REFUSAL_PREFIX`, so the wording lives in one place (core/vault-tools may import core/permissions; not the other way).
- Nothing else in the policy table changes: a write still asks, never with a session option.

### 9. The chat system message

`CHAT_SYSTEM_MESSAGE` stays the text for vault tools off. `vault-read-tools` added `chatSystemMessage(vaultToolsOn)` and the provider, with an "on" text that names the read tools and still says to only suggest changes. This change replaces that "on" text, now that write tools exist:

> You are a helpful AI assistant integrated into Obsidian. You can read, list and search the user's Markdown notes with the vault tools. You may change notes only with vault_create_note and vault_edit_note. The user sees each change as a diff and approves or denies it; never claim a change was made unless the tool reported success. Do not create, modify or save files any other way. Read a note before you edit it and copy old_text exactly from it. If a change is denied or refused, do not repeat it unchanged; tell the user what happened. When the user wants content rather than a change to a note, give it in your reply.

The provider and the off text are unchanged. Open sessions keep their message; with vault tools turned off, their tool calls fail anyway (`vault-read-tools`). The requirement is renamed to "Chat sessions are told how they may change notes" in this change, because only now may the agent change notes.

### 10. Libraries and build

| Option | Version, licence | Verdict |
|---|---|---|
| `@codemirror/merge` | 6.13.0, MIT | **Picked.** `unifiedMergeView` gives a one-column, read-only diff with `collapseUnchanged` that fits the chat sidebar. It runs on the CodeMirror 6 that Obsidian provides, and Obsidian Git uses it the same way. Its dependencies: `@codemirror/state`, `@codemirror/view` (external already), `@codemirror/language`, `@lezer/highlight` (made external; Obsidian provides them, as well as `@lezer/common`, which `language` needs), `style-mod` (bundled, about 3 KB). |
| `diff2html` | 3.4.67, MIT | Rejected: its own CSS, side-by-side is too wide for a sidebar, no Obsidian look. |
| `src/inlineDiffView.ts` | in repo | Rejected: bound to an open editor's document (editor-actions). |
| `diff` | 9.0.0, BSD-3 | Not needed: the merge view computes its own diff, and the plans compare exact texts. Only if a three-way undo is ever wanted (`vault-undo`). |
| `@codemirror/lang-markdown` | 6.5.3, MIT | Not added: it pulls in `lang-html` and `@codemirror/autocomplete`. The diff stays plain text (known gap). |

- `package.json`: `"@codemirror/merge": "6.13.0"`, pinned like the other CodeMirror packages. `package-lock.json` is updated by `npm install`.
- `build.js` `external`: add `'@codemirror/language'`, `'@lezer/common'`, `'@lezer/highlight'` next to `@codemirror/state` and `@codemirror/view`, with a comment: provided by Obsidian, so one instance of each.
- `tests/build-patches.test.cjs` (or a new `tests/build-externals.test.cjs`) checks that list, and that a `build:release` bundle has no copy of `@codemirror/language` (its `LanguageSupport` class name) while it holds `unifiedMergeView`.
- AGENTS.md, Externals pitfall: add the three packages.
- **Styles render check:** the merge view's base theme is an `EditorView.baseTheme`, so Obsidian's own `@codemirror/view` (and its `style-mod`) mounts it. Found in apply (task 4.2): esbuild keeps only style-mod's shared counter symbols from the bundled copy (`Symbol.for`, so shared with Obsidian's anyway), not `StyleModule`; the build test checks that style-mod is bundled, not required. The look is still checked in Obsidian (manual check 2).

### 11. Log points

Source `vault-tools` unless noted.

| Level | Where | What | Redaction |
|---|---|---|---|
| info | `write-tools.ts` handler | `Write applied: <tool> <path> (<before> → <after> characters)`; for a new note `(new, <after> characters)` | sizes only |
| debug | `plan.ts` | `Planned <tool> <path>: <removed> lines removed, <added> added, <ms> ms` | sizes only |
| warn | `plan.ts` | `Write refused (<reason>): <tool> <path>`, reasons `old text not found`, `old text found <n> times`, `note exists`, `note exists with other case`, `folder exists with other case`, `parent is not a folder`, `note missing`, `is a folder`, `nothing to change`, `too large`, `invalid arguments`; scope refusals use the read change's `Path refused (<rule>)` line | path only |
| warn | handler | `Write refused (note changed): <tool> <path>`; `No approved change for <toolCallId>` | path only |
| error | handler | `Writing <path> failed` with the error as a detail; the call fails, the transcript keeps working | logger redaction |
| warn | `refuseWhenOff`, `checkScoped` (`context.ts`) | the existing `Called while vault tools are off: <tool>` and `Path refused (<rule>): <tool> <path>`, from the planner and again from the handler | path only |
| debug | broker (`tool-permissions`) | `Arguments: custom-tool <tool> [plugin tool: not logged]` for a tool with a plugin rule (task 3.3); other tools' arguments stay redacted and cut | no arguments |
| debug | `chat-session` | unchanged: `[plugin tool: not logged]` for the write tools' arguments and output, as for the read tools | — |
| debug | broker (`tool-permissions`) | `Arguments: hook task {…}`: a sub-agent start's prompt and description as lengths (`subagentArguments`, moved to `core/diagnostics/subagent-log.ts`), since the main agent's prompt can quote the passage it wants changed (found in manual check 11) | lengths only |
| error | broker (`tool-permissions`) | `Preparing <tool> failed, denied` with the error as a detail | logger redaction |
| error | `diff-view.ts` (`tool-permissions`) | `The diff could not be shown` with the error | — |
| info | broker (`tool-permissions`) | the existing decision line with the reason `refused` | no arguments |

Never note text, `old_text`, `new_text` or `content`, at any level.

### 12. Platform differences

- **Line endings** (Windows): Decision 5, step 5. `after` keeps the note's endings.
- **Case-insensitive file systems** (macOS, Windows): `findIgnoringCase` keeps `notes/x.md` from landing in the folder `Notes` as a second, differently cased path (Decision 5, create step 3).
- **Path separators:** the scope check of `vault-read-tools`.

### 13. How a tool block ends (audit, 2026-12-01)

Asked by Christoph after comparing a refused `vault_read_note` (red ✕, "refused: config" on the row) with a refused `vault_create_note` (the orange "denied" icon, no reason on the row) in the dev vault. The audit confirms it: the block's look follows the route, not the outcome. The reducer has only the CLI's `tool.execution_complete` to go on, and maps `error.code === 'denied'` to `denied` for **every** rejected permission request, whoever rejected it and why. The broker knows (`BrokerResult.by` and the deny reason), but only a card's ending reaches the transcript (`permission-resolved`). A denial without a card sends no event at all.

How it looks today. Icons: `check` green, `x` red, `ban` orange, `square` faint. The row's short reason shows only for `failed` (`Row.set`). A `denied` block's expanded body shows `item.error` under DENIED, which is the CLI's text "The user rejected this tool call. User feedback: …" for every route.

| # | Outcome | Route | Icon, colour | Short reason on the row | Expanded | Card line |
|---|---|---|---|---|---|---|
| 1 | Success | tool result | ✓ green | — | IN, OUT | "Allowed once: …" if it had a card |
| 2 | Tool failure (plugin `ok: false`, MCP `isError`, built-in error) | tool result | ✕ red | `error` (a plugin tool's short reason; for MCP and built-ins the CLI's whole message, cut by ellipsis) | ERROR: full text | — |
| 3 | Plugin handler threw | tool result (adapter guard) | ✕ red | "failed inside the plugin" | ERROR | — |
| 4 | Plugin refusal (scope, vault tools off) of a read | tool result | ✕ red | "refused: config", "vault tools off" | ERROR: "Not a user decision: …" | — |
| 5 | **Plugin refusal of a write** (scope, no match, note exists, vault tools off) | permission path, no card (`by: 'rule'`, reason `refused`) | **ban orange** | **none** | DENIED: "The user rejected this tool call. User feedback: Not a user decision: …" | — |
| 6 | User denial, without / with comment | card → `deny` | ban orange | none | DENIED: "The user rejected … User feedback: The user denied this tool call. Continue without it." / "… User feedback: <comment>" | "Denied by you: <tool>" / "… “<comment>”" |
| 7 | Write fails after approval (note changed, no approved change, turned off or scope changed meanwhile) | tool result | ✕ red | "note changed", "no approved change", "vault tools off", "refused: <rule>" | ERROR: "Not a user decision: …" | "Allowed once: …" |
| 8 | Write throws after approval | tool result | ✕ red | "write failed" | ERROR | "Allowed once: …" |
| 9 | **Policy deny** (unknown kind, excluded tool, custom tool without a rule, action session) | permission path, no card (`by: 'rule'`) | **ban orange** | **none** | DENIED: "The user rejected … User feedback: This tool is not available in this Obsidian plugin. …" | — |
| 10 | **Broker failure** (deciding threw, prepare threw, no tool call id) | permission path, no card (`by: 'plugin'`) | **ban orange** | **none** | DENIED: "The user rejected … User feedback: <failure text>" | — |
| 11 | Hook denies a sub-agent start (only when the hook throws) | hook | ban orange (CLI reports `denied`); not reproduced | none | DENIED: the CLI's text | — |
| 12 | **Cancel with a card open** (Stop, Escape) | card → `denyOpen('cancelled')` | **ban orange** if the CLI reports the rejection before the turn ends; else ■ faint (`finish()` sets `stopped`). Which one, or both, depends on the CLI's timing (not recorded) | none | DENIED: "… The user stopped the turn …", or nothing | "Denied: the turn was stopped (…)" |
| 13 | **Cancel while a write is being prepared** | permission path, no card (`by: 'plugin'`) | ban orange, or ■ faint, as 12 | none | as 12 | — |
| 14 | New conversation / view closed with a card open | card → `denyOpen('left' / 'closed')` | as 12 | none | DENIED: "… left the conversation …" / "… closed the chat …" | "Denied: you left the conversation (…)" / "Denied: the chat was closed (…)" |
| 15 | Card could not be shown | card → `deny render-failed` | ban orange | none | DENIED: "… could not be shown …" | "Denied: the card could not be shown (…)" |
| 16 | Covered by a session approval | allowed without a card | as 1 or 2 | as 1 or 2 | as 1 or 2 | "Allowed by session approval (…): …" |
| 17 | Turn ends while the tool runs | `finish()` | ■ faint | none | IN only | — |

**Inside a sub-agent block** the same rows apply to its tool blocks and cards (same items, same reducer and renderer; cards also name the sub-agent). The sub-agent's own block differs: a failed sub-agent shows ✕ red with `error` on a **separate line below the row**, not on the row; a cancelled one shows ■ faint without a reason; a `task` call denied before the sub-agent started is a plain tool block (rows 6, 9, 11, 12).

**Wrong today:** rows 5, 9, 10, 12–15 and 17 carry no short reason; row 5 (a plugin refusal) and row 10 (a plugin failure) look like a user's denial; row 6 does not say who denied; rows 12–14 may show either of two looks; the sub-agent block puts its reason off the row.

**Proposed mapping** (Christoph's, checked against the audit):

| Outcome | Rows | Icon, colour | Short reason on the row | Expanded |
|---|---|---|---|---|
| succeeded | 1, 16 | ✓ green | — | IN, OUT |
| failed | 2, 3, 8, 10, 15 | ✕ red | the short error ("failed inside the plugin", "write failed", "card could not be shown"); a long CLI message cut to its first line | ERROR: full text |
| refused by the plugin | 4, 5, 7 | ✕ red | "refused: <reason>" ("refused: config", "refused: old text found 2 times", "refused: note changed", "refused: vault tools off") | ERROR: "Not a user decision: …", without the CLI's "The user rejected this tool call. User feedback:" prefix |
| denied by the user | 6 | ban orange | "denied by you" | DENIED: the comment, or "No comment" |
| denied by policy | 9, 11 | ban orange | "not allowed: <reason>" ("excluded tool", "unknown request", "action session") | DENIED: the feedback, without the CLI prefix |
| cancelled | 12, 13, 14, 17 | ■ faint | "cancelled" (or "cancelled: you left the conversation", "cancelled: chat closed") | the same |
| sub-agent block | — | as above | the reason on the row, as for tool blocks | — |

"A call while vault tools are off" (listed under policy in the request) is a plugin refusal by its own wording ("Not a user decision: …") on both routes, so it maps to *refused*.

**Not fixed in this change** (decided by Christoph, 2026-12-01): the fix is drafted as a separate change; until it lands, the rows above stay as they are (known gap in `docs/known-gaps.md`).

**What the fix needs** (more than renderer fixes, so it was raised before implementing):
- core: the broker emits an event for every decision without a card that denies (`by: 'rule' | 'plugin'`), with the tool call id and an *ending* (`refused`, `not-allowed`, `failed`, `cancelled`) and a short reason;
- the SDK session adapter maps it to a new turn event; `permission-resolved` already carries a card's ending;
- the reducer keeps the ending and the short reason on the tool item (and on the sub-agent block), so that `tool-complete` with `denied` and `finish()` no longer decide the look; the saved form keeps both (short, so a saved reply looks the same after a restart);
- the renderer maps endings to icon, colour, row reason and expanded text, the sub-agent row included; CSS for the orange and faint reasons;
- the vault refusal reasons get the "refused: " prefix ("vault tools off", "note changed", "no approved change"), which touches the vault-read-tools tests and the integration test;
- a requirement such as "A tool block shows how the call ended and why, whatever the route" in `chat-session`.

## Risks / Trade-offs

- **The model fails to match `old_text`** (whitespace, a stale read) → a clear refusal without a card, which says to read again. The model may then loop. One refusal costs no user time, and the turn's own limits apply.
- **A large note makes the card heavy** → `collapseUnchanged`, the 320 px box, and no editor above 200,000 characters.
- **Obsidian stops providing `@codemirror/language` or `@lezer/*` to plugins** → the diff fails to load and the card shows "could not be shown" (the detail section's catch). The build test keeps the externals visible. Obsidian Git depends on the same.
- **Bundled `style-mod` next to Obsidian's** → in practice only its shared symbols are bundled (Decision 10); the styles mount through Obsidian's `@codemirror/view`. Checked in manual check 2.
- **A plan dropped by the cap of 20** while its card is still open → the write fails safely ("no approved change"). Twenty open write cards at once is not a realistic case.
- **A sub-agent's write** → by decision: its card shows inside the sub-agent's block and names the sub-agent (Decision 7). The plan is keyed by tool call id like any other, and the integration test asserts the flow.

## Migration Plan

- No settings change. Saved replies keep no diff, so their saved form is unchanged.
- **Rollback:**
  - drop the two write tools from `tools()` and their rules;
  - the broker's `prepare` path is then unused;
  - the `@codemirror/merge` dependency and the externals can stay or go.
