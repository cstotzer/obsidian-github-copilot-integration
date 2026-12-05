# Proposal: gap-cleanup-1

## Why

Four small gaps from the known-gaps register each leave the user with a wrong or silent result: a model switch nobody announced, an editor action that seems to do nothing, and a conversation title full of link syntax. And since `write-without-card`, the code meant for approval cards that name a note can no longer run: no plugin tool opens a card any more (reads skip the permission request, writes are allowed by rule). That code makes the transcript and permission code harder to read, and a chat-session requirement still describes it.

## What Changes

- **(a) The rest of the unreachable note-label code goes.** `mainArgNote` leaves the permission request, the card data, the permission and tool items, the reducer (the copy from a card to its tool row), the SDK mapping and the tool row's renderer. The tool rules' `describe`, `ToolRuleRegistry.describe`, the SDK's `RuleDescriber`, `describeSearch`, `noteForDisplay` and `notePathForDisplay` go with it, because no card for a plugin tool can open. The tool row's own unresolved link for a path to a missing note (`missingNote`) stays. Conversations saved before this change still load: the stale field is dropped when a saved reply is read. No user-visible behaviour of a running chat changes.
- **(b) A notice when a conversation's model falls back.** When the catalog no longer offers a conversation's model and the chat view switches it to the first model, a notice says so, naming the old and the new model: "*Old* is no longer offered. This conversation now uses *New*." The fallback itself is unchanged.
- **(c) A notice when an editor action's reply is empty.** A completed reply that is empty after trimming still changes nothing, and now shows "Copilot's reply was empty. Nothing changed." Failed, timed-out and cancelled runs keep their current behaviour.
- **(d) Titles show link labels.** A title derived from the first message shows every wikilink in it as its label, or as the note's name when it has none (`[[Folder/Note|Label]]` → "Label", `[[Folder/Note]]` → "Note"). A name the user gave stays as it is. No migration: a derived title is computed, and `index.json` takes the new title the next time the conversation is saved.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-session`: REMOVED "A tool call's path to a note that does not exist shows the note's label" and ADDED "A tool call's note that does not exist yet shows its label" (the card's note goes; the scenarios describe a row whose note does not exist yet and then does; same path behaviour under a new name, because strict validation refuses the MODIFIED form). REMOVED "Paths to missing notes in a reply show as unresolved links" and ADDED "A path to a missing note in a reply shows as an unresolved link" (unchanged, except that the scenario "A missing note on a card still is not created" becomes "A missing note in an undo notice still is not created"; F2). MODIFIED "A conversation whose model is not offered falls back to the first model" (a notice).
- `editor-actions`: ADDED "An empty reply from an editor action changes nothing and says so".
- `conversation-history`: MODIFIED "A conversation has a title" (links show as their labels).
- `tool-permissions`: no delta. No requirement there still names the card's note label (`write-without-card` removed the last two).

## Out of scope

- Two gaps moved to a later change, `gap-cleanup-2`: replies whose embeds load late leave the view short of the bottom, and a reply cut off by closing its chat view is saved as `completed`.
- Any other note-label behaviour: the tool row's link for a missing path (`missingNote`), its found link, and the note picker stay as they are.
- A setting for either notice; renaming stored titles; changing which model the fallback picks.
- The editor-actions rows F5, F17, F19 and F20; `![[Note]]` rendered as an embed in a user message; Copy and Insert on cancelled replies.
- The user guide and the known-gaps register, which are updated after the merge.

## Settings and log output

- **plugin-settings:** no setting is added, renamed or removed; no migration (ADR 0013). Conversations are not settings (ADR 0025) and their stored format does not change.
- **diagnostics-logging:** two new info lines. `chat-session`: a conversation's model fell back (old and new model id). `editor-actions`: a completed reply was empty and nothing was inserted (action name and model). No message or note text. No log points for (a) and (d).

## Known gaps

From the PM register (`known-gaps.md`):

- **Fixes (tool-permissions):** "Unreachable note-label code on approval cards … `mainArgNote` on the card data, the reducer's copy to the tool row, the SDK mapping, the row's unresolved link, the read rules' `describe`." Status after merge: fixed.
- **Fixes (chat-session):** "When the conversation's model is not in the catalog, the picker switches to the first model and starts a new session without telling the user." Status after merge: fixed.
- **Fixes (editor-actions):** "A completed reply that is empty after trimming changes nothing and shows no notice." Status after merge: fixed.
- **Fixes (conversation-history):** "A conversation's title is made from the first message as typed, so a message that starts with a picked link gives a title with the raw `[[Folder/Note\|Label]]`." Status after merge: fixed.
- **Found and fixed (chat-session, F2 at gate P):** the scenario "A missing note on a card still is not created" of "Paths to missing notes in a reply show as unresolved links" is about an undo notice, not a card. Renamed in this change (spec wording only). Status after merge: fixed.
- **Found:** `docs/architecture.md` still describes `mainArgNote` on the tool row and the card, and `describe()` in `note-ref.ts` (updated in this change, task 2.4).

## Impact

- Core: `src/core/permissions/` (`types.ts`, `card.ts`, `rules.ts`), `src/core/vault-tools/` (`service.ts`, `note-ref.ts`), `src/core/chat/transcript/` (`items.ts`, `reducer.ts`, `saved.ts`), `src/core/conversation-history/titles.ts`, `src/core/actions/run.ts`.
- Adapters: `src/adapters/sdk/permissions.ts`, `src/adapters/sdk/copilot-runtime.ts` (the `RuleDescriber` type on `toolRules`).
- UI: `src/ui/chat/renderers/blocks.ts`, `src/ui/chat/chat-view.ts`, `src/ui/editor/editor-actions.ts`.
- Docs: `docs/architecture.md`.
- No new dependency, no ADR, no SDK or CLI change.
