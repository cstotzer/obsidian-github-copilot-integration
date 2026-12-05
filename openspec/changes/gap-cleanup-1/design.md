# Design: gap-cleanup-1

## Context

See proposal.md for why. Four independent fixes, read at `release/1.5` `638cd50`:

- **(a)** Since `write-without-card` (ADR 0037) the policy decides every `custom-tool` request without a card: a tool with a rule is allowed by rule, one without is denied as unknown (`src/core/permissions/policy.ts:35-40`). The read tools skip the permission request. So `PermissionAsk.mainArg`/`mainArgNote` for a `custom-tool` request, which only come from `ToolRule.describe` through `RuleDescriber` (`src/adapters/sdk/permissions.ts:139-142`), never reach a card. The reducer still copies a card's `mainArgNote` to its tool row (`src/core/chat/transcript/reducer.ts:198-203, 278-281, 399, 415-417`), and the row draws it (`src/ui/chat/renderers/blocks.ts:199-201`). The row's own path-based link (`missingNote`, `blocks.ts:229-232`) does not depend on any of this.
- **(b)** The fallback lives in the chat view: `updateModelSelectValue()` (`src/ui/chat/chat-view.ts:431-449`) runs when the catalog is drawn (`populateModelSelect`, called per view by `ChatViews.populateModelSelects()` from `main.ts:509, 549`) and when a conversation is shown (`chat-view.ts:130-132`). It changes the conversation's model, closes its session and saves it, silently.
- **(c)** `EditorActions` inserts only when `result.status === 'completed'` and `result.text.trim()` is not empty (`src/ui/editor/editor-actions.ts:250-252`); an empty completed reply falls through with no notice and no log line.
- **(d)** `conversationTitle()` (`src/core/conversation-history/titles.ts:26-32`) takes the first non-blank line as typed. `findWikilinks()` (`src/core/chat/note-links.ts:59`) already splits plain text into text, code and link segments, with Obsidian's display (`alias`, else `Note > Heading`).

## Goals / Non-Goals

**Goals:** remove every symbol in (a) that only served a card naming a note, without changing a running chat; keep old conversations loading; two notices with exact texts and one info line each; titles with labels, computed in core.

**Non-Goals:** a stored-format migration; any change to `missingNote`, the found link or the note picker; a notice or setting beyond the two named; changing which model the fallback picks.

## Decisions

### Decision 0 (Accepted). What Christoph accepted

Christoph accepted the brief's picks 1 to 5 on 2026-12-05 in the BRIEF thread at 21:23Z ("all as recommended"), and at gate P (2026-12-05, 21:39Z) the deviation from pick 2, Decisions 1 to 7, Q6 and fixing F2 in this change:

1. **Split (Accepted).** This change holds (a) to (d); the embeds-scroll and cut-off-reply gaps go to `gap-cleanup-2`.
2. **Change the requirement, don't remove its behaviour (Accepted).** The path-based behaviour stays; the sentence on a create given a link showing the note its card names goes, and the card scenarios become scenarios about a row whose note does not exist yet and then does. *Deviation, accepted by Christoph on 2026-12-05 (gate P):* `openspec validate --strict` (OpenSpec 2.2.0) refuses a MODIFIED block that drops scenarios by name, and RENAMED + MODIFIED too; the old scenario names all say "card". The delta therefore REMOVES the old requirement and ADDS "A tool call's note that does not exist yet shows its label" with the same path behaviour. The effect is the same behaviour under a new name; the requirement moves to the end of the chat-session spec at archive.
3. **Notice when a model falls back (Accepted).** Text below; once per fallback; only for a conversation open in a chat view; the fallback itself unchanged.
4. **Notice when an editor action's reply is empty (Accepted).** Text below; completed replies only. Added as a new requirement in editor-actions.
5. **Titles show link labels (Accepted).** Every link becomes its label, or its note's name without one; no migration; a given name stays.
6. **F2: a scenario named "card" that is about an undo notice is renamed (accepted by Christoph on 2026-12-05, gate P).** In chat-session, "Paths to missing notes in a reply show as unresolved links" has the scenario "A missing note on a card still is not created", which is about an undo notice. Christoph asked that it be fixed here rather than registered as a new known gap. Strict refuses a scenario rename inside MODIFIED and REMOVED + ADDED under the same requirement name, so the delta REMOVES the requirement and ADDS it as "A path to a missing note in a reply shows as an unresolved link", with the text and the other three scenarios unchanged and the scenario renamed "A missing note in an undo notice still is not created". Spec wording only: no code, test or task changes, and the requirement moves to the end of the chat-session spec at archive.

### Decision 1 (Q1, accepted by Christoph on 2026-12-05 (gate P)). `describe` goes entirely

**Pick:** remove `ToolRule.describe`, `ToolRuleRegistry.describe`, `RuleDescriber`, the `describe` callbacks in `VaultTools.registerRules`, `describeSearch`, `noteForDisplay` and `notePathForDisplay`.

**Why:** `describe` has exactly one caller, `toAsk()`'s `custom-tool` case (`src/adapters/sdk/permissions.ts:140`). A `custom-tool` ask never opens a card (policy above) and the broker's log lines never print `mainArg` (`describe(ask)` in `broker.ts:299-302` gives kind, tool and server only). So `mainArg` on a `custom-tool` ask feeds nothing. The `url`, `mcp`, `hook` (sub-agent start), `shell`, `read` and `write` cases set `mainArg` from the request itself, not from `describe`, and stay: the URL, MCP and sub-agent cards still show it. The tool-permissions integration cases need no new run: no case asserts a card for a plugin tool (`write-without-card` already moved them to "allowed by rule").

**Grep (at `638cd50`)**, `grep -rnE "mainArgNote|RuleDescriber|noteForDisplay|notePathForDisplay|describeSearch|\.describe\(" src tests tests-integration`:

| Symbol | Where it is | Users besides the chain removed here | Fate |
| --- | --- | --- | --- |
| `PermissionAsk.mainArgNote` | `core/permissions/types.ts:29` | none | goes |
| `ToolRule.describe` | `types.ts:63` | none | goes |
| `ToolRuleRegistry.describe` | `core/permissions/rules.ts:27-29` | tests only | goes |
| `PermissionCardData.mainArgNote` | `core/permissions/card.ts:21, 40` | none | goes |
| `RuleDescriber` | `adapters/sdk/permissions.ts:90-92`; type of `toolRules` in `copilot-runtime.ts:43, 182, 205` | none | goes; `toolRules` becomes `ToolRuleLookup`; `toAsk`/`createPermissionHandler` lose the `rules` parameter |
| `custom-tool` `mainArg` from `describe` | `permissions.ts:140-141` | none | goes; `reason` and `args` stay |
| `describe` of list, read, search | `core/vault-tools/service.ts:116-126` | none | goes; the three rules keep `name` and `access` |
| `describeSearch` | `service.ts:54-57` | tests only | goes |
| `noteForDisplay`, `notePathForDisplay` | `core/vault-tools/note-ref.ts:157-184` | tests only (`vault-note-ref.test.cjs:197-213`) | go; `parseNoteArg`, `checkPath`, `pathTest` stay (other callers) |
| `ToolItem.mainArgNote` | `core/chat/transcript/items.ts:53-57` | none | goes |
| `PermissionItem.mainArgNote` | `items.ts:136-137` | none | goes |
| `noteOfCardFor` and its uses | `reducer.ts:198-203, 278-281, 399, 415-417` | none | goes |
| the row's `mainArgNote` branch | `ui/chat/renderers/blocks.ts:199-201` | none | goes |
| `PermissionCardData.mainArg`, `PermissionItem.mainArg` | `card.ts:19`, `items.ts:135` | url, mcp, hook cards (`renderers/permission.ts:18, 131`) | **stays** |
| `missingNote`, `pathTarget`, the link-create text branch | `blocks.ts:205-210, 222-232` | the row | **stays** |
| broker's local `describe(ask)` | `broker.ts:299` | log lines | **stays** (unrelated name) |

APPLY re-runs the grep before each removal and keeps anything that turns out to have another caller, noting it in tasks.md.

### Decision 2 (Q2, accepted by Christoph on 2026-12-05 (gate P)). The stale field is dropped when a saved reply is read

**Pick:** `readSavedItems()` (`src/core/chat/transcript/saved.ts:154-167`), the place that already normalises stored items (`readEnding`, the permission's `subagentLabel`, an open card's state), drops `mainArgNote` from tool and permission items with the existing `omit()`. Old files are not rewritten; the field disappears from a file the next time its conversation is saved.

**Why:** dropping it where items are read keeps the types honest (no field the types no longer declare reaches the renderer), costs one line, and needs no format version: ADR 0025's loader already tolerates and normalises optional fields. A saved permission item never held `mainArgNote` (`savedPermission` copies fields one by one), so only tool items can carry it; the permission case is dropped too, for robustness. **Effect on an old row:** a create given a link that was denied before this change showed the card's note unresolved; it now shows the link's note part as text, as any create of a link does (the ADDED requirement's scenario). No stored-format migration is needed; if APPLY finds one is, it stops and reports.

**Alternative:** leave the field and let the renderer ignore it. Rejected: an undeclared field rides along through saves forever.

### Decision 3 (Q3, accepted by Christoph on 2026-12-05 (gate P)). The fallback notice is raised in `chat-view.ts`, where the model is set

**Pick:** in `updateModelSelectValue()`, in the branch that changes `currentThread.model` (`chat-view.ts:443-447`): when the conversation has at least one message, show `new Notice(text)` and log the info line. No helper in `chat-views.ts`.

**How "once" holds:** the branch only runs while the stored model differs from the catalog's first model, and it stores the new model at once. A second catalog load, a second view of the same conversation, or switching back to it, all find the new model offered and take the `isAvailable` branch, so no second notice. A later fallback (the new model also disappears) is a new fallback and gets its own notice.

**"Only when open in a chat view":** the fallback only ever runs in a chat view for that view's current conversation, so there is no background fallback to silence today. A conversation that is not shown keeps its stored model until it is shown.

**Q6, accepted by Christoph on 2026-12-05 (gate P):** a conversation **without messages** falls back silently. A new conversation takes the chat default model; when that default is not offered, every new conversation would otherwise announce a model the user never used in it. The spec's scenario "A conversation without messages falls back silently" says so.

**Names:** the old model is by definition not in the catalog, so it shows as its id; the new model shows as its catalog name (`modelName()`, `chat-view.ts:566-568`), else its id.

### Decision 4 (accepted by Christoph on 2026-12-05 (gate P)). The empty-reply notice is raised in `editor-actions.ts`; the check is a pure helper in core

**Pick:** a pure `completedReplyText(result)` in `src/core/actions/run.ts` returns the trimmed text of a completed reply, `''` for a completed empty one, and `null` for any other status. `EditorActions` (`editor-actions.ts:250-252`) inserts on a non-empty string, shows the notice and logs on `''`, and does nothing new on `null`. The `Notice` stays in `src/ui/`.

### Decision 5 (Q4, accepted by Christoph on 2026-12-05 (gate P)). Heading links in titles read "Note > Heading"

**Pick:** `[[Folder/Note#Heading]]` becomes "Note > Heading", the note's name, then Obsidian's display of the subpath. It matches Obsidian's own link text and the plugin's `NoteIdentity.label` for a subpath (`note-identity.ts:12`), and keeps which note the heading belongs to. "Heading" alone was rejected: two conversations about different notes' "Goals" would read alike.

### Decision 6 (accepted by Christoph on 2026-12-05 (gate P)). The title function stays pure in core and reuses `findWikilinks`

`conversationTitle()` maps the first non-blank line through `titleText(line)` before collapsing spaces and cutting, so the 60 characters count what the user sees. `titleText` uses `findWikilinks()` from `src/core/chat/note-links.ts` (pure, already used for the user's message) and joins the segments back:

| Written | Title shows | Rule |
| --- | --- | --- |
| `[[A]]`, `[[Folder/A]]` | `A` | the last path segment of the link text, `.md` dropped |
| `[[A\|L]]`, `[[Folder/A\|L]]` | `L` | the label, trimmed |
| `[[A#H]]`, `[[Folder/A#H]]` | `A > H` | name, then each `#` part joined by ` > ` |
| `[[A#H\|L]]` | `L` | the label wins |
| `[[#H]]` | `H` | a link to a heading of the same note |
| `![[A]]`, `![[A\|L]]` | `A`, `L` | an embed counts as a link |
| `[[A\\|L]]` (escaped in a table) | `L` | a link text ending in `\` before `\|` has the `\` dropped, then the label rule |
| `[[A` , `A]]`, `[[]]` | as typed | not a link (`findWikilinks` does not match) |
| `` `[[A]]` `` | as typed, with backticks | a code span is never a link |

`findWikilinks`' own `display` gives the full link text (`Folder/A > H`), so `titleText` computes the name from `linktext` itself; it does not change `findWikilinks`. A given name (`thread.title`) is returned as typed. No new export in `src/core/notes/`.

### Decision 7 (Q5, accepted by Christoph on 2026-12-05 (gate P)). No ADR

Each fix stays inside one capability and follows existing ADRs: removals follow ADR 0037's end of cards for plugin tools; the loader follows ADR 0025 and ADR 0019's "optional field of a later version" rule; notices follow the UI's existing `Notice` use. Nothing constrains a future change.

## Texts

| Where | Text |
| --- | --- |
| Fallback notice | `${oldId} is no longer offered. This conversation now uses ${newName}.` (`newName` is the catalog name, else the id) |
| Empty-reply notice | `Copilot's reply was empty. Nothing changed.` |

## Log points

| Source | Level | Text | Details | Redaction |
| --- | --- | --- | --- | --- |
| `chat-session` (the view's existing `host.log('chat-session')`, `chat-view.ts:178`) | info | `Model no longer offered, the conversation falls back` | `{ from: <old model id>, to: <new model id> }` | model ids only; no conversation title or text |
| `editor-actions` (`host.log`) | info | `Action reply empty, nothing inserted` | `{ action: <action name>, model: <model id> }` | no reply, prompt or note text |

No log points for (a) and (d). (a) removes no log line: `describe` never logged.

## Libraries considered

None needed. Reused: `findWikilinks()` (`src/core/chat/note-links.ts`) for (d), `omit()` (`src/core/chat/transcript/omit.ts`) for (a).

## Evidence table (baseline requirements this change touches)

| Requirement | Today | Planned | Test |
| --- | --- | --- | --- |
| chat-session: a missing in-scope path shows unresolved, links once the note exists (stays) | `blocks.ts:205-206, 229-232` | same lines, minus `199-201` | `transcript-view.test.cjs:672` (create row, running/denied/failed), `:683` (resolved after the note exists); task 1.1 adds a saved-item variant |
| chat-session: a path to a missing note in a reply, reasoning or todo item shows unresolved; an undo notice's missing note is not created (renamed requirement, F2) | unchanged | unchanged | existing tests unchanged; no task |
| chat-session: a create of a link shows its note part as text | `blocks.ts:207-209` | unchanged | `transcript-view.test.cjs:748`; `:716`, `:731`, `:738`, `:759` are rewritten (task 2.3) |
| chat-session: fallback to the first model, saved, session closed | `chat-view.ts:431-449` | `chat-view.ts` same method, plus notice and log | none today; task 1.1 adds it to `chat-turns.test.cjs` |
| conversation-history: derived title of a message without links | `titles.ts:26-32` | `titles.ts` `conversationTitle` + `titleText` | `conversation-titles.test.cjs:12, 17, 27`; `:61` ("wikilinks stay as typed") is replaced in task 4.1 |
| editor-actions: a completed non-empty reply is inserted | `editor-actions.ts:250-295` | same, through `completedReplyText` | `chat-turns.test.cjs:721`; task 1.1 adds the replace-mode Keep path if missing |
| conversation-history: older conversations still show | `saved.ts:154-167` | `saved.ts` `readSavedItems` drops `mainArgNote` | `transcript-saved.test.cjs:71, 88`; task 2.2 adds the stale-field case |

## Architecture (ADR 0011)

- Core: `src/core/permissions/`, `src/core/vault-tools/`, `src/core/chat/transcript/` (removals, the loader), `src/core/conversation-history/titles.ts` (title), `src/core/actions/run.ts` (`completedReplyText`). No port is added or changed.
- Adapters: `src/adapters/sdk/permissions.ts` and `copilot-runtime.ts` (the mapping loses `RuleDescriber`).
- UI: `src/ui/chat/renderers/blocks.ts` (branch removed), `src/ui/chat/chat-view.ts` (fallback notice), `src/ui/editor/editor-actions.ts` (empty-reply notice).
- Platform: nothing differs between Windows, macOS and Linux.

## Risks / Trade-offs

- [A future plugin tool that needs a card would want `describe` back] → It is a small, known pattern in the archived `note-link-display` change; re-adding it is cheaper than carrying dead code.
- [An old denied link create now shows text instead of an unresolved link] → Rare (only replies saved between `note-link-create` and `write-without-card`), and the new display is what a running create shows today.
- [The notice could repeat if the stored model fails to save] → The in-memory model is changed before the save, so the view does not show it twice in one session; after a failed save and a restart, one more notice is correct (the conversation still names the old model).
- [Titles change in the history list without a save] → Intended: a derived title is computed; `index.json` catches up at the next save, and the history reads the in-memory threads.

## Migration Plan

No settings migration; no stored-format change. Rollback is reverting the PR; files saved by this version only lack a field the old version treated as optional.

## Open Questions

None. Q1 to Q6, Decisions 1 to 7, the deviation from pick 2 and F2 were accepted by Christoph on 2026-12-05 (gate P).
