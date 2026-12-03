# Design

## Context

See proposal.md (Why). Today, on `release/1.5` at `eb2e1ac`:

- `src/ui/chat/chat-view.ts` is 1352 lines. `CopilotChatView` holds about 30 state fields (:69 to :117) and about 80 methods. It reaches the plugin only through `ChatViewHost` (`host`, `chat-view-host.ts`), imports no adapter and not `main.ts`.
- Outside callers use 12 public methods: `chat-views.ts` calls `toggleVerbose`, `conversationDeleting`, `refreshTitle`, `messagesRemoved`, `endRunningTurn`, `resetSessions`, `populateModelSelect`, `heldConversationIds`; `main.ts` calls `openHistory`, `openRename`, `deleteCurrent` through `ChatViews.withView`; `send-selection.ts` calls `setContextAndFocus`.
- The running state is spread over five fields: `currentThreadId`, `turnThreadId`, `abortController`, `turnActive`, `regenerateBusy`. Each is written in several places (`show` :643, `loadSettings` :1295, `runTurnFor` :1090, :1170, `setTurnRunning` :1238, `setRegenerateBusy` :787). Busy for queueing (`isBusy` :759) is `queue.turnRunning || regenerateBusy`, and `queue.turnRunning` stays true until the turn's final save has finished, while `turnActive` ends in the `finally` before it (:1173 vs :1211, :1019).
- Tests reach about 70 view privates (see Q6). `createChat` (chat-turns :203) builds the view with `Object.create(CopilotChatView.prototype)` and sets each field by hand; five other helpers build it with `new CopilotChatView({}, host)` and call methods without `onOpen` (settings-plugin :72, settings-baseline :126, settings-tab :245, conversation-baseline :76 with `buildUI` stubbed, chat-turns :1812). No test runs the real `buildUI`.
- `loadSource` loads relative imports that are not stubbed for real and matches stubs by the specifier as written (lessons F1/F2 in `flat-modules`). New files in `src/ui/chat/` import `../settings/confirm-modal`, `../../core/turn/run-turn`, `../../core/chat-session/session-manager` and `./chat-input` with the same specifiers as the view, so today's mock keys cover them.

Platform differences: none. Nothing here touches the transport, CLI discovery or paths.

## Goals / Non-Goals

**Goals:**
- Every moved line behaves as before; the existing tests pass with no changed assertion.
- Six controllers and `ChatRunState`, each with direct tests where a flow is easier to test without the whole view.
- The view under about 450 lines, as a guide (pick 6). Estimate: about 470; see Q1.
- `chat-views.ts`, `send-selection.ts` and `main.ts` unchanged.
- The `/` menu and `@` mentions can later extend `PromptInput` and `SendFlow` without touching the view.

**Non-Goals:**
- Any behaviour change, including small DOM differences (for example an `aria-label` set earlier than today).
- Changing `ChatViewHost` or the existing helper modules (`message-edit.ts`, `message-regenerate.ts`, `queued-messages.ts`, `context-chips.ts`, `message-view.ts`, `chat-input.ts`, `toolbar.ts`, `status-line.ts`).

## Decisions

### Accepted (Christoph, BRIEF thread 2026-12-03, picks 6–11; pick 10 amended at B1 gate P 22:18Z)

Christoph wrote on 2026-12-03 at 22:02Z "Looks good to me, to changes it is. Your picks are reasonable" about picks 1 to 11, and amended pick 10 at B1's gate P at 22:18Z: "I'd go with the better design. rest OK".

6. **Target for the view:** under about 450 lines, as a guide, not a rule. If it ends above, design.md says why (Q1).
7. **Six plain controllers** in `src/ui/chat/`: send flow (with the Edit and Regenerate glue; DOM-free logic to `core/`), conversations, note links and Insert, context, input glue, message list. Each a class the view creates and ends in `onClose`. (When it is created: Q7, accepted by Christoph on 2026-12-03 ("All picks ok"), amends "creates in `onOpen`" to "built in the constructor".)
8. **One `ChatRunState` in `core/chat/`** owns the current thread id, the turn thread id, the turn's `AbortController`, `turnActive` and `regenerateBusy`, and is the only place that sets them. Its `onChange` drives Send/Stop, the model select and the running class. Direct tests.
9. **Controllers talk through callbacks and the run state, no events.** Each gets a deps object of callbacks plus the run state.
10. **Tests (amended).** Assertions stay unchanged. Mocks, fakes and access paths may change; VERIFY checks that diff. Each controller gets direct tests where a flow is easier to test without the whole view. No test is deleted without a replacement.
11. **Logging.** No new log point; every line keeps its source, level, text and details, and moves with its method (table below). The `chat-session`, `tool-permissions`, `vault-context` and `conversation-history` loggers stay the same sources, read through `host.log(source)`.

### Accepted at gate P (Christoph, 2026-12-03)

Christoph wrote "All picks ok" on 2026-12-03 at 23:00Z in the gate-P thread about Q1 to Q8 as proposed below, and about findings F1 to F3 of the review, which UPDATE-1 folds in (Q1 MessageList row and Q7 for F2, Q3 for F3, Q6 for F1). The change stays one change with 13 tasks.

**Q1. Controller cut and names. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")).

Every method of the view, by owner (line numbers at `eb2e1ac`). The new method name follows the arrow where it changes.

| Owner (field on the view) | Methods |
| --- | --- |
| `ChatRunState` (`run`, core) | the five state fields; `heldConversationIds` :577 → `heldThreadIds()` (the view keeps a delegate); the Send/Stop and running-class decisions of `setTurnRunning` :1225 and `updateRunningClass` :795 (as `onChange` changes, below) |
| `SendFlow` (`sendFlow`) | `handleSendMessage` :971 → `sendInput()`, `sendOrQueue` :998, `sendText` :1012, `playQueued` :1027 → `play(id)`, `renderQueueAndFollow` :1040, `renderQueue` :1047, `runTurnFor` :1052, `handleSendButtonClick` :1216 → `onSendButton()`, `handleAbort` :1254 → `abort()`, `endRunningTurn` :1247, `isBusy` :759 → `busy`, `regenerateLastReply` :764 → `regenerate(m)`, `setRegenerateBusy` :786, `editSentMessage` :800 → `edit(m)`; owns `queue` |
| `Conversations` (`conversations`) | `getCurrentThread` :544 → `current()`, `createNewThread` :549 → `createNew()`, `addEmptyThread` :563, `conversationDeleting` :587 → `deleting(id)`, `confirmDelete` :600, `deleteCurrent` :613, `leaveCurrent` :627 → `leave(trigger)`, `show` :642, `switchTo` :659, `refreshTitle` :673, `openHistory` :679, `openRename` :692, `rename` :699, `historyLog` :716, `messagesRemoved` :833, `saveConversation` :1299 → `save(id)`, `saveFailed` :1308 |
| `NoteActions` (`notes`) | `noteResolver` :189 → `resolver()`, `insertTarget` :859, `insertIntoDocument` :871 → `insert(text)`, `noteLinkOf` :908, `openNoteLink` :926 → `open(event)`, `previewNoteLink` :948 → `preview(event)` |
| `ChatContext` (`context`) | `activeNoteNow` :495, `trackActiveNote` :507, `contextSource` :515, `maxPromptTokens` :524, `refreshContextChips` :530 → `refresh()`, `setContextAndFocus` :1279 → `pin(selection)`, `clearSelectionContext` :1287 → `clearSelection()`, the chip row's three callbacks (:324 to :332) → `removeActive()`, `restoreActive()`, and the listeners of `onOpen` :238 to :244 → `start()`/`stop()`; owns `selection` (today `pendingSelectionContext`), `removedPath`, `lastActivePath`; new `prepare(selection, model)` wraps the `prepareContext` call of `runTurnFor` :1110 to :1120 |
| `PromptInput` (`prompt`) | `onInputKey` :382 → `onKey(key)`, `applyRecall` :407, `onInput` :415 → `onEdit()`, `takeBack` :424, `editQueued` :442, `putInInput` :821 → `put(text)`; the history build of `onOpen` :221 to :223 → `loadHistory(threads)`; owns `history`, `walk` |
| `MessageList` (`messageList`) | `renderMessages` :720 → `renderAll()`, `refreshRegenerate` :739, `renderMessage` :745, `showMessage` :842 → `show(message)`, `updateMessageContent` :893, `renderReply` :962, `scrollToBottom` :1270; the scroll listener and `ResizeObserver` of `buildUI` :294 to :307 → `attach(el)`; the `ResizeObserver` disconnect of `onClose` :249 → `detach()`, the message-view loop of `onClose` :263 → `destroy()`, the loop of `toggleVerbose` :1318 → `setVerbose(on)` (`detach` and `destroy` stay two calls at today's two places in `onClose`, Q7); owns `views` (today `messageViews`), `pinned`, `resize` (today `userMessageResize`) |
| The view | `constructor`, `onOpen`, `onClose`, `buildUI`, `renderContext` :150, `undoHost` :178, `populateModelSelect` :447, `updateModelSelectValue` :463, `defaultChatModel` :540, `resetSessions` :488, `loadSettings` :1293, `toggleVerbose` :1314, `isVerbose`, `showTodos` :1327, `modelName` :1332, `idleStatus` :1337, `updateIdleStatus` :1343, the model select's change handler :363, `renderRunState(change)` (new, from `setTurnRunning` and `updateRunningClass`), and the one-line delegates (Q4) |

Where a method serves several controllers, one owns it and calls the others through its deps:
- `show(thread)` (Conversations) sets the current thread through the run state and `chatData`, then calls `deps.shown(thread)`, in which the view renders the messages, the model select value, the todo list, the idle status and the chips in today's order, then refreshes the title itself. Same order as :646 to :651.
- `leave(trigger)` (Conversations) takes back the queue through `deps.takeBackQueue(trigger)` (PromptInput's take-back of SendFlow's queue), ends the prompt walk, denies the cards, asks SendFlow to `abort()` and closes the session, in today's order (:629 to :637).
- `messagesRemoved` (Conversations) resets the session, re-renders through `deps.renderMessages()` and the todo list through `deps.renderTodos(id)`.
- `runTurnFor` (SendFlow) uses MessageList (show, scroll, reply), ChatContext (`prepare`, `restoreSelection`), PromptInput (`record`), Conversations (`save`, `refreshTitle`) and the view's status line and context-use map, all through deps.
- The status line and the context-use map stay in the view (they serve the model select, `show` and the turn alike); SendFlow gets `statusLine()`, `idleStatus()` and `recordContextUse(threadId, use)`.
- The DOM handles `buildUI` creates (`messagesContainer`, `input`, `sendButton`, `modelSelect`, `chipRow`, `queueView`, `statusLine`, `todoList`, `toolbar`) stay fields of the view, and controllers read them through deps getters per call. A controller never caches a handle, so a test that replaces `chat.input` or `chat.messagesContainer` reaches every controller, and about 150 test lines keep their paths.
- The exported helpers move with their user: `FOLLOW_BOTTOM_PX`, `isNearBottom`, `nextPinned` to `message-list.ts`; `STARTING_TEXT` to `send-flow.ts`; `replyOutcome` to `core/chat/turn-messages.ts`. `chat-view.ts` keeps `VIEW_TYPE_COPILOT_CHAT` and re-exports nothing; tests load the helpers from their new module (path change only). `NoteActions` gets the hover source (`VIEW_TYPE_COPILOT_CHAT`) and the hover parent (the view) through deps, so it does not import `chat-view.ts` (no cycle).

Expected sizes: the view about 470 lines (about 110 of them are the six deps objects, which pick 9 puts in the view; without them it is about 360), `SendFlow` about 300 (with the turn at about 120), `Conversations` about 190, `MessageList` about 170, `ChatContext` about 130, `NoteActions` about 120, `PromptInput` about 110, `ChatRunState` about 110, `turn-messages.ts` about 80. If the view ends above 450, the deps objects are why, and moving them to a factory function in another file would only hide them.

Alternative considered: one file per method group with free functions on a shared state object. Rejected: it gives every function the whole state, which is what pick 9 rules out.

**Q2. The deps objects. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")). Each controller gets one deps object built in the view, plus the run state. The host goes in as the same `ChatViewHost` object, typed as a `Pick` of the members that controller uses, so no controller sees more of the plugin than it needs and no second host type exists. No controller gets the view or another controller; each callback names one action. Every callback reads the view's fields when it is called, never when the deps object is built (`save: (id) => this.conversations.save(id)`, not `save: this.conversations.save`), so a test that replaces a controller method or `chat.sessionManager` after construction still reaches every caller.

| Controller | Host slice (`Pick<ChatViewHost, …>`) | Callbacks and getters |
| --- | --- | --- |
| `SendFlow` | `runtime`, `models`, `log`, `messagesRemoved` | `sessions()` (the view's `sessionManager`), `input()`, `queueView()`, `currentThread()`, `isCurrent(id)`, `takeSelection()`, `restoreSelection(sel)`, `prepareContext(selection, model)`, `endWalk()`, `recordPrompt(text)`, `put(text)` (Edit), `hasDraft()`, `show(message)`, `refreshRegenerate()`, `renderReply(id, items)`, `updateMessageContent(id, content, streaming)`, `setContextLabels(id, labels)`, `scrollToBottom(force)`, `nearBottom()`, `save(id)`, `refreshTitle()`, `statusLine()`, `idleStatus()`, `recordContextUse(id, use)`, `confirm(options)` (`confirmDialog(this.app, …)`) |
| `Conversations` | `conversations`, `chatSession`, `deleteConversation`, `refreshChatTitles`, `reportConversationSaveFailure`, `log` | `data()` (the view's `settings`), `sessions()`, `app()`, `defaultModel()`, `modelName(id)`, `shown(thread)`, `takeBackQueue(trigger)`, `endWalk()`, `abort()`, `renderMessages()`, `renderTodos(id)`, `setTitle(text)` (the toolbar) |
| `NoteActions` | `log` | `app()`, `hoverParent` (the view), `hoverSource` (`VIEW_TYPE_COPILOT_CHAT`) |
| `ChatContext` | `activeNote`, `canReadNote`, `models`, `onVaultToolsChange`, `log` | `data()` (for `autoIncludeContext`), `currentModel()`, `chipRow()`, `input()` |
| `PromptInput` | `log` | `input()`, `queueLength()`, `takeAllQueued(trigger)`, `takeQueued(id)`, `renderQueue()`, `send()`, `abort()`, `hasSelection()`, `restoreSelection(sel)` |
| `MessageList` | — | `el()` (the view's `messagesContainer`), `queueEl()`, `currentThread()`, `renderContext()`, `listen(el, type, handler)` (the view's `registerDomEvent`), `insert(text)`, `edit(message)`, `regenerate(message)` |

The view's `renderContext()` keeps the approval card's `answer` (to `run.turnThreadId`), `chatInputBusy` (the input), `notes` (`this.notes.resolver()`) and `undo`; it stays in the view because every renderer, the queue view and the status line share it.

**Q3. `ChatRunState`. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")). `src/core/chat/run-state.ts`, no imports beyond core types:

```ts
export type RunChange = 'turn-started' | 'turn-ended' | 'stop-requested' | 'regenerate-busy' | 'current-thread';
export class ChatRunState {
  get currentThreadId(): string | null;
  get turnThreadId(): string | null;
  get turnActive(): boolean;
  get regenerateBusy(): boolean;
  get running(): boolean;           // turnActive || regenerateBusy: the running class, no Edit or Regenerate
  get hasTurn(): boolean;           // a turn's controller is set: the button stops instead of sending
  get stopRequested(): boolean;     // Stop was asked and the turn has not ended: the button is disabled
  setCurrentThread(id: string | null): void;
  startTurn(threadId: string): AbortSignal;  // new controller, turnThreadId, turnActive; clears stopRequested
  endTurn(signal: AbortSignal): void;        // clears controller and turnThreadId only when it is this turn's; turnActive off; clears stopRequested
  requestStop(): boolean;           // Stop: aborts a turn not yet aborted, sets stopRequested; true when it did
  abortTurn(reason?: unknown): void;// endRunningTurn and onClose: aborts a turn not yet aborted, without stopRequested
  setRegenerateBusy(on: boolean): void;
  heldThreadIds(): string[];        // current and turn ids, no nulls (retention, onClose)
  onChange(listener: (change: RunChange) => void): () => void;
}
```

- **`AbortController` in core:** yes. It is a standard global in Node and the browser, not an import, and the core lint forbids imports from Obsidian, the SDK, CodeMirror and Node modules only. `core/turn/run-turn.ts` already takes an `AbortSignal`. Alternative: hold a `() => void` abort function from `ui`. Rejected: it splits one turn's state over two layers.
- **The readers move onto it:** the view's `renderRunState(change)` (from its `onChange`) does exactly what `setTurnRunning` and `updateRunningClass` did, per change, so the DOM is touched at the same moments as today: `turn-started`/`turn-ended` set the button text, `aria-label`, `mod-cta`, `disabled = false`, `modelSelect.disabled` and the running class; `stop-requested` sets `disabled = true`; `regenerate-busy` sets only the running class; `current-thread` does nothing in the view. The "Request aborted" notice stays in `SendFlow.abort()` when `requestStop()` returns true. `onSendButton()` reads `run.hasTurn`.
- **Busy for queueing stays as today:** `SendFlow.busy` is `queue.turnRunning || run.regenerateBusy`, not `run.running`, because `queue.turnRunning` lasts through the turn's final save and `turnActive` does not. A new test pins this (Evidence table).
- **Order inside a turn:** today `setTurnRunning(true)` is at :1053, and the `AbortController` and `turnThreadId` are set at :1089 to :1091, after the user message is recorded and shown, the title refreshed, the reply placeholder shown, Regenerate refreshed and the view scrolled (:1056 to :1086). `startTurn` sets all three at the top of the turn, so the controller and `turnThreadId` now exist before the user message is shown. This cannot be observed: the code between is synchronous (no `await`), so no Stop, Escape, `endRunningTurn`, `onClose`, `heldConversationIds` or card answer can run inside it, and it reads none of the five fields except `currentThreadId` (the title check at :1069), which `startTurn` does not set. The render context the message views get reads `turnThreadId` only when an approval card is answered. Nothing else changes. The `finally` (:1167 to :1174) becomes `endTurn(signal)`.
- Direct tests in `tests/run-state.test.cjs`: each setter's change and the listener calls; `endTurn` of an older turn leaves the newer turn's controller; `requestStop` twice aborts once and reports false the second time; `abortTurn(reason)` passes the reason and leaves `stopRequested` off; `heldThreadIds` without nulls or duplicates kept as today (both ids, nulls dropped); unsubscribe.

**Q4. The view's public methods. Accepted (accepted by Christoph on 2026-12-03 ("All picks ok")): they stay on the view as one-line delegates.** The 12 methods outside callers use (Context) stay with their names and signatures: `conversationDeleting`, `deleteCurrent`, `heldConversationIds`, `messagesRemoved`, `openHistory`, `openRename`, `refreshTitle` (to `conversations`), `endRunningTurn` (to `sendFlow`), `setContextAndFocus` (to `context.pin`), and `populateModelSelect`, `resetSessions`, `toggleVerbose` (in the view). `chat-views.ts`, `send-selection.ts` and `main.ts` do not change. Today's other public methods that only tests call (`switchTo`, `confirmDelete`, `rename`, `saveConversation`) get no delegate; tests reach them on `chat.conversations`. `loadSettings` and `isVerbose` stay in the view. Alternative: callers reach the controllers (`view.conversations.deleting(id)`). Rejected: it changes `chat-views.ts` and `main.ts` for no gain and exposes the controllers to the registry.

**Q5. Order of moves. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")), each task group leaving `npm test`, `npm run lint`, `npm run typecheck` and `npm run build:release` green, each controller's extraction in its own commit with its test path edits:
1. Tests first, against today's code (Evidence table), including the real `onOpen`/`buildUI` wiring test.
2. `ChatRunState` with direct tests, wired into the view (the five fields go; `renderRunState`); `createChat` and the other view fakes reshaped to build the view with `new` (Q7). Then `turn-messages.ts` with direct tests, used by `runTurnFor` still in the view.
3. One controller per task, smallest and least connected first: `NoteActions`, `ChatContext`, `PromptInput`, `MessageList`, `Conversations`, `SendFlow` last (it calls all the others).
4. Docs, the final run with the stale-path grep and line counts, the manual checks.

**Q6. Test access paths. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")). The rule: a DOM handle `buildUI` makes keeps its path (`chat.input`, `chat.sendButton`, `chat.modelSelect`, `chat.messagesContainer`, `chat.chipRow`, `chat.queueView`, `chat.statusLine`, `chat.todoList`, `chat.toolbar`), as do `chat.settings`, `chat.sessionManager`, `chat.host`, `chat.contextUse`, `chat.renderCtx`/`renderContext()`, `chat.verbose`, `chat.defaultChatModel()`, `chat.loadSettings()`, the 12 public methods and `chat.buildUI`. Everything else moves to its owner:

| Old path (uses in tests) | New path |
| --- | --- |
| `chat.currentThreadId` read (18) | `chat.run.currentThreadId` |
| `chat.currentThreadId = id` (in fakes) | `chat.run.setCurrentThread(id)` (the run state is the only setter) |
| `chat.turnThreadId = id` (settings-plugin :356, a running turn for `onClose`) | `chat.run.startTurn(id)` |
| `chat.abortController` (3) | `chat.run.hasTurn`; the fake's `= null` line goes (the constructor's run state starts without one) |
| `chat.queue` (42) | `chat.sendFlow.queue` |
| `chat.handleSendMessage()` (5), `chat.handleSendButtonClick()` (4), `chat.handleAbort()` (12), `chat.playQueued(id)` (5) | `chat.sendFlow.sendInput()`, `.onSendButton()`, `.abort()`, `.play(id)` |
| `chat.regenerateLastReply(m)` (10), `chat.editSentMessage(m)` (1) | `chat.sendFlow.regenerate(m)`, `.edit(m)` |
| `chat.pendingSelectionContext` (24, read and set) | `chat.context.selection` (a plain field, read and set as today) |
| `chat.removedPath` (7), `chat.lastActivePath` (5), `chat.stopContextListeners` (1) | `chat.context.removedPath`, `.lastActivePath`, `chat.context.stop()` |
| `chat.refreshContextChips()` (19), `chat.clearSelectionContext()` (2) | `chat.context.refresh()`, `.clearSelection()` |
| `chat.onInputKey(k)` (10), `chat.onInput()` (2), `chat.editQueued(id)` (3) | `chat.prompt.onKey(k)`, `.onEdit()`, `.editQueued(id)` |
| `chat.promptHistory` (7), `chat.promptWalk` (7) | `chat.prompt.history`, `chat.prompt.walk` |
| `chat.messageViews` (7), `chat.userMessageResize` (2) | `chat.messageList.views`, `chat.messageList.resize` |
| `chat.renderMessages()` (16), `chat.renderMessage` (16, mostly a stub), `chat.showMessage` (1), `chat.updateMessageContent` (4, a stub), `chat.renderReply` (2), `chat.scrollToBottom` (8, a stub) | `chat.messageList.renderAll()`, `.renderMessage`, `.show`, `.updateMessageContent`, `.renderReply`, `.scrollToBottom` |
| `chat.openNoteLink(e)` (12), `chat.previewNoteLink(e)` (5), `chat.insertIntoDocument(t)` (3) | `chat.notes.open(e)`, `.preview(e)`, `.insert(t)` |
| `chat.getCurrentThread()` (7), `chat.createNewThread()` (17), `chat.switchTo(id)` (16), `chat.show(t)` (2), `chat.rename` (4), `chat.confirmDelete` (2) | `chat.conversations.current()`, `.createNew()`, `.switchTo(id)`, `.show(t)`, `.rename`, `.confirmDelete` |
| `chat.saveConversation` (9, mostly a stub), `chat.saveFailed` (1) | `chat.conversations.save`, `.saveFailed` |
| `loadSource('ui/chat/chat-view.ts').STARTING_TEXT`, `.isNearBottom`, `.nextPinned` | from `ui/chat/send-flow.ts`, `ui/chat/message-list.ts` |

- A stub replaces the method on the controller instance (`chat.messageList.renderMessage = …`, `chat.conversations.save = async () => { chat.saveCount++; }`), which every caller reaches because deps call through the view's field at call time (Q2).
- Fakes that set a private field the constructor now builds (`chat.queue = new ChatQueue(…)`, `chat.promptWalk = …`, `chat.messageViews = new Map()`, `chat.abortController = null`, `chat.pendingSelectionContext = null`) drop the line or set the controller's field. No assertion line changes.
- **Views under other names.** Besides `chat`, tests hold a view in `other` (chat-turns :2616 to :2619, :3172, :3383 to :3392: 7 uses), `first` (settings-plugin :313 and :333 `first.createNewThread()`, conversation-baseline :205 `first.currentThreadId`, plugin-data :157 `first.saveConversation`: 4), `second` (plugin-data :158 `second.saveConversation`: 1) and `after` (conversation-baseline :209 `after.currentThreadId`: 1). They move like the `chat` paths in the table. Checked at `ba174d5` with the moved names of the grep below on any receiver: `chat` 318, `other` 7, `first` 4, `second` 1, `after` 1 hold a view; `data`, `notes`, `store`, `settings`, `running`, `chatSettings`, `held`, `saved`, `empty`, `conversations`, `fsp`, `undoNotes`, `promises`, `chatData` do not (a queue, a store, settings, file system or plain objects) and are not in the grep.
- **Stale-path grep** at the end (task 4.2), expected empty: `grep -rnE "\b(chat|view|other|first|second|after|a|b|before)\.(currentThreadId|turnThreadId|abortController|turnActive|regenerateBusy|queue|pendingSelectionContext|removedPath|lastActivePath|stopContextListeners|promptHistory|promptWalk|messageViews|userMessageResize|pinned|handleSendMessage|handleSendButtonClick|handleAbort|playQueued|regenerateLastReply|editSentMessage|setRegenerateBusy|isBusy|refreshContextChips|clearSelectionContext|onInputKey|onInput|editQueued|takeBack|putInInput|renderMessages|renderMessage|showMessage|updateMessageContent|renderReply|scrollToBottom|refreshRegenerate|openNoteLink|previewNoteLink|insertIntoDocument|noteResolver|getCurrentThread|createNewThread|addEmptyThread|leaveCurrent|show|switchTo|rename|confirmDelete|saveConversation|saveFailed|runTurnFor|sendText|sendOrQueue)\b" tests`, and `grep -nE "private (queue|promptWalk|messageViews|pendingSelectionContext)" src/ui/chat/chat-view.ts`. A stale path would otherwise set an unused field or read `undefined` without failing.

**Q7 (new). When the controllers are built. Accepted (accepted by Christoph on 2026-12-03 ("All picks ok")): in the constructor, not in `onOpen`; their DOM comes later through deps getters and `MessageList.attach(el)` in `buildUI`; they end in `onClose`.** Pick 7 says "creates in `onOpen`". Five test helpers and several tests build the view with `new` and call `createNewThread`, `handleSendMessage` or `onClose` without `onOpen` (Context); `onOpen` also runs after `loadSettings`, and `chat-views.ts` may call a delegate on a view whose `onOpen` has not finished. Built in the constructor, the controllers exist wherever the view does, as `queue`, `promptHistory` and `sessionManager` do today, and those tests only change paths. `createChat` (chat-turns :203), model-catalog :90 and plugin-data :68 switch from `Object.create(CopilotChatView.prototype)` to `new CopilotChatView({}, host)` (a reshaped fake, pick 10); the few tests that only need a bare object with one method (chat-turns :1166, :1320) keep `Object.create`. `onOpen` calls `prompt.loadHistory(threads)` and `context.start()`. `onClose` keeps today's order: `context.stop()`, `messageList.detach()` (disconnects the user-message `ResizeObserver`, where :249 does today, before the save), the save of `run.heldThreadIds()`, `sessionManager.closeAll()`, `run.abortTurn()`, then `messageList.destroy()` (destroys and clears the message views, where :263 does today), the status line and the input. Alternative: build them in `onOpen` and add a test helper that calls a `createParts()` method. Rejected: more test edits and a window in which delegates would meet missing controllers. This changes the letter of pick 7; Christoph accepted it at gate P on 2026-12-03 ("All picks ok"), and pick 7 notes the amendment.

**Q8 (new). DOM-free turn steps to core. Accepted** (accepted by Christoph on 2026-12-03 ("All picks ok")): `src/core/chat/turn-messages.ts` with `newTurnMessages(content, now)` (the user message and the streaming reply, ids `now` and `now + 1`, as :1058 to :1079), `turnErrorResult(error)` (the `catch` at :1156 to :1166: an `AbortError` is a confirmed cancel, else failed with the message and `notConnected` from `isRuntimeNotRunning`), `replyOutcome(result)` (moved from the view) and `finishReply(reply, transcript, result, started, now)` (the final fields at :1193 to :1204). What is saved when stays in `SendFlow` (the save at the end of the turn, `onSessionCreated`), because it calls the store through the host. Direct tests in `tests/turn-messages.test.cjs`. Alternative: leave the turn whole in `SendFlow`. Rejected: pick 7 asks for DOM-free logic in core, and these four are the testable half of `runTurnFor`.

### ADRs

None. The cut follows ADR 0011 (core/ui), ADR 0019 (events to the transcript reducer, unchanged), ADR 0028 (Edit's rewind, unchanged) and ADR 0030 (the CodeMirror input, unchanged). Q2's rule (deps read through the view per call) and Q3's `ChatRunState` are local to the chat view.

### Libraries

None added or removed.

### Log points

No new log points; none changed or removed. Nothing new to redact.

| Level | Text | Source | Details | Old place | New place | Test |
| --- | --- | --- | --- | --- | --- | --- |
| debug | `Prompt history built` | `chat-session` | `{ entries }` | `src/ui/chat/chat-view.ts:223` (`onOpen`) | `src/ui/chat/prompt-input.ts` `loadHistory` | existing, chat-turns :2484 |
| info | `Switched conversation` | `conversation-history` | `{ id, messages }` | `chat-view.ts:669` (`switchTo`) | `src/ui/chat/conversations.ts` `switchTo` | existing, chat-turns :2539 |
| error | `Could not save the conversation` | `conversation-history` | `{ id }`, the error | `chat-view.ts:1309` (`saveFailed`) | `conversations.ts` `saveFailed` | existing, chat-turns :1283, settings-plugin :379 |
| debug | `Tool path not found` | `chat-session` | `{ path }` | `chat-view.ts:935` (`openNoteLink`) | `src/ui/chat/note-actions.ts` `open` | existing, chat-turns :1431 |
| debug | `Note link opened` | `chat-session` | `{ kind, newTab, linktext }` | `chat-view.ts:941` | `note-actions.ts` `open` | existing, chat-turns :1395, :1421 |
| error | `Could not open note` | `chat-session` | `{ linktext }`, the error | `chat-view.ts:943` | `note-actions.ts` `open` | existing, chat-turns :1437 |
| warn | `Reply ended:` | `chat-session` | `result.error` | `chat-view.ts:1184` (`runTurnFor`) | `src/ui/chat/send-flow.ts` `runTurnFor` | existing, chat-turns :684 |
| error | `Error sending message:` | `chat-session` | `result.error` | `chat-view.ts:1186` | `send-flow.ts` `runTurnFor` | existing, chat-turns :681 |
| debug | `Verbose transcript on` / `off` | `chat-session` | — | `chat-view.ts:1319` (`toggleVerbose`) | stays, `chat-view.ts` `toggleVerbose` | existing, chat-turns :1311 |

The loggers the view passes on keep their sources: `chat-session` to the session manager, the queue, the transcript, the input and the render context; `tool-permissions` to the render context's permissions; `vault-context` to `prepareContext` (now from `ChatContext.prepare`); `conversation-history` in `Conversations`. The queue's own lines ("Message queued", "Queued messages taken back", "Sending queued message") stay in `core/chat/queue.ts`.

### Evidence table: requirements the split touches

"Existing" tests pass on today's code and keep passing with path edits only; "new" tests are written in group 1 against today's code, then follow the split. Planned places are approximate.

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| The view's wiring as a whole: typing and Enter sends, Escape stops, Send/Stop button, the toolbar's New conversation, a chip's ×, a note-link click, the queue's Edit and Play (chat-session, chat-controls, vault-context) | `chat-view.ts:271` `buildUI`, `:216` `onOpen` | `chat-view.ts` `buildUI` → the controllers | new 1.1: the real `onOpen` and `buildUI` on `fake-dom.cjs` (fake chat input, a stub `ResizeObserver`) drive each through the built DOM |
| chat-session "the transcript follows new content while the user is near the end": a user message whose embed grows keeps a pinned view at the end, and a view scrolled up stays (user-message-markdown Decision 7) | `chat-view.ts:296` to `:307`, `:1270` | `message-list.ts` `attach`, `scrollToBottom` | existing `nextPinned` (chat-turns :2798, pure); new 1.2: the `ResizeObserver` callback scrolls a pinned list to the end and leaves an unpinned one |
| chat-session "One turn at a time" (chat-queue): a message sent while a turn's final save still runs is queued | `chat-view.ts:759`, `:1019`, `:1211` | `send-flow.ts` `busy` | new 1.2 (the save held open; the send queues and starts no turn) |
| chat-session Send/Stop and the running state: the button reads Stop and the model select is disabled during a turn, Stop disables the button until the turn ends, a regenerate's busy state sets only the running class | `chat-view.ts:1225`, `:795`, `:786`, `:1254` | `core/chat/run-state.ts`, `chat-view.ts` `renderRunState` | existing, chat-turns :300, :326, :2953, :3250; new 1.2 (regenerate busy: running class on, button text and `aria-label` untouched); new 2.1 (direct) |
| conversation-history: closing a view while a turn runs saves its conversation and the turn's | `chat-view.ts:253` | `chat-view.ts` `onClose` with `run.heldThreadIds()` | existing, settings-plugin :356 (path change) |
| chat-session: a model change in the selector closes the session, saves and refreshes the idle status and chips; the next message resumes with the new model | `chat-view.ts:363` | stays in the view | existing, chat-turns :2748 |
| chat-session sending, the queue, Play, Stop, `endRunningTurn`, Starting… | `chat-view.ts:971` to `:1262` | `send-flow.ts` | existing chat-turns tests (paths) |
| chat-controls Edit, Regenerate, prompt recall | `chat-view.ts:382` to `:445`, `:764` to `:827` | `send-flow.ts`, `prompt-input.ts` | existing (paths) |
| conversation-history new, switch, history, rename, delete, save | `chat-view.ts:544` to `:713`, `:1299` | `conversations.ts` | existing (paths) |
| vault-context chips, pinned selection, context with a message | `chat-view.ts:495` to `:537`, `:1110`, `:1279` | `chat-context.ts` | existing (paths) |
| chat-session note links, Insert | `chat-view.ts:189`, `:859` to `:959` | `note-actions.ts` | existing (paths) |
| tool-permissions: a card's answer goes to the running turn's session; Undo | `chat-view.ts:159` to `:171`, `:178` | stays in `renderContext()`, reading `run.turnThreadId` | existing (paths) |

## Risks / Trade-offs

- [A stale test path sets an unused field or reads `undefined` and the test still passes] → Q6's grep in task 4.2; the private fields named there no longer exist on the view, and `npm run typecheck` does not cover the `.cjs` tests, so the grep is the guard.
- [A callback bound at build time misses a stub set later] → Q2's rule (call through the view's field per call); the wiring test 1.1 and the many stub-based tests fail if it is broken.
- [The run state changes when the DOM is touched] → `onChange` reports which change happened, and `renderRunState` does per change what today's code did at that moment (Q3); tests at chat-turns :326, :2953 and new 1.2 pin it.
- [Busy for queueing drifts to `turnActive`] → Q3 keeps `queue.turnRunning || regenerateBusy`; new 1.2 pins the save window.
- [A controller imports a module that tests do not stub] → controllers sit next to the view and use the same specifiers (Context); a new import that touches Obsidian, the SDK, CodeMirror or Node is listed in the `mocks` of every test that loads the view (AGENTS.md Tests pitfall, updated to name the controllers).
- [Building the view with `new` in `createChat` changes what the fake starts with] → the constructor builds only plain objects and the session manager, which `createChat` replaces as today; the test diff is checked for changed assertions (pick 10).
- [The view ends above 450 lines] → accepted guide (pick 6); Q1 says why.

## Migration Plan

No data or settings migration. Rollback is reverting the branch.
