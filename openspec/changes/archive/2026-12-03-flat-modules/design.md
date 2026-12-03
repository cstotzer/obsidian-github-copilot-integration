# Design

## Context

See proposal.md (Why). Today, on `release/1.5` at `0e2103a`:

- `src/main.ts` holds the editor-action flow: `EditorWithCm` (:70; Obsidian's `Editor` with the CodeMirror 6 `EditorView` it wraps at runtime as `cm`, which the public type does not declare) and `disconnectSession` (:81), `CopilotActionModal` (:131), the fields `abortControllers`, `escapeHandler`, `activeInlineEditPopup`, `pendingDiffReview` (:184 to :187), the Escape handler built in the constructor (:220), `registerEditorExtension` ×3 (:241 to :243), `registerDomEvent(activeDocument, 'keydown', …)` (:259), the palette and inline-edit commands (:312 to :329), `registerActionCommands()` (:358, :704), `onRuntimeLost` (:517, aborts each action with `RuntimeLost`), `onunload` (:587, aborts each action without a reason), `showInlineEditPopup` (:644), `executeAction` (:715 to :898) and `processText` (:900).
- `src/inlineEditPopup.ts`, `src/inlineDiffView.ts`, `src/spinnerPlugin.ts`, `src/requestPositionTracker.ts` import only CodeMirror and `core/ports/copilot-runtime` (a type). `InlineEditMode` is defined in `inlineEditPopup.ts`.
- `src/sessionPolicy.ts` (`getWorkspaceDirectory`, `PLUGIN_ID`) is imported by `src/adapters/node/cli-launch.ts:44` only, and loaded by `tests/session-policy.test.cjs` and eight integration tests (`tests-integration/*.test.cjs`, `loadSource('sessionPolicy.ts')`).
- `src/chatTypes.ts` re-exports the core chat types and defines `VIEW_TYPE_COPILOT_CHAT`; only `src/chatView.ts:5–10` imports it, and `chatView.ts:1357` re-exports the constant. `main.ts` takes the constant from `./chatView`.
- Tests build the plugin with `Object.create(Plugin.prototype)`, without the constructor or `onload`, and call `executeAction`, `onRuntimeLost` and `onunload` on it (`tests/chat-turns.test.cjs` `createActionPlugin` :667, `tests/model-catalog.test.cjs` :301 to :322 and :383 to :400, `settings-tab`, `settings-plugin`, `settings-baseline`, `conversation-baseline`). Two test bodies reach into the flow's state: `plugin.escapeHandler({ key: 'Escape' })` (chat-turns :742) and `assert.deepEqual(plugin.abortControllers, [])` (chat-turns :1126).
- The `src/ui/**/*.ts` lint block (`eslint.config.mjs` :104) forbids the SDK, the log-file library and imports from `src/adapters/`; `folderOf` in `eslint-rules/folder-boundaries.mjs` maps every path under `src/ui/` to `ui`.

Platform differences: none. `getWorkspaceDirectory` keeps its per-OS paths (Windows `%LOCALAPPDATA%`, macOS `~/Library/Application Support`, Linux `$XDG_STATE_HOME` or `~/.local/state`) and moves unchanged; transport and CLI discovery are not touched.

## Goals / Non-Goals

**Goals:**
- Every moved line behaves as before; the existing editor-action tests pass with changes to their fixtures and mocks only (and the two lines named above).
- `src/ui/editor/`, `src/core/actions/run.ts` and `src/adapters/node/workspace-directory.ts` pass `npm run lint` under the existing folder rules.
- Moves are readable in history: renames in commits of their own.

**Non-Goals:**
- Putting the orchestration (spinner, session, diff review, notices) behind ports. It is interleaved with CodeMirror and `Notice`; making it core logic would be a redesign, not a move.
- Removing `CopilotPlugin.executeAction`; `chat-view-split` or a later change can drop the delegate once the tests call `EditorActions` directly.

## Decisions

### Accepted (Christoph, BRIEF thread 2026-12-03, picks 1–11)

1. **The flow's home.** One plain class `EditorActions` in `src/ui/editor/editor-actions.ts` owns the abort list, the Escape handler, the pending diff review and the open inline-edit popup. `main.ts` creates it, registers the commands, the palette and the inline-edit command on top of it, and calls `abortAll(reason)` from `onRuntimeLost` and `onunload`.
2. **A narrow host, not the plugin.** `EditorActionsHost` gives `runtime()`, `actionSettings()` (the actions and the default model), `availableModels()`, `refreshEditors()` (today's `app.workspace.updateOptions()`) and one `Log` for source `editor-actions`. The flow uses only core, Obsidian and CodeMirror, so `src/ui/editor/` passes the ui rules.
3. **Pure parts to `src/core/actions/`**, each tested with fakes: the appended text, the inline-edit action builder with its fixed system prompt, the prompt-plus-selection composition, and the command id slug. The orchestration stays in `ui/editor/`.
4. **Tests.** `CopilotPlugin.executeAction` stays as a one-line delegate, so the ~15 tests in `chat-turns` and `model-catalog` that call it stay unchanged apart from their mocks. That is the evidence that behaviour did not change.
5. **"Send to Copilot Chat"** and the `editor-menu` handler stay in `main.ts`; they move with `chat-view-split`.
6. **File names.** One kebab-case module per file in `src/ui/editor/`, no barrel: `inline-edit-popup.ts`, `inline-diff-view.ts`, `spinner-plugin.ts`, `request-position-tracker.ts`, `action-modal.ts`, `editor-actions.ts`.
7. **`sessionPolicy.ts` → `src/adapters/node/workspace-directory.ts`**, `getWorkspaceDirectory` and `PLUGIN_ID` together; `tests/session-policy.test.cjs` renamed to `tests/workspace-directory.test.cjs`; the stale comment in `tests/architecture-rules.test.cjs` (:99) goes.
8. **`chatTypes.ts` is deleted.** `VIEW_TYPE_COPILOT_CHAT` is defined in `chatView.ts`, which uses `ChatData`, `defaultChatData()`, `ChatMessage` and `ChatThread` from `src/core/chat/types.ts` directly. Stale `./chatTypes` and `./sessionPolicy` mocks are removed from the tests (`main.ts` imports neither).
9. **Logging.** No new log point; the five `editor-actions` lines move unchanged (table below). The host passes the `Log` once instead of a `forSource` call per action; `Logger.forSource` returns a view on the same logger, so the output is identical.
10. **No spec delta**, as `enforce-architecture-and-ci`: `.openspec.yaml` sets `skip_specs: true`.
11. **One change**, 14 tasks, full flow.

### Accepted (Christoph, gate P 2026-12-03: Q1–Q6)

Q1 to Q6 were proposed for gate P and accepted by Christoph on 2026-12-03 ("All good"), Q3 with the rename he asked about.

**Q1. Core function names and the host's methods.** Accepted by Christoph on 2026-12-03: a new file `src/core/actions/run.ts` next to `actions.ts` (which holds the action model and the built-ins, so the run helpers get their own file):
- `appendedText(reply: string, selection: string): string`: today's `processText`, body unchanged (empty for a blank reply; else `'\n' + reply.trim().replace(selection, '').trim() + '\n'`). Used for the preview and the insert, as today.
- `actionPrompt(action: CopilotAction, selection: string): string`: `action.prompt + (selection ? '\n\n' + selection : '')`.
- `inlineEditAction(instruction: string, mode: InlineEditMode, model: string): CopilotAction`: name `Inline edit`, icon `✏️`, the three-line system prompt, `replaceSelection: mode === 'replace'`.
- `actionCommandId(action: CopilotAction): string`: `'copilot-' + action.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')`.
- `InlineEditMode = 'replace' | 'append'` moves to `run.ts`; `inline-edit-popup.ts` imports it from core (ui → core is allowed).

`EditorActionsHost`:
```ts
interface EditorActionsHost {
  runtime(): RuntimeManager<CopilotSession> | null;
  actionSettings(): ActionSettings;        // settingsStore.get('actions')
  availableModels(): CatalogModel[];
  refreshEditors(): void;                  // app.workspace.updateOptions()
  readonly log: Log;                       // logger.forSource('editor-actions')
}
```
`EditorActions` public surface: `constructor(app: App, host: EditorActionsHost)`, `run(editor, action): Promise<void>` (today's `executeAction`), `openInlineEdit(editor): void`, `openPalette(editor): void`, `onKeydown: (event: KeyboardEvent) => void` (an arrow property, so it can be registered as is), `abortAll(reason?: unknown): void`. Getters read the host per call, so a settings change or a new model catalog applies as today. Alternative: pass the plugin and read its fields; rejected by pick 2.

**Q2. Where the Escape listener is registered.** Accepted by Christoph on 2026-12-03: `main.ts` keeps `this.registerDomEvent(activeDocument, 'keydown', this.editorActions.onKeydown)`. Obsidian removes it on unload, exactly as today; the class needs no `Component` and no dispose. Alternative: the class registers it itself; it would need the plugin (or a `register` callback) and its own cleanup, which widens the host for no gain.

**Q3. Which helpers move.** Accepted by Christoph on 2026-12-03: `EditorWithCm` and `disconnectSession` move into `editor-actions.ts` (only the flow uses them; `disconnectSession` stays a module-level function so the background disconnect and its log line are unchanged). `WorkspaceWithEditorMenu` stays in `main.ts` with the editor menu. On the move (task 4.1, not in a `git mv` commit) `EditorWithCm` is renamed `EditorWithCodeMirror` and gets a one-line comment: Obsidian's public `Editor` type does not declare the CodeMirror 6 `EditorView` it wraps; at runtime a Markdown editor has it as `cm`, so the flow casts to reach it (spinner, tracker, diff, popup position). Type name only; no behaviour change.

**Q4. Task-group order.** Accepted by Christoph on 2026-12-03, each group leaving `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` green:
1. Tests first, against today's code, through entry points that survive the move (`plugin.executeAction`, the commands `onload` registers).
2. Pure moves: renames with `git mv` plus import-path updates only (four CodeMirror files; `sessionPolicy.ts`), each in its own commit; then the `chatTypes.ts` removal.
3. The core functions in `run.ts` with their tests (main.ts calls them; no flow move yet).
4. `EditorActions` and `action-modal.ts`, then `main.ts` wiring, then the test fixtures.
5. Docs and the final checks.

**Q5. Lint coverage of `src/ui/editor/`.** The `src/ui/**/*.ts` glob and `folderOf` already cover nested folders, so no config change. Accepted by Christoph on 2026-12-03: add one fixture, `tests/fixtures/architecture/src/ui/editor/forbidden.ts`, with one adapter import and one SDK import to `tests/architecture-rules.test.cjs`'s forbidden cases, so a nested ui folder is shown to be checked. Cost: one fixture file and two expected errors.

**Q6 (new). How tests built without `onload` reach `EditorActions`.** Many tests create the plugin with `Object.create(Plugin.prototype)` and never run `onload`, yet call `executeAction`, `onRuntimeLost` and `onunload`. Accepted by Christoph on 2026-12-03: a lazy getter `editorActions` on `CopilotPlugin`, like `logger` and `activeNote` today (`this.editorActionsInstance ??= new EditorActions(this.app, host)`), with a host of closures over `this`. `onRuntimeLost` and `onunload` call `this.editorActionsInstance?.abortAll(…)`, so they create nothing. The two test lines that read the flow's state change to `plugin.editorActions.onKeydown({ key: 'Escape' })` and an assertion on `plugin.editorActions.running` (a read-only count of running actions, 0 when none); the hand-made `escapeHandler`, `abortControllers` and `pendingDiffReview` in `createActionPlugin` and the `plugin.abortControllers = []` lines elsewhere go. Alternative: create the instance in `onload` and have the tests call `onload` or set the field by hand; that changes far more test code than pick 4 allows.

### Libraries

None added or removed.

### Log points

No new log points; none changed or removed. Source `editor-actions` throughout; nothing new to redact (the details are error messages, as today).

| Level | Text | Details | Old place | New place | Test |
| --- | --- | --- | --- | --- | --- |
| warn | `Action ended:` | `result.error` (the crash reason) | `src/main.ts:807` | `src/ui/editor/editor-actions.ts`, `run()` after the turn | new in 1.4 (crash during an action) |
| error | `Copilot SDK error:` | `result.error` (failed or inactive turn) | `src/main.ts:810` | same, after the turn | existing, `tests/chat-turns.test.cjs:724` |
| warn | `Action not run:` | `error.message` (`RuntimeNotRunning`) | `src/main.ts:817` | same, `catch` | new in 1.4 (no CLI) |
| error | `Copilot SDK error:` | the thrown error | `src/main.ts:820` | same, `catch` | new in 1.4 (`createSession` throws) |
| error | `Error disconnecting session:` | the thrown error | `src/main.ts:834` | same, `finally` | new in 1.4 (`disconnect` rejects) |

### Evidence table: requirements the move touches

"Existing" tests already pass on today's code and must keep passing; "new" tests are written in group 1 against today's code and then follow the move. Planned places are approximate.

| Requirement (`openspec/specs/editor-actions/spec.md`) | Today | Planned | Test |
| --- | --- | --- | --- |
| An editor action has no fixed time limit (:9) | `src/main.ts:797` (`runTurn`) | `ui/editor/editor-actions.ts` `run()` | existing, chat-turns :752, :770 |
| Cancel stops the editor action on the CLI (:20) | `main.ts:220`, `:259`, `:760` | `editor-actions.ts` `onKeydown`, `run()`; `main.ts` `registerDomEvent` | existing, chat-turns :736 (fixture line changes, Q6) |
| A failed or cancelled editor action changes nothing (:28) | `main.ts:805` to `:823`, `:847` | `editor-actions.ts` `run()` | existing, chat-turns :710, :1112 |
| The action palette runs an action (:101) | `main.ts:131`, `:312` | `ui/editor/action-modal.ts`; `main.ts` command → `openPalette` | new 1.3 (command registered, chosen action runs); manual check |
| Each action is also a command (:109) | `main.ts:704` | `main.ts` loop with `actionCommandId` from `core/actions/run.ts` | new 1.3 (id and name per action, callback runs it); new 3.1 (slug) |
| The default model applies to actions without their own model (:78) | `main.ts:790` (`model: action.model \|\| …defaultModel`), `:664` (inline-edit default in `showInlineEditPopup`) | `editor-actions.ts` `run()`, `openInlineEdit`, via `host.actionSettings()` | existing, settings-baseline :284 ("Action without its own model" and, at :299, "Action with its own model"), settings-tab :254; inline-edit default: new 1.3 |
| An action runs in its own session (:117) | `main.ts:788`, `:797`, `:832` | `editor-actions.ts` `run()`, `actionPrompt` | existing, chat-turns :1678, model-catalog :301 |
| Without a connection an action sends nothing (:134) | `main.ts:716`, `:815` | `editor-actions.ts` `run()` | existing, chat-turns :891, :1014, :1141 |
| A running action shows a streaming preview (:142) | `main.ts:756` to `:774` | `editor-actions.ts` `run()`, `appendedText` | new 1.2 (fake spinner: shown at the selection end, text grows per chunk, hidden at the end; note unchanged until done) |
| Append mode inserts the result below the selection (:155) | `main.ts:879` to `:889`, `:900` | `editor-actions.ts`, `appendedText` | existing, chat-turns :697; new 3.1 (`appendedText`) |
| Replace mode asks to keep or undo (:164) | `main.ts:859` to `:877` | `editor-actions.ts` `run()` | new 1.1 (stub `showInlineDiff`: keep replaces the range, undo leaves it, notices; Escape during the review aborts nothing) |
| The result follows edits (:177) | `main.ts:742`, `:850` | `editor-actions.ts` `run()` | new 1.2 (stub tracker: the insert and the diff use the tracked range; the range is released) |
| Inline edit asks for an instruction (:190) | `main.ts:644` to `:690` | `editor-actions.ts` `openInlineEdit` | new 1.3 (stub popup: opened at the selection with the catalog and the default model; a second open dismisses the first) |
| Inline edit runs like an action (:207) | `main.ts:665` to `:681` | `editor-actions.ts`, `inlineEditAction` | new 1.3 (submit in both modes runs an action with the fixed system prompt and chosen model); new 3.1 (`inlineEditAction`) |

## Risks / Trade-offs

- [A mock keyed by an old path silently loads the real module] → `@codemirror/view` and `@codemirror/state` are in node_modules and load under node, so a stale key does not fail by itself: the real module loads in its place. Mitigation: the group-1 stubs record their calls and the tests assert they were called, so a stub that is no longer reached fails those tests; tasks 2.1 and 4.3 each end with a grep showing no old mock key is left in `tests/`. Group 2 updates the keys in the same commit as the rename.
- [A stub is registered under one specifier but the module is imported under another] → `loadSource` (`tests/helpers/load-source.cjs`) matches mocks by the import specifier as written in the importing file. After group 4, `main.ts` imports `./ui/editor/spinner-plugin` (and the other editor modules it still needs, e.g. for `registerEditorExtension`) while `editor-actions.ts` imports `./spinner-plugin`, `./inline-diff-view`, `./request-position-tracker` and `./inline-edit-popup`. Task 4.3 registers each stub under every specifier actually imported, all pointing to the same stub object.
- [The lazy getter creates `EditorActions` in tests that never ran `onload`] → it only reads the host through closures; no listener is registered outside `onload`.
- [`git mv` plus import edits in one commit hides the rename] → the edits in those commits are import paths only, so git still detects the renames; content edits come in later commits.
- [The integration tests are not in CI] → group 2 updates their `loadSource` path; VERIFY runs `node --check` on them and, where the CLI is installed, `npm run test:integration`.

## Migration Plan

No data or settings migration. Rollback is reverting the branch.
