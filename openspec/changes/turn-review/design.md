# Design: turn-review

## Context

See proposal.md for why. Below is the code as it stands today (`release/1.5` at `e23f0f5`).

- **Writes.** `applyPlan` (`src/core/vault-tools/write-tools.ts:116`) writes the approved plan and records it as `journal.record({ id, tool, path, before, after })` (`write-tools.ts:143`). `before` is null for a created note. The applied-write info line is at `write-tools.ts:146` / `:150`.
- **Journal.** `UndoJournal` (`src/core/vault-tools/journal.ts`) keeps the last 100 writes in memory:
  - `record` (`:105`);
  - `undo(id, trigger)` (`:128`) restores `before` through `VaultPort.replaceIfUnchanged`, or trashes a created note through `trashIfUnchanged`, only while the note holds exactly `after`;
  - `undoLast` (`:137`);
  - `undoNoticeParts` (`:64`);
  - `changed` events.
- **Undo notes.** `UndoNotes` (`src/core/vault-tools/undo-notes.ts`):
  - `bind(toolCallId, conversationId)` (`:44`) runs on each `permission-request` (`src/core/chat-session/session-manager.ts:310`);
  - `queue(entry)` (`:54`) runs on each applied undo;
  - `take(conversationId)` (`:68`) puts the block before the prompt text (`session-manager.ts:296-301`). The user's message and the transcript stay unchanged, but the CLI stores the combined prompt as `user.message`.
- **Link reminder.** `SessionOptions.linkReminder` (`src/core/ports/copilot-runtime.ts:79`) is read once per new or resumed session (`session-manager.ts:250`). `createLinkReminderHook(text, log)` (`src/adapters/sdk/prompt-hook.ts:19`) returns `{ additionalContext: text }` for root prompts only, and is wired at `src/adapters/sdk/copilot-runtime.ts:512`. ADR 0034 point 5 says this is not a general per-turn channel.
- **Card line.** `PermissionView.renderUndo` (`src/ui/chat/renderers/permission.ts:201`) shows Undo or "Undone" from the `UndoHost` (`src/ui/chat/context.ts:25`, `src/ui/chat/undo-host.ts`). Each card subscribes to the journal.
- **Command.** `undo-last-agent-edit` (`src/main.ts:353`) runs `undoLastAgentEdit()` (`main.ts:688`). Notices go through `showNoteNotice(parts, deps)` (`src/ui/chat/note-notice.ts`), with notes as links that check the note at click time.
- **Views and conversations.** Each chat view has its own `ChatSessionManager` and current conversation (chat-view-split), and two views can show the same conversation.
  - `Conversations.leave(trigger)` (`src/ui/chat/conversations.ts:136`) runs on a switch or a new conversation, and `deleting(id)` (`:96`) runs before a delete. That covers `ChatViews.deleteConversation` (`chat-views.ts:93`) and retention's `leaveConversations`.
  - `CopilotChatView.onClose` (`chat-view.ts:242`) closes the sessions.
- **Vault events.** `main.ts:251-256` already listens to the vault's `create`, `delete` and `rename` for the name index.
- **`VaultPort` writes:** `replaceIfUnchanged` (one `vault.process`), `createIfAbsent`, `trashIfUnchanged` (a read and then a trash, with a one-read window; vault-undo, Risks).
- **Bundle:** `dist/main.js` (`npm run build:release`) is **723,078 bytes**. The brief's "about 5.9 MB" does not match today's release build.

## Goals / Non-Goals

**Goals:**

- one review per note and conversation, across turns, built from the journal;
- Accept and Decline per note and for all, with a decline that keeps the user's edits;
- the agent told about declines through the prompt hook;
- accepting on leave, and a count after a restart;
- the card's Undo and the command replaced;
- core decides everything, and UI and adapters only map.

**Non-Goals:** the items listed under "Out of scope" in proposal.md: no card for writes, editor highlights, per-chunk actions, persistence, and rewinding a turn's part.

## Decisions

### Decision 0 (Accepted). What Christoph accepted

Christoph, 2026-12-05, drafts/agent-write-review.md ("Ok" to the plan and questions A to C), as scoped in the brief:

- **Review.** A review per note per conversation that spans turns, built from the journal's applied writes. Each part is keyed by its turn. In memory only. Nothing blocks the next message.
- **Block.** A Changed notes block above the input (question A), with Accept and Decline per note and Accept all and Decline all. Decline and Decline all use the warning style.
- **Accept** closes the review and changes nothing.
- **Decline** merges three ways and keeps the user's text in conflicts. Its notice names the note and how many changes stayed. A created note goes to the trash. A created note the user edited is refused with a notice, and the review stays open (question B).
- **Click.** Clicking a note opens it at its first change, also when it is not open (question C).
- **The agent is told** with the next message, one line per note, in the turn's additional context like the link reminder. This replaces the undo notes.
- **Leaving** a conversation accepts its open reviews, with a notice. After a restart the reviews count as accepted, and a notice gives the count.
- **The per-write Undo goes.** The journal stays.
- **The command** becomes "Decline agent changes in this note" (Christoph, BRIEF thread 2026-12-05 14:09Z, "1"). No default hotkey.
- **Logging** as in Log points. ADR 0036 is Proposed.

### Decision 1 (Q1, Proposed). The three-way merge and the change ranges run in core on `node-diff3`, by line

New `src/core/vault-tools/three-way.ts`, pure, imports only `node-diff3`:

- `revertWrite(current, write: { before, after }): { text, reverted, kept }` takes back one agent write from the current text. It calls `diff3Merge(current, after, before)` on lines: origin `after`, one side `current`, the other side `before`.
  - A region only the agent's write touched goes back to `before`.
  - A region only the user touched keeps `current`.
  - A conflict keeps `current` and counts as `kept`.
  - `reverted` counts the regions taken back.
- `changeCount(before, after)` counts the hunks of one write. It is used for logs and notices.
- `firstChangeLine(origin, agent, current)` gives the 0-based line in `current` of the first region where `agent` differs from `origin`, or null.
- Lines are split on `\n` and joined with `\n`, so a `\r` stays on its line. A CRLF note (Windows, or synced) round-trips unchanged, and the platforms do not differ. A note that does not end with `\n` keeps that.

**Why core:** the merge decision is domain logic (ADR 0011). `@codemirror/merge` cannot be imported in core, and a port with an adapter around it would only move a pure function behind an interface. `node-diff3` is pure, has no dependencies, and is allowed in core (the lint bans only Obsidian, the SDK, CodeMirror and Node).

**Size.** I measured `npm run build:release` today against the same build with `diff3Merge` imported and used in `main.ts`:

| Build | `dist/main.js` |
| --- | --- |
| today | 723,078 bytes |
| with `node-diff3` | 726,733 bytes |
| added | **3,655 bytes** |

That is under the 20 KB limit. APPLY measures again with the final imports and records the number in tasks.md.

**Tests and modules.** `node-diff3` 4.0.0 ships ESM only (`"type": "module"`, and `require` maps to `dist/js/diff3.mjs`). esbuild bundles it. The tests transpile `src/` to CommonJS (`tests/helpers/load-source.cjs`), so `require('node-diff3')` needs Node's `require(esm)`. That works unflagged on Node ≥ 20.19 and 22.12: CI's `node-version: 20` resolves to the newest 20.x, and the local machine runs v26. If CI fails to load it, APPLY stops and reports. The fallback is a stub in `load-source` that is not acceptable for merge tests, so the alternative is own code on lines.

**Libraries considered:**

| Need | Considered | Pick |
| --- | --- | --- |
| Hunks of one write, the first change line | `@codemirror/merge` `diff` (bundled, but not allowed in core), `diff` (jsdiff, new, about 30 KB min), `node-diff3` `diffIndices` | `node-diff3`: one library for both needs, in core. `change-highlights` may still use `@codemirror/merge` in the UI for character ranges |
| Three-way, keeping the user's edits | `node-diff3` 4.0.0 (MIT, no deps, 2026-11, `diff3Merge`), own merge on line LCS | `node-diff3`: +3,655 bytes, well tested upstream |
| Review UI in the editor | `@codemirror/merge` `unifiedMergeView` | Rejected for now: the look is too strong and untested over Live Preview (ADR 0036) |
| Changes kept in the note text | CriticMarkup plugins | Rejected: changes the note's content |

### Decision 2 (Q2, Proposed). The review's model, and how it reacts to the vault

New `src/core/vault-tools/review.ts`, class `ReviewSet`, created by `VaultTools` and exposed as `vaultTools.reviews`:

```ts
interface ReviewPart { toolCallId: string; turn: string; tool: WriteToolName; before: string | null; after: string; at: number }
interface Review {
  conversationId: string;
  path: string;            // follows renames
  created: boolean;        // the first part's before was null
  baseline: string | null; // the first part's before
  parts: ReviewPart[];     // oldest first
}
```

- **Binding.** `bind(toolCallId, conversationId, turn)` is called by the session manager (Decision 7) on each `tool-start` and `permission-request` that has a tool call id. It keeps at most 1,000 bindings, dropping the oldest first, as `UndoNotes` does today.
  - `turn` is the `eventId` of the turn's `user-turn` event (the CLI's `user.message` id, ADR 0028). Before that event it is `local-<n>`, a per-manager counter.
- **Recording.** `UndoJournal` (renamed in comments only, the class stays) gets an `onRecorded(entry)` option, and `ReviewSet.add(entry)` subscribes to it.
  - When the call is bound, the part goes to the open review of `(conversation, path)`, or opens a new one.
  - When it is not bound yet, the entry waits, keyed by tool call id, at most 20, and the oldest is dropped with a debug line. `bind` attaches it.
  - While the cards ask, `permission-request` always comes before the handler, so this only matters for `write-without-card`.
- **Reading the current text** happens only inside a write: see Decision 3. The model never keeps the current text.
- **Rename.** `main.ts` forwards the vault's `rename` event (`file.path`, `oldPath`) to `reviews.renamed(oldPath, newPath)`. Every open review at `oldPath` moves, and a folder rename moves every review under it, by prefix. Debug line.
- **Delete.** The vault's `delete` event calls `reviews.deleted(path)`. Its open reviews close without a notice, with an info line "Review closed: note deleted". A note edited outside Obsidian needs nothing: a decline reads the note when it runs.
- **Events.** `subscribe(listener: (conversationId) => void)` fires on every open, part, close and rename. `openCount` counts the open reviews across conversations (Decision 10).
- **Memory.** A review keeps its parts' texts, so there is no cap per review. This trades memory for correctness: a note edited 30 times keeps 30 before and after pairs. Writes are capped at 100,000 characters (`plan.ts`), so this is acceptable for one run. The journal's cap of 100 no longer limits Decline.

### Decision 3 (Proposed). Decline reads and writes in one `vault.process`

New `VaultPort.transform(path, fn: (text: string) => string | null): Promise<'written' | 'unchanged' | 'missing'>`. The Obsidian adapter runs `vault.process(file, (data) => fn(data) ?? data)`. It returns `'unchanged'` when `fn` gives null, and `'missing'` when the path is not a Markdown note. Because the merge runs inside the callback on the text `process` hands over, a keystroke between a read and a write cannot be lost: Obsidian applies `process` atomically against the editor buffer, as `replaceIfUnchanged` relies on today.

`ReviewSet.decline(conversationId, path, trigger): Promise<DeclineOutcome>`:

1. An edited note (`created === false`) runs `transform(path, text => revert all parts newest first with revertWrite)`. The totals are summed. The outcomes are:
   - `{ type: 'declined', how: 'reverted', reverted, kept }`;
   - `missing` → `{ type: 'refused', reason: 'note-missing' }`, and the review closes (spec: "closes the review");
   - a thrown error → `{ type: 'failed' }`, and the review stays open.
2. A created note: see Decision 4.
3. While one decline of a review runs, a second call gets the same promise (as `UndoJournal.undo` does today).
4. Only a `declined` outcome closes the review and queues the agent's line (Decision 7). A `refused` outcome with `note-missing` closes it without a line. A `failed` one keeps it.

`accept(conversationId, path, trigger)` closes the review and logs. `acceptAll(conversationId, trigger)` and `declineAll(conversationId, trigger)` run the single operations in list order (oldest review first). `declineAll` returns the outcomes for the summary notice.

### Decision 4 (Accepted, question B; mechanism Proposed). Declining a created note

The trash is allowed only while the user never edited the note:

- every part's `before` equals the previous part's `after` (no user edit between the agent's writes), and
- `trashIfUnchanged(path, lastPart.after)` finds that text.

Otherwise the outcome is `{ type: 'refused', reason: 'note-edited' }`, and the review stays open with a notice and a warn line. The trash follows Obsidian's "Deleted files" setting (`fileManager.trashFile`, as Undo does today). The window of one read in `trashIfUnchanged` stays (vault-undo, Risks).

### Decision 5 (Q3, Proposed). One note in two conversations: two reviews, independent

Reviews are keyed by `(conversationId, path)`. When A and B both changed a note, each review holds only its own parts.

- A decline in A reverts A's parts onto the current text. B's changes look like the user's edits to it, so they stay.
- B's review is not touched. A later decline in B reverts B's parts onto the text as it is then.

Three-way per part makes the two orders commute where they touch different lines. Where both touched the same lines, the second decline counts them as `kept`.

The command (Decision 11) picks one review, as the spec says. A single note row cannot show the other conversation's review, because the block shows only its own conversation. That is acceptable: the other conversation is shown in another view, or its reviews were already accepted when it was left.

### Decision 6 (Q4, Proposed). Writes while a review is open, and after it closed

- **An agent write after the user edited the note** adds a part whose `before` holds the user's edit. The baseline stays. Decline reverts part by part (Decision 3), so the user's edit is outside every part's change and stays. Reverting with the review's baseline against the latest `after` would wrongly revert that edit; reverting part by part avoids it.
- **An agent write after a Decline or Accept** finds no open review and opens a new one. Its baseline is that write's `before`, which is the declined or accepted text.
- **An agent write to a created note the user then edited** adds a part. A decline is then refused by Decision 4.

### Decision 7 (Q5, Proposed). The declined notes reach the agent through a per-turn prompt context

- **Core.** New `src/core/vault-tools/declined-notes.ts`, class `DeclinedNotes`, which replaces `UndoNotes`. A `declined` outcome calls `queue(conversationId, { path, how, kept })`. `take(conversationId)` returns the block once and clears it, or null.
  - The block has the same head and tail lines as today and one line per note in decline order (texts below).
  - A conversation that no longer exists drops its lines with a debug line (`conversationExists`, as today).
- **Session manager.** `ChatSessionManagerOptions.undoNotes` (`ConversationNotes`) becomes `turnNotes`:

  ```ts
  { bind(toolCallId, conversationId, turn): void; take(conversationId): string | null; putBack(conversationId, block): void }
  ```

  - **Before `runTurn`:** the manager takes the block into `staged.set(thread.id, block)`.
  - **Sessions:** `sessionOptions(thread)` adds `promptContext: () => this.takeStaged(thread.id)` to every new or resumed chat session.
  - **After the turn:** a staged block the hook never took (a CLI that stopped calling the hook, or a turn that failed before the prompt) goes back to the front of the queue with `putBack`, logged at warn "Declined notes not delivered". The next message then tries again.
  - **During the turn:** a decline goes to the queue, never to `staged`, so the running reply gets nothing.
  - **The prompt** is `built.text` alone. Nothing is prepended any more.
  - **Binding:** the manager calls `bind` on `tool-start` and `permission-request` events with their tool call id and the current turn key (Decision 2).
- **Port and SDK.** `SessionOptions` gains `promptContext?: () => string | null`.
  - `createLinkReminderHook` becomes `createPromptContextHook({ reminder?: string; perTurn?: () => string | null }, log)`.
  - For a root prompt it returns `{ additionalContext: [reminder, perTurn()].filter(Boolean).join('\n\n') }`, or nothing when both are empty.
  - A sub-agent prompt (`agentId` set) gets nothing and **does not call `perTurn`**, so the block waits for the root prompt.
  - The hook is wired when either is set. Errors still end in a warn line "Prompt context not added" and no context, never in a failed turn.
  - Debug: "Prompt context added" `{ session, reminder: boolean, perTurnLength }` (the length only, never the text).
- **Integration test** (`tests-integration/note-links.test.cjs`, new case "hook: a per-turn block reaches the model once and stays out of the transcript"). Two turns in one session, where the first sets a per-turn block naming a made-up word.
  - The first reply can repeat the word, and the second turn gets no block.
  - `user.message` of both turns holds only the typed text.
  - `history.listRewindPoints()` shows the typed text only.
  - A sub-agent started in turn one does not consume the block.
- **Why not `modifiedPrompt` or text before the prompt:** see ADR 0034's alternatives. The CLI would store it as the user's message, in the rewind points and the resumed history.

### Decision 8 (Q6, Proposed). The block sits between the status line and the input, and reaches the reviews through a host

- **DOM.** `buildUI` creates `this.changedNotes = new ChangedNotesView(container.createDiv(), …)` right after the status line and before `copilot-chat-input-container` (`chat-view.ts:300-304`). It is above the input and its chips, below the messages, the queue and the todo list. It is a block (`copilot-changed-notes`) with:
  - a header "Changed notes" and a count;
  - a list of rows (label link, Accept, Decline);
  - a footer with Accept all and Decline all.

  With no open review it is empty and hidden (`display: none` via a class).
- **Host.** New `src/ui/chat/review-host.ts`, `reviewHostFor(reviews, notify, confirm, openAt)`, replaces `undo-host.ts`. It returns a `ReviewHost`:
  - `list(conversationId)`: rows with path and change count, oldest first;
  - `accept`, `decline`, `acceptAll`, `declineAll` (triggers `button` and `all`);
  - `firstChange(conversationId, path)`: a promise of a line or null, read fresh through `readFresh` and computed in core;
  - `subscribe`;
  - `notify`, which is `showNoteNotice`.

  The chat view builds it from `host.vaultTools()?.reviews`. `ChatViewHost.vaultTools()`'s `Pick` swaps `undoNotes | journal` for `reviews | declinedNotes`. The chat view tests stub it through the fake host (`tests/helpers/fake-chat-host.cjs`).
- **Re-render.** The view subscribes once and re-renders when the event's conversation is its current one, and on `shown(thread)`. It unsubscribes in `onClose`.
- **Opening at the first change.** The row's link uses `noteIdentityLinkEl` (ADR 0032). A click runs `openAt(path, line, newTab)`, which is `app.workspace.openLinkText(path, '', newTab, { eState: { line } })`, or without `eState` for a created note or a null line. `Keymap.isModEvent` decides a new tab or split, as the chat's note links do. Whether the note exists is checked at click time, and a missing note shows "Note not found" and is never created.
- **Labels:** see Texts.

### Decision 9 (Proposed). Which events accept a conversation's reviews

| Event | Accepts? | Trigger logged |
| --- | --- | --- |
| Switch a view to another conversation (`leave('switch')`) | yes, if no other view shows it | `switch` |
| New conversation (`leave('new-conversation')`) | yes, if no other view shows it | `new-conversation` |
| Delete (`deleting(id)` from the history list, the command, and retention's `leaveConversations`) | yes, always; the conversation is gone | `delete` |
| Close of the chat view (`onClose`) | **no** | — |
| Plugin unload, Obsidian quit | **no**; counted for the next start | `restart` (at the next start) |

**Why not on view close:** Obsidian closes views at quit and when the plugin unloads, and the view cannot tell those from a user's close. If a close accepted, every quit would accept with a notice and zero the restart count. Instead the reviews stay in memory and reappear when a view shows the conversation again in this run.

**"No other view shows it":** `Conversations.leave` asks a new host member, `ChatViewHost.conversationShownElsewhere(id, exceptView)`, implemented in `ChatViews`. A delete accepts regardless.

**The notice:** "Accepted the agent's changes in N notes." It names the note when there is one. It is shown once per leave and only when N > 0, and the log has one info line per review.

### Decision 10 (Proposed). The restart count lives in Obsidian's per-vault local storage, updated live

- **Port and adapter.** A new port, `src/core/ports/review-count.ts`, `ReviewCountStore { read(): number; write(count: number): void }`. The adapter `src/adapters/obsidian/review-count.ts` uses `app.loadLocalStorage('copilot-agents-open-reviews')` and `app.saveLocalStorage(…)`. Both are synchronous and scoped to the vault.
- **Live updates.** `ReviewSet` writes `openCount` on every change, but only when the number changed. So the count is right after a crash or a quit without `onunload`.
- **Start.** In `startVaultTools()`, before any write can happen, `main.ts` reads the count. If it is above 0, it shows the restart notice, logs info "Reviews accepted by restart: N", and writes 0.
- **Why not `data.json`:** this is not a setting (ADR 0013). It has no default for the user to change and no section, and writing `data.json` on every review change would race the settings store's saves.
- **Why not a file next to the conversations (ADR 0025):** that would need an async write on every change, and a file write could be cut off at quit, where local storage is synchronous.
- Only the count is kept: no paths, no text.

### Decision 11 (Accepted, "1"; details Proposed). The card and the command

- **The card's line** keeps the outcome text ("Allowed once …") and gets no Undo, no "Undone" and no pointer. The block right under the messages is the pointer. Removed: `renderUndo`, the journal subscription in `PermissionView`, `UNDO_LABEL`, `UndoHost` in `context.ts`, and `undo-host.ts`.
- **The command** keeps the id `undo-last-agent-edit`, so a hotkey the user set in Obsidian's Hotkeys still runs it. Its name becomes "Decline agent changes in this note", and it has no default hotkey. `main.ts` `declineActiveNote()`:
  1. It takes the active Markdown file (`workspace.getActiveFile()`, Markdown only). Without one, the notice is "Open a note to decline the agent's changes in it."
  2. It gathers the open reviews of that path.
  3. It picks the review of the conversation shown in the active chat view (`chatViews` active, else the first), else the one with the newest part (Decision 5).
  4. It declines with trigger `command`.
  5. Without a review, the notice is "<Note> has no agent changes to decline."

  The id's old name is kept for the hotkey, at the cost of a misleading id. A comment says why.

### Decision 12 (Proposed). Button styles and dialogs (ADR 0014)

- **Styles.** Accept and Accept all use the default style. Decline and Decline all use the warning style (`styleDestructive()` from `src/ui/settings/button-styles.ts`). The block has no call-to-action button.
- **Decline all asks** through `confirmDialog`:
  - title "Decline all agent changes?";
  - body "Reverts the agent's changes in N notes. Your own edits stay. Notes the agent created go to the trash.";
  - confirm "Decline all" (destructive) and Cancel.
- **Decline of one note does not ask.** This departs from ADR 0014's consequence that every button that discards something asks. ADR 0014 is about the settings tab, but the chat has followed it (the Edit dialog). The reasons:
  - the decline keeps the user's own edits;
  - the row names the note;
  - a dialog per note would bring back the click-through cost this change removes.

  ADR 0036 records it, and Christoph confirms it at gate P.
- **Accept all does not ask**, because it changes no note.

## Texts

`{X}` is a note part (the label as a link, ADR 0032). The notices are built in core (`src/core/vault-tools/review-notices.ts`, `NoticePart[]`, moved from `journal.ts`) and shown by `showNoteNotice`. The plural forms use "1 note" and "N notes", and "1 change" and "N changes".

| Where | Text |
| --- | --- |
| Block header | "Changed notes" · count "N" · tooltip "The agent's changes to these notes. Leaving this conversation or restarting Obsidian accepts them." |
| Row buttons | "Accept" (aria-label "Accept the agent's changes in <label>"), "Decline" (aria-label "Decline the agent's changes in <label>") |
| Footer | "Accept all", "Decline all" |
| Decline, all reverted | "Declined the agent's changes in {X}." |
| Decline, some kept | "Declined the agent's changes in {X}; kept N changes you had edited." |
| Decline, created | "Moved {X} to the trash." |
| Refused, created and edited | "{X} was created by the agent and you edited it; not moved to the trash." |
| Refused, missing | "{X} no longer exists; its review is closed." |
| Failed | "Could not decline the agent's changes in {X}. See the log." |
| Decline all summary | "Declined the agent's changes in N notes." plus "Kept M changes you had edited." when M > 0, plus "K notes were not declined; see Changed notes." when K > 0 |
| Leave | "Accepted the agent's changes in {X}." / "Accepted the agent's changes in N notes." |
| Restart | "Copilot Agents: the agent's changes in N notes from the last session were kept. Reviews end when Obsidian restarts." |
| Command, no note | "Open a note to decline the agent's changes in it." |
| Command, no review | "{X} has no agent changes to decline." |
| Edit dialog (`message-edit.ts:97`) | "The agent's note edits from these turns stay in your notes and in Changed notes." |

The agent's block, from `declined-notes.ts`, names notes by `noteLink()` and holds no note text:

```
[Copilot Agents plugin note, not written by the user]
- The user declined your changes to [[Projects/Plan]]. The note is back to its text from before your edits. Read it again before you rely on it.
- The user declined your changes to [[Projects/Plan]]; 2 of them stayed because the user had edited them. Read it again before you rely on it.
- The user declined the note [[Projects/Ideas]] you created. It is in the trash and no longer in the vault.
[End of plugin note]
```

Keys and ids:

- command id `undo-last-agent-edit`;
- local storage key `copilot-agents-open-reviews`;
- CSS classes `copilot-changed-notes`, `copilot-changed-notes-row`, `copilot-changed-notes-actions`.

## Log points

All lines are written in core (`review.ts`, `declined-notes.ts`), where vault results become outcomes. The UI block logs nothing of its own; a click that throws ends in the chat view's existing error line. No line holds note text or the agent's block text.

| Source | Level | What | Redaction | Test |
| --- | --- | --- | --- | --- |
| vault-tools | debug | "Review opened: <path>" / "Review part added: <path> (<n> parts)" | path only | review-set |
| vault-tools | debug | "Review changes computed: <path> (<n> changes, <ms> ms)" | path, numbers | review-set |
| vault-tools | info | "Review accepted by <trigger>: <path> (<n> changes)" (`button`, `all`, `switch`, `new-conversation`, `delete`) | path, numbers | review-set |
| vault-tools | info | "Review declined by <trigger>: <path> (<n> changes reverted)" / "(moved to trash)" (`button`, `all`, `command`) | path, numbers | review-set |
| vault-tools | info | "Decline kept user-edited changes: <path> (<k>)" | path, count | review-set |
| vault-tools | warn | "Decline refused by <trigger> (<reason>): <path>" (`note edited`, `note missing`) | path | review-set |
| vault-tools | error | "Decline of <path> by <trigger> failed" + error as a detail | path, error | review-set |
| vault-tools | info | "Review closed: note deleted: <path>" | path | review-set |
| vault-tools | info | "Reviews accepted by restart: <n>" (once at start, when n > 0) | count | plugin-load |
| vault-tools | debug | "Declined notes queued" `{ conversation, path }` / "sent" `{ conversation, count }` / "dropped" | ids, path | declined-notes |
| chat-session | warn | "Declined notes not delivered" `{ conversation }` | id | chat-session-manager |
| chat-session | debug | "Prompt context added" `{ session, reminder, perTurnLength }`; warn "Prompt context not added" `{ session }` + error | ids, length | prompt-hook |

- **Unchanged:** "Write applied: …" (`write-tools.ts`) and the journal's "Journal: recorded …" debug line.
- **Removed:**
  - the journal's "Undo applied …", "Undo refused …" and "Undo of … failed";
  - "Undo note queued", "Undo note dropped" and "Undo notes sent";
  - "Link reminder added" and "Link reminder not added", whose texts become the prompt-context lines above.

## Evidence table (baseline requirements this change touches)

| Requirement (today) | Today | Planned | Test (before the move → after) |
| --- | --- | --- | --- |
| An applied agent write can be undone from its card | `src/ui/chat/renderers/permission.ts:201`, `src/core/vault-tools/journal.ts:128` | removed; `src/ui/chat/changed-notes.ts`, `src/core/vault-tools/review.ts` | `tests/vault-undo-card.test.cjs:69,80,96` → `tests/changed-notes.test.cjs`; `tests/permission-card.test.cjs:293` (the line is text only) stays and gains "no Undo after a write" |
| Undo does not depend on the scope or the setting | `journal.ts:148` | `review.ts` decline | `tests/vault-undo-journal.test.cjs:190` → `tests/review-set.test.cjs` |
| The command "Undo last agent edit" | `src/main.ts:353`, `main.ts:688`, `journal.ts:137` | `main.ts` same id, `declineActiveNote()` | `tests/plugin-load.test.cjs:137,355` → same file, renamed cases |
| Undo is refused when the note changed | `journal.ts:148-170`, `src/adapters/obsidian/vault.ts` `replaceIfUnchanged`/`trashIfUnchanged` | `three-way.ts`, `review.ts`, `vault.ts` `transform` | `tests/vault-undo-journal.test.cjs:62,79` → `tests/review-three-way.test.cjs`, `tests/review-set.test.cjs`, `tests/obsidian-vault-write.test.cjs` |
| Undo lasts for the current Obsidian run | `journal.ts` (memory), `permission.ts:20` (`UNDO_LABEL`) | `review.ts` (memory), `review-count.ts` | `tests/vault-undo-journal.test.cjs:139` → `tests/review-set.test.cjs`, `tests/plugin-load.test.cjs` |
| The agent is told about an undo; notes once, in order | `src/core/vault-tools/undo-notes.ts:24,54,68`, `src/core/chat-session/session-manager.ts:296-310` | `declined-notes.ts`, `session-manager.ts` staging, `src/adapters/sdk/prompt-hook.ts` | `tests/vault-undo-notes.test.cjs:25-76`, `tests/chat-session-manager.test.cjs:643,658`, `tests/chat-turns.test.cjs:1837` → `tests/declined-notes.test.cjs`, same manager and turn files |
| Undo is logged without note content | `journal.ts:150-185` | `review.ts` | `tests/vault-undo-journal.test.cjs:176,212` → `tests/review-set.test.cjs` |
| Undo notices name the note by its label | `journal.ts:64`, `src/ui/chat/note-notice.ts` | `review-notices.ts`, `note-notice.ts` (type import moves) | `tests/vault-undo-journal.test.cjs:247`, `tests/note-notice.test.cjs` → `tests/review-set.test.cjs`, `tests/note-notice.test.cjs` |
| The link reminder (ADR 0034) | `prompt-hook.ts:19`, `src/adapters/sdk/copilot-runtime.ts:512`, `session-manager.ts:250` | `prompt-hook.ts` (`createPromptContextHook`) | **none today** for the hook: task 1.1 adds `tests/prompt-hook.test.cjs` against `createLinkReminderHook`; `tests/chat-session-manager.test.cjs:928-953` stays |
| Edit asks before it removes messages | `src/core/chat-session/message-edit.ts:97` | same line, new sentence | `tests/message-edit.test.cjs:101,127` |
| An applied write is recorded | `src/core/vault-tools/write-tools.ts:143` | unchanged; `journal.ts` `onRecorded` | `tests/vault-write-tools.test.cjs` stays |

## Architecture (ADR 0011)

- **core:**
  - `src/core/vault-tools/review.ts`, `three-way.ts`, `review-notices.ts`, `declined-notes.ts` (new);
  - `journal.ts` keeps `record`, `entryFor`, `subscribe` and gains `onRecorded`;
  - `undo-notes.ts` is removed;
  - `service.ts` creates the `ReviewSet` and the `DeclinedNotes`;
  - new port `src/core/ports/review-count.ts`;
  - `VaultPort.transform`;
  - `SessionOptions.promptContext`.
- **adapters:** `src/adapters/obsidian/vault.ts` (`transform`), `src/adapters/obsidian/review-count.ts` (new), `src/adapters/sdk/prompt-hook.ts`, `copilot-runtime.ts`.
- **ui:** `src/ui/chat/changed-notes.ts` and `review-host.ts` (new); `undo-host.ts` removed; `chat-view.ts`, `conversations.ts`, `chat-views.ts`, `chat-view-host.ts`, `context.ts`, `renderers/permission.ts`, `note-notice.ts` (imports `NoticePart` from `review-notices.ts`).
- **main.ts:** the command, the `rename`/`delete` events added to the existing loop at `main.ts:251`, the restart count, and `conversationShownElsewhere` in the view host.
- **Lint:** no new folder, so no new lint block. The tests that load `main.ts` or `chat-view.ts` add `review-host.ts` and `changed-notes.ts` to their `mocks` only if those touch Obsidian. `changed-notes.ts` uses DOM helpers and `noteIdentityLinkEl` only; `openAt` comes from the host.
- `docs/architecture.md` is updated in the same change (task 5.1).

## Risks / Trade-offs

- **Line-based merge.** A user edit on the same line as an agent change counts as a conflict and keeps the user's line with the agent's part of it, even when they touched different words. This is accepted: the notice says how many stayed, and per-chunk actions come later.
- **`trashIfUnchanged` keeps its one-read window** (as today).
- **The hook stops being called** (a CLI change): the staged block goes back to the queue with a warn line, so it is not lost, but the agent is never told. The integration test catches this after each CLI update.
- **ESM-only library in CJS tests:** see Decision 1. CI runs Node 20 (newest 20.x, with `require(esm)`).
- **Memory:** reviews keep every part's text until accept, decline or restart (Decision 2).
- **Two views of one conversation** share the reviews through core. A decline in one view updates both through the event.

## Migration Plan

None:

- no stored setting changes and no `SETTINGS_VERSION` bump (ADR 0013);
- the local storage key is new and starts empty;
- a hotkey a user bound to `undo-last-agent-edit` keeps working on the new command.

## Open Questions (for gate P)

- **Q1 to Q6** above: each is Proposed with a pick.
- **New, Q7.** Should Decline of one note ask (ADR 0014)? The pick is no (Decision 12).
- **New, Q8.** Closing the chat view keeps the reviews instead of accepting them (Decision 9). The pick is to keep them.
- **New, Q9.** Should the command keep the id `undo-last-agent-edit` for existing hotkeys? The pick is yes (Decision 11).
- **Size.** The change has 14 tasks and no split. If APPLY finds it bigger, the cut is `turn-review` (core, session, SDK: groups 1 to 3) and `turn-review-block` (UI and command: groups 4 and 5).
