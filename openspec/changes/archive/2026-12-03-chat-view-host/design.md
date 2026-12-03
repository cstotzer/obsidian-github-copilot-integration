# Design

## Context

See proposal.md (Why). Today, on `release/1.5` at `6f73e09`:

- `src/chatView.ts` (1352 lines) imports `type CopilotPlugin from './main'` (:2) and keeps it as the field `plugin: CopilotPlugin` (:69, set in the constructor :119). Its other imports (:1 to :34) are Obsidian, core and `./ui/…`; no adapter. It reads these plugin members: `logger.forSource` (sources `chat-session`, `tool-permissions`, `conversation-history`, `vault-context`), `availableModels`, `runtime`, `activeNote` (`onChange`, `current`, and as the `prepareContext` port), `canReadNote`, `vaultTools` (`tools()`, `agents()`, `writesEnabled`, `undoNotes`, `journal`), `settingsStore` (`get('chatSession')`, `subscribe('vaultTools', …)`), `conversations` (`summaries`, `saveIndex`, `save`, `rename`, `recordSession`), `chatData`, and the fan-outs `messagesRemoved`, `refreshChatTitles`, `deleteConversation`, `reportConversationSaveFailure`.
- `src/main.ts` (825 lines) holds the chat views' registry: `getChatViews` (:536, leaves of `VIEW_TYPE_COPILOT_CHAT` filtered with `instanceof CopilotChatView`), `withChatView` (:492), `activateChatView` (:571), `toggleChatView` (:592), `toggleVerboseTranscript` (:485) and the per-view loops `closeChatSessions` (:407, the runtime's `beforeStop` :355), `updateChatModelSelectors` (:543, from `clearModels` :443 and `fetchModels` :471), `onRuntimeLost` (:479, also aborts the editor actions), `deleteConversation` (:507, store delete, notice, `sessionCleanup.run()`, logs "Could not delete the conversation"), `messagesRemoved` (:527), `refreshChatTitles` (:532), the retention `beforeDelete` (:647) and `retentionProtectedIds` (:661). It also holds `WorkspaceWithEditorMenu` (:65), the `editor-menu` handler (:298) and `sendSelectionToChat` (:605), which uses `selectionLines` from `src/adapters/obsidian/active-note.ts` (:71).
- `sendSelectionToChat` takes `getLeavesOfType(VIEW_TYPE_COPILOT_CHAT)[0].view as CopilotChatView` without the `instanceof` filter every other path uses.
- Tests build views with `Object.create(CopilotChatView.prototype)` and set `chat.plugin = { … }` (chat-turns `createChat` :200 and ~45 more `chat.plugin.…` lines), or call `new CopilotChatView({}, fakePlugin)` with partial fakes (chat-turns :1300, :1798, :1807) or a real plugin (settings-plugin :69, :360, :371; conversation-baseline :73; settings-tab :242; settings-baseline :123). Plugin tests built with `Object.create(Plugin.prototype)` override `plugin.getChatViews` (plugin-load :141, settings-tab :764, chat-turns :2880, :2890, :3149, :3420) and `plugin.activateChatView` (plugin-load :142, chat-turns :3617), and call `plugin.toggleVerboseTranscript()` (chat-turns :1312), `plugin.sendSelectionToChat(…)` (:3619), `plugin.deleteConversation` (:2884, :2896), `plugin.messagesRemoved` (:3150) and `plugin.onRuntimeLost` (:1155, which stubs `app.workspace.getLeavesOfType`).
- `loadSource` matches mocks by the import specifier as written in the importing file (`flat-modules`, lesson F2). Tests key the view's stubs as `./ui/chat/chat-input`, `./core/turn/run-turn`, `./core/chat-session/session-manager`, `./ui/settings/confirm-modal`, and the view itself as `./chatView`.
- `eslint.config.mjs` :111 says "src/main.ts (composition root) and the flat modules in src/: unrestricted." `folderOf` in `eslint-rules/folder-boundaries.mjs` maps any file directly in `src/` to "unrestricted", so `ui → main.ts` is not checked. `tests/architecture-rules.test.cjs` lists `src/session-policy.ts` and `src/main.ts` as allowed fixtures, and `src/adapters/sdk/allowed.ts` imports `../../session-policy`.

Platform differences: none. Nothing here touches the transport, CLI discovery or paths.

## Goals / Non-Goals

**Goals:**
- Every moved line behaves as before; the existing tests pass with no changed assertion. Their mocks and access paths change, and the view's fakes are reshaped to the new host (pick 10, amended by Christoph at gate P).
- `src/ui/chat/chat-view.ts`, `chat-view-host.ts`, `chat-views.ts` and `send-selection.ts` pass `npm run lint` under the `ui` rules and import neither an adapter nor `main.ts`.
- `src/` holds only `adapters/`, `core/`, `ui/` and `main.ts`, and the lint keeps it so.
- Moves are readable in history: the rename in a commit of its own.

**Non-Goals:**
- Splitting the view (`chat-view-split`). The host is shaped so that change can hand parts of it to controllers, but this change does not.
- Removing the plugin members the host reads; `CopilotPlugin` keeps them, typed as today.

## Decisions

### Accepted (Christoph, BRIEF thread 2026-12-03, picks 1–11)

Christoph wrote on 2026-12-03 at 22:02Z "Looks good to me, to changes it is. Your picks are reasonable" about picks 1 to 11. Picks 6 to 9 belong to `chat-view-split` and are listed only so this change does not block them.

1. **Two changes.** This one, `chat-view-host`: the host, the move, the registry and menu out of `main.ts`, the lint guard. `chat-view-split` follows with the controllers. Both full flow with no spec delta.
2. **Narrow host.** A `ChatViewHost` interface in `src/ui/chat/chat-view-host.ts` holds only what the view uses, typed with core types only. `main.ts` builds it (its shape: Q1, built from closures as accepted at gate P). The view no longer imports `./main`.
3. **Chat views registry** in `src/ui/chat/chat-views.ts`: listing, the active-else-first lookup, open and toggle, and the per-view loops (delete, messages removed, titles, runtime loss, session reset, model selectors, verbose toggle, the retention `beforeDelete` and protected ids). `main.ts` keeps one instance (Q2).
4. **"Send to Copilot Chat"** and `sendSelectionToChat` move to `src/ui/chat/send-selection.ts`, built on the registry. `main.ts` keeps one register call (Q3).
5. **Lint guard** on `src/*.ts` except `src/main.ts`, a fixture case in `tests/architecture-rules.test.cjs`, the comment at `eslint.config.mjs:111` updated. No size cap.
6. (`chat-view-split`) The view's target is under about 450 lines, as a guide.
7. (`chat-view-split`) Controllers: send flow (with Edit and Regenerate glue), conversations, note links and Insert, context, input glue, message list.
8. (`chat-view-split`) A `ChatRunState` in `core/chat/` owns the running state.
9. (`chat-view-split`) Controllers talk through callbacks and the shared run state, no events.
10. **Tests.** Assertions stay unchanged; only mocks and access paths change, and VERIFY checks that diff. No test is deleted without a replacement.
    *Amended by Christoph at gate P on 2026-12-03 (22:18Z), with Q1 (b):* the view's fakes may be reshaped to the new host (a fake host from `tests/helpers/fake-chat-host.cjs` instead of a fake plugin object). **Assertions still do not change**, no test is deleted without a replacement, and VERIFY checks that the test diff changes no assertion.
11. **Logging.** No new log point; every line keeps its source and text. "Could not delete the conversation" moves to the registry; every chat view line moves with the file (table below).

### Accepted at gate P (Q1–Q6)

Christoph answered gate P on 2026-12-03 at 22:18Z: "so Q1 one trades better design against more tests to update? I'd go with the better design. rest OK". Q1 is accepted as option (b), the closure host, not the proposed (a); Q2 to Q6 are accepted by Christoph on 2026-12-03 as proposed, with their text kept below.

**Q1. The host's shape. Accepted by Christoph on 2026-12-03: (b), a host built from closures, field `host`.**

`ChatViewHost` in `src/ui/chat/chat-view-host.ts` declares what the view needs, named for the view rather than after plugin members, typed with core types only:

```ts
export interface ChatViewHost {
  chatData(): ChatData;
  conversations(): Pick<ConversationStore, 'save' | 'saveIndex' | 'rename' | 'summaries' | 'recordSession'>;
  runtime(): RuntimeManager<CopilotSession> | null;
  activeNote(): ActiveNotePort;
  models(): readonly CatalogModel[];
  vaultTools(): Pick<VaultTools, 'tools' | 'agents' | 'writesEnabled' | 'undoNotes' | 'journal'> | null;
  log(source: string): Log;                          // logger.forSource(source)
  chatSession(): ChatSessionSettings;                // settingsStore.get('chatSession')
  onVaultToolsChange(listener: () => void): () => void; // settingsStore.subscribe('vaultTools', …)
  canReadNote(path: string): boolean;
  deleteConversation(id: string): Promise<boolean>;
  messagesRemoved(id: string, options: { reset: boolean }): void;
  refreshChatTitles(): void;
  reportConversationSaveFailure(): void;
}
```

- **Live reads.** Everything that can change after the view is built is a function read per call: the runtime, the model catalog (a new array assigned by `fetchModels` is seen on the next read), the vault tools, the conversation store, the chat data, the active-note port (built lazily by the plugin) and the settings. So behaviour stays exactly as today, where the view read `this.plugin.<member>` each time.
- **Narrowed settings.** The view reads only `chatSession()` and `onVaultToolsChange(listener)`, so it no longer sees a `SettingsStore` and the earlier `ChatViewSettings` structural type is not needed. `ChatSessionSettings` comes from core.
- **Loggers per source.** `log(source)` replaces `logger.forSource(source)`; the sources (`chat-session`, `tool-permissions`, `conversation-history`, `vault-context`) and every line's text stay the same.
- **Fan-outs stay functions:** `deleteConversation`, `messagesRemoved`, `refreshChatTitles`, `reportConversationSaveFailure`, `canReadNote`.
- **Built in one place.** `main.ts` gets a method `chatViewHost(): ChatViewHost` that returns closures over `this` (`runtime: () => this.runtime`, `models: () => this.availableModels`, `log: (source) => this.logger.forSource(source)`, `chatSession: () => this.settingsStore.get('chatSession')`, `onVaultToolsChange: (listener) => this.settingsStore.subscribe('vaultTools', () => listener())`, `deleteConversation: (id) => this.deleteConversation(id)`, and so on), like the `editorActions` getter does today. `registerView(VIEW_TYPE_COPILOT_CHAT, (leaf) => new CopilotChatView(leaf, this.chatViewHost()))`. Because each closure reads `this.<member>` per call, a test that replaces `plugin.availableModels`, `plugin.deleteConversation` or `plugin.conversations` after the view exists still reaches the view.
- **The view never sees the plugin object.** Its field `plugin: CopilotPlugin` becomes `host: ChatViewHost`; the `./main` import goes.
- **Tests.**
  - Tests that build a view on a real plugin call `new CopilotChatView({}, plugin.chatViewHost())`: conversation-baseline :73, settings-baseline :123, settings-plugin :69, :360, :371, settings-tab :242. Tests that build the view with `Object.create` on a real plugin object (`Object.create(Plugin.prototype)`) set `chat.host = plugin.chatViewHost()`: model-catalog :90 and plugin-data :68. These two set plugin members (`availableModels`, `settingsStore`, `conversations`) on the plugin, which the closures read live, so the real builder serves them better than a fake.
  - A new helper `tests/helpers/fake-chat-host.cjs` exports `fakeChatHost(values)`: a `ChatViewHost` built from a few values with defaults, whose functions read a mutable backing object exposed as `host.values`. The backing keys keep today's plugin member names (`runtime`, `logger`, `activeNote`, `canReadNote`, `availableModels`, `vaultTools`, `conversations`, `chatData`, `settingsStore`, `messagesRemoved`, `refreshChatTitles`, `deleteConversation`, `reportConversationSaveFailure`), so moving a fake is mechanical: `chat.plugin = { … }` → `chat.host = fakeChatHost({ … })`, `new CopilotChatView({}, { … })` → `new CopilotChatView({}, fakeChatHost({ … }))`, and a mid-test `chat.plugin.X = v` (the five `availableModels` assignments, `conversations`, `logger`, `messagesRemoved`, `refreshChatTitles`, `deleteConversation`, `canReadNote`, `chatData`, `settingsStore`, `runtime`, `reportConversationSaveFailure`) → `chat.host.values.X = v`. Used in `createChat` (chat-turns :200) and the other `chat.plugin = { … }` fakes in chat-turns (:555, :673, :837, :1823), and the partial fakes at chat-turns :1300, :1798, :1807.
  - Pick 10 as amended: the fakes change shape; no assertion changes, no test is deleted without a replacement, and VERIFY checks the test diff for changed assertions.

Rejected alternative, (a) plugin-shaped members (`readonly runtime`, `readonly availableModels`, `logger.forSource`, `settingsStore.get/subscribe`, …), with `main.ts` passing `this` and only `chat.plugin` → `chat.host` renamed in the tests. It kept every fake's shape and so the smallest test diff, but the host would have mirrored the plugin's names and the object behind it would have been the whole plugin at runtime. Christoph chose (b) at gate P: the better design is worth the larger test edit, which the fake host helper keeps mechanical and the assertion check keeps safe.

**Q2. The registry's shape, and what stays on `CopilotPlugin`. Accepted by Christoph on 2026-12-03, as proposed:**

```ts
export interface ChatViewsHost {
  workspace(): Workspace;                 // this.app.workspace, read per call
  deleteStored(id: string): Promise<boolean>; // this.conversations.delete(id)
  cleanUpSessions(): void;                // void this.sessionCleanup?.run()
  conversationLog(): Log;                 // this.logger.forSource('conversation-history')
}
export class ChatViews {
  constructor(host: ChatViewsHost);
  list(): CopilotChatView[];              // today's getChatViews
  firstLeafView(): CopilotChatView | undefined; // the first chat leaf's view, unfiltered (send selection, as today)
  activate(): Promise<void>; toggle(): Promise<void>;
  withView(act: (view: CopilotChatView) => void): Promise<void>;
  toggleVerbose(): void;
  deleteConversation(id: string): Promise<boolean>;
  messagesRemoved(id: string, options: { reset: boolean }): void;
  refreshTitles(): void;
  endRunningTurns(reason: string): void;
  resetSessions(): Promise<void>;         // today's closeChatSessions
  populateModelSelects(): void;           // today's updateChatModelSelectors
  leaveConversations(ids: readonly string[]): Promise<void>; // retention beforeDelete
  heldConversationIds(): string[];        // the per-view part of retentionProtectedIds
}
```

- No view factory: `registerView` stays in `main.ts` (it needs the plugin), and the registry only finds views; it imports `CopilotChatView` and `VIEW_TYPE_COPILOT_CHAT` from `./chat-view`.
- Every host member is read per call, so tests that set `plugin.logger`, `plugin.conversations` or `plugin.sessionCleanup` after the registry exists still work (chat-turns :2873 sets `logger` after its view stub).
- `deleteConversation` moves whole (leave every view, store delete, notice, titles, cleanup), so the `catch` and its log line move with it (pick 11).
- `main.ts` gets a lazy getter `chatViews` (`this.chatViewsInstance ??= new ChatViews({...closures over this})`), like `editorActions`, because many tests build the plugin without `onload`.
- `CopilotPlugin` keeps one-line delegates only where the view's host needs them: `deleteConversation`, `messagesRemoved`, `refreshChatTitles` (and `reportConversationSaveFailure`, which stays a plugin method: it owns the once-per-run flag). `onRuntimeLost` stays in `main.ts` (it also aborts the editor actions) and calls `this.chatViews.endRunningTurns(reason)`. `retentionProtectedIds` stays in `main.ts` (it adds the saved current id) and takes the views' ids from `heldConversationIds()`. `getChatViews`, `withChatView`, `activateChatView`, `toggleChatView`, `toggleVerboseTranscript`, `updateChatModelSelectors`, `closeChatSessions` and `sendSelectionToChat` leave the plugin; the commands and the runtime's `beforeStop` call the registry.
- Test access paths: `plugin.getChatViews = () => v` → `plugin.chatViews.list = () => v`; `plugin.activateChatView = …` → `plugin.chatViews.activate = …`; `plugin.toggleVerboseTranscript()` → `plugin.chatViews.toggleVerbose()`. The settings tab does not call any of them (grep: no `src/ui/settings/` use).
- Alternative: keep every old method as a delegate so no test path changes. Rejected: `main.ts` would keep nine methods that only forward, and tests overriding `plugin.getChatViews` would no longer reach the loops (which call `this.list()`), so those tests would pass vacuously or fail anyway.

**Q3. `selectionLines`. Accepted by Christoph on 2026-12-03, as proposed: `main.ts` passes it in.** `send-selection.ts` exports `WorkspaceWithEditorMenu`, `sendSelectionToChat(views, selection, view, lines)` and `sendSelectionMenu(views, selectionLines): (menu, editor, view) => void`. `main.ts` keeps the one register call: `this.registerEvent((this.app.workspace as unknown as WorkspaceWithEditorMenu).on('editor-menu', sendSelectionMenu(this.chatViews, selectionLines)))`. `ui` never imports `adapters/obsidian/active-note.ts`, and nothing moves or is copied. `sendSelectionToChat` keeps today's lookup through `firstLeafView()` (unfiltered), so behaviour and the chat-turns :3617 test (a plain view object) stay as they are. Alternative: move the line arithmetic to a core function on two cursor positions used by the adapter and `ui`; cleaner, but it touches the adapter and its tests for no behaviour gain. Rejected for this change.

**Q4. Order of moves. Accepted by Christoph on 2026-12-03, as proposed**, each task group leaving `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` green:
1. Tests first, against today's code, through entry points that survive the move (the `onload` commands and ribbon, the `editor-menu` handler `onload` registers, the plugin's fan-outs).
2. The host, with the view still in `src/`: add `chat-view-host.ts` and the fake host helper, the view takes `ChatViewHost` (field `host`) built by `main.ts`'s `chatViewHost()` from closures (Q1), the `./main` import goes; tests move their fakes to the fake host helper or `plugin.chatViewHost()`.
3. The move: `git mv src/chatView.ts src/ui/chat/chat-view.ts` alone in one commit (the tree does not build between the two commits), then a commit with only import paths and mock keys.
4. The registry and the menu, `main.ts` wiring, test access paths.
5. The lint guard.
6. Docs and checks.

**Q5. Test mocks after the move. Accepted by Christoph on 2026-12-03, as proposed:** after task 3.2, `chat-view.ts` imports `./chat-input`, `../../core/turn/run-turn`, `../../core/chat-session/session-manager`, `../settings/confirm-modal`, and `main.ts`, `chat-views.ts` and `send-selection.ts` import the view as `./ui/chat/chat-view` and `./chat-view`. Every stub is registered under each specifier actually imported, all pointing to the same object; the loaded view module goes under both `./ui/chat/chat-view` and `./chat-view`, so the registry's `instanceof CopilotChatView` checks the same class the tests build with `Object.create(CopilotChatView.prototype)`. Guards against a stale key silently loading the real module (lesson F1): `grep -rnE "chatView\.ts|/chatView'" src tests tests-integration` is empty afterwards (narrowed to the module paths at gate P, finding F1: `tests/plugin-data.test.cjs` keeps its local helper `chatView(plugin)`, and `src/main.ts` a local `chatView` until task 4.2; the comments in `tests/helpers/fake-chat-input.cjs` and `tests/helpers/active-note-stub.cjs` are renamed with the other paths); chat-turns :1149 (onRuntimeLost ends every view's turn) fails if the registry sees a different class, because its views would be filtered out; the fake chat input and confirm-dialog tests assert the stub was used (`chat.input.focused`, `confirmAsked`).

**Q6 (new). `ui`, `core` and `adapters` may not import `src/main.ts`. Accepted by Christoph on 2026-12-03, as proposed: yes, in the lint-guard task.** Once the guard leaves `main.ts` as the only file directly in `src/`, `folderOf` can map it to an `entry` layer that no other layer may import. This makes Goal 2 ("imports neither an adapter nor `main.ts`") a lint rule instead of a review item. Cost: a few lines in `folder-boundaries.mjs`, one forbidden fixture line per layer, and the `src/adapters/sdk/allowed.ts` fixture's import of `../../session-policy` goes (that flat fixture becomes a guard fixture). Alternative: leave `→ main.ts` unchecked as today and rely on review.

### Libraries

None added or removed.

### Log points

No new log points; none changed or removed. Nothing new to redact.

| Level | Text | Source | Details | Old place | New place | Test |
| --- | --- | --- | --- | --- | --- | --- |
| error | `Could not delete the conversation` | `conversation-history` | `{ id }`, the error | `src/main.ts:514` (`deleteConversation`) | `src/ui/chat/chat-views.ts` `deleteConversation` | existing, chat-turns :2888 |
| debug | `Prompt history built` | `chat-session` | `{ entries }` | `src/chatView.ts:223` | `src/ui/chat/chat-view.ts`, same method | existing, chat-turns :2470 |
| info | `Switched conversation` | `conversation-history` | `{ id, messages }` | `src/chatView.ts:669` | same | existing, chat-turns :2525 |
| debug | `Tool path not found` | `chat-session` | `{ path }` | `src/chatView.ts:935` | same | existing, chat-turns :1417 |
| debug | `Note link opened` | `chat-session` | `{ kind, newTab, linktext }` | `src/chatView.ts:941` | same | existing, chat-turns :1381, :1407 |
| error | `Could not open note` | `chat-session` | `{ linktext }`, the error | `src/chatView.ts:943` | same | existing, chat-turns :1423 |
| warn | `Reply ended:` | `chat-session` | `result.error` | `src/chatView.ts:1184` | same | new 1.2 |
| error | `Error sending message:` | `chat-session` | `result.error` | `src/chatView.ts:1186` | same | existing, chat-turns :677 |
| error | `Could not save the conversation` | `conversation-history` | `{ id }`, the error | `src/chatView.ts:1309` | same | existing, chat-turns :1269 |
| debug | `Verbose transcript on` / `off` | `chat-session` | — | `src/chatView.ts:1319` | same | existing, chat-turns :1297 |

The `chat-session`, `tool-permissions` and `vault-context` loggers the view passes to the session manager, the queue, the approval cards and `prepareContext` keep their sources (`host.log(…)` with the same names).

### Evidence table: requirements the move touches

"Existing" tests pass on today's code and must keep passing with only mock and access-path edits; "new" tests are written in group 1 against today's code, then follow the move. Planned places are approximate.

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| chat-session "The chat opens from the ribbon and commands" (:143) | `src/main.ts:212`, `:221`, `:229`, `:571`, `:592` | `main.ts` ribbon and commands → `ui/chat/chat-views.ts` `activate`, `toggle` | new 1.1 (ribbon and "Open chat" open the right leaf, or focus the existing one; "Toggle chat" detaches every chat leaf, or opens one) |
| chat-session "The user switches the transcript between compact and verbose" (:472) | `main.ts:238`, `:485` | `chat-views.ts` `toggleVerbose` | existing, chat-turns :1305 (path changes) |
| conversation-history "The user finds an earlier conversation in the history", "The user renames a conversation" (:230, :272): the commands | `main.ts:247` to `:265`, `:492` | `chat-views.ts` `withView` | existing, plugin-load :134 (path changes) |
| conversation-history "The user renames a conversation" (:272): every view's title | `main.ts:532` | `chat-views.ts` `refreshTitles`; plugin delegate | new 1.2 (two views: both refresh) |
| conversation-history "The user deletes a conversation", "Deleting the conversation on screen shows another" (:310, :347) | `main.ts:507` | `chat-views.ts` `deleteConversation`; plugin delegate | existing, chat-turns :2873, :2888 (path changes) |
| conversation-history "The retention limit spares conversations in use and ones it cannot write" (:483) | `main.ts:647`, `:661` | `chat-views.ts` `leaveConversations`, `heldConversationIds` | existing, chat-turns :3427ff (path changes) |
| chat-controls "Edit removes the message and the ones after it…" (:114): every view | `main.ts:527` | `chat-views.ts` `messagesRemoved`; plugin delegate | existing, chat-turns :3145 (path changes) |
| runtime-connection "Running replies and actions end when the CLI stops unexpectedly" (:592) | `main.ts:479` | `main.ts` `onRuntimeLost` → `chat-views.ts` `endRunningTurns` | existing, chat-turns :1149 |
| runtime-connection "Reconnect restarts the connection…" (:189): chat sessions close first | `main.ts:355`, `:407` | `beforeStop` → `chat-views.ts` `resetSessions` | existing, model-catalog :239, :392; new 1.2 (two views both reset) |
| runtime-connection "The connection loads a model catalog" (:140): open chats update | `main.ts:443`, `:471`, `:543` | `chat-views.ts` `populateModelSelects` | existing, model-catalog :160 |
| vault-context "Selected text can be sent to the chat" (:39) | `main.ts:298`, `:605` | `ui/chat/send-selection.ts` `sendSelectionMenu`, `sendSelectionToChat` | existing, chat-turns :3617 (hand-off; path changes); new 1.2 (the menu item only with a selection; its click hands over the text, note and lines) |
| Every chat view behaviour (chat-session, chat-controls, conversation-history, vault-context) | `src/chatView.ts` | `src/ui/chat/chat-view.ts` | existing, every test that loads the view (mocks, the fake host or `plugin.chatViewHost()`, and `chat.host`; no changed assertion) |

## Risks / Trade-offs

- [A stub keyed by an old specifier silently loads the real module (lessons F1, F2)] → Q5: every stub under every specifier actually imported, one object each; grep for `chatView` in `tests/`; chat-turns :1149 fails if the registry's class differs from the tests'.
- [Reshaping the view's fakes makes a bigger test diff, which could hide a changed assertion] → the fake host helper keeps the backing values under today's plugin member names, so each edit is mechanical (`chat.plugin = {…}` → `chat.host = fakeChatHost({…})`, `chat.plugin.X = v` → `chat.host.values.X = v`); task 2.2 touches no assertion line, and VERIFY checks that the test diff changes no assertion (pick 10 as amended).
- [A closure reads a value once instead of per call, so a view misses a later change (a new model catalog, the vault tools after `onload`)] → every member that can change is a function called per use; the existing tests that replace the catalog or the vault tools after the view exists (chat-turns :1798, model-catalog :160) cover it.
- [`git mv` alone leaves a commit that does not build] → accepted for history; the next commit restores it, and the group ends green.
- [The lazy `chatViews` getter is created in tests that never ran `onload`] → it holds only closures; nothing is registered outside `onload`.
- [The guard breaks a later change that adds a file directly in `src/`] → intended; the lint message names `core/`, `adapters/` and `ui/` as the places to put it.
- [The integration tests] → none loads `chatView.ts` or `main.ts` (grep: only comments name `src/main.ts`), so they are unaffected.

## Migration Plan

No data or settings migration. Rollback is reverting the branch.
