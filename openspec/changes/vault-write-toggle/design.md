# Design: vault-write-toggle

## Context

See proposal.md (Why). Today one setting, `vaultToolsEnabled` ("Vault tools in chat", default on), gates every vault tool in three places:

- `VaultTools.tools()` and `VaultTools.agents()` (`src/core/vault-tools/service.ts`) return nothing while it is off.
- Every handler calls `refuseWhenOff` (`src/core/vault-tools/context.ts`): the read tools (`read-tools.ts`, `search.ts`), the write plans before the card (`plan.ts`: `planEdit`, `planCreate`) and the write at Allow once (`write-tools.ts`: `applyPlan`). It logs a warn line and returns `TURNED_OFF` (`results.ts`).
- `chatSystemMessage(on)` (`src/core/chat-session/session-manager.ts`) picks `CHAT_SYSTEM_MESSAGE_VAULT_TOOLS` or `CHAT_SYSTEM_MESSAGE`. `systemMessageKind` names them `vault-tools` / `no-vault-tools` in the "Session created" debug line.

`src/chatView.ts` wires the three providers per new session. Settings are read live (ADR 0012), so a change applies to the next session or call. A session's tool list is fixed when the session is created.

Everything stays in the existing folders: `src/core/vault-tools/`, `src/core/settings/`, `src/core/chat-session/` (core, no Obsidian or SDK imports, ADR 0011) and `src/ui/settings/vault-tools-section.ts` (UI). No new port, folder or adapter. No platform differences: nothing here touches the CLI, its transport or paths.

## Goals / Non-Goals

**Goals:**
- The three read tools and the Notes Explorer are in every chat session. The toggle gates only the two write tools.
- The write path keeps both checks (before the card and at Allow once), with the new refusal.
- The stored key says what it holds, and existing users keep their effective write setting.

**Non-Goals:**
- Changing what a write does once it is allowed, the card, the diff or undo.
- Changing action or inline-edit sessions: they still get no tools and no agents.
- Changing tool rules: they stay registered whatever the setting.

## Decisions

### 1. Reads always on; the toggle filters the write tools

`VaultTools`:
- `get writesEnabled(): boolean` replaces `get enabled()`. It reads `settings().vaultWriteToolsEnabled` live.
- `tools()` returns the three read tools, plus `vault_create_note` and `vault_edit_note` while `writesEnabled`. The order stays: read, list, search, create, edit.
- `agents()` always returns `[NOTES_EXPLORER]`.
- `registerRules()` is unchanged (every rule, whatever the setting).

`context.ts`: `refuseWhenOff` becomes `refuseWriteWhenOff(ctx, tool)` and returns `NOTE_CHANGES_OFF` with the warn line (Decision 6). It is called only in `plan.ts` (`planEdit`, `planCreate`, before the card) and `write-tools.ts` (`applyPlan`, after the plan is taken and before the scope check, as today). `read-tools.ts` and `search.ts` drop their call and their import.

Alternative considered: keep `refuseWhenOff` and pass it a flag for reads. Rejected: reads have nothing left to check, so the read path should not reference the setting at all.

### 2. Settings: key, section and toggle texts

Data section `vaultTools` (`src/core/vault-tools/settings.ts`):

| Setting (tab) | Key | Values | Default |
|---|---|---|---|
| Agents can change notes | `vaultWriteToolsEnabled` | boolean | `false` |
| Allowed folders | `vaultToolsFolders` | list of strings | `[]` (unchanged) |

- `VaultToolsSettings.vaultWriteToolsEnabled` replaces `vaultToolsEnabled`. `keys`, `read` and `write` use only the new key. `read` uses `readBoolean(data.vaultWriteToolsEnabled, false)`. An old `vaultToolsEnabled` that reached the section unmigrated would be dropped like any key the section does not own; the migration (Decision 5) makes sure it doesn't.
- Default **off** (Christoph, 2026-12-02): a fresh install reads notes but offers no changes until the user turns it on.

Renderer (`src/ui/settings/vault-tools-section.ts`), the toggle stays first in the section:

- **Name:** `Agents can change notes`
- **Description** (`VAULT_WRITE_TOGGLE_DESCRIPTION`, replacing `VAULT_TOOLS_TOGGLE_DESCRIPTION`):

  > Agents in the chat always read, list and search your notes, only within "Allowed folders". Turn this on to let them also create and edit notes: each change shows a diff and waits for your approval. New conversations get the write tools; in open conversations, changes are refused while this is off.

- "Allowed folders", its description, the ignored entries and the warning are unchanged. No buttons, so the button-style rule (ADR 0014) has nothing to apply.

### 3. Refusal wording (tool-block-outcomes, ADR 0023)

`results.ts`: `TURNED_OFF` becomes

```ts
export const NOTE_CHANGES_OFF: ToolFailure = refused('note changes off', 'changing notes is turned off in the plugin settings');
```

- Row reason: `refused: note changes off`
- For the model: `Not a user decision: the plugin refused this call because changing notes is turned off in the plugin settings.`

It is built by `refused()`, so `refused: true` and the block shows as refused (red ✕), not denied. Before the card, `plan.ts` turns it into the plan's refusal (`fromToolFailure`, as today), so no card opens. At Allow once, `applyPlan` returns it. Reads can no longer return it.

### 4. System messages

`session-manager.ts`:

- `CHAT_SYSTEM_MESSAGE_VAULT_TOOLS` is renamed `CHAT_SYSTEM_MESSAGE_READ_WRITE`. **Its text is unchanged.**
- New `CHAT_SYSTEM_MESSAGE_READ_ONLY`, based on the read-only "on" text of `vault-read-tools` Decision 8:

  > You are a helpful AI assistant integrated into Obsidian. You can read, list and search the user's Markdown notes with the vault tools (vault_read_note, vault_list_folder, vault_search_notes); use them to find and read the notes the user refers to. When helping users with their documents, provide suggestions, explanations, and content they can use. Never attempt to create, modify, or save files yourself - only provide the content or suggestions. If the user asks you to make changes to their document, provide the modified content that they can review and apply. ` + CHAT_OBSIDIAN_MARKDOWN_INSTRUCTION + ' ' + CHAT_NOTE_LINKS_INSTRUCTION`

- `chatSystemMessage(writesOn: boolean)`: `writesOn ? CHAT_SYSTEM_MESSAGE_READ_WRITE : CHAT_SYSTEM_MESSAGE_READ_ONLY`.
- `systemMessageKind(message): 'read-write' | 'read-only' | 'other'`.
- `src/chatView.ts`: `systemMessage: () => plugin.vaultTools ? chatSystemMessage(plugin.vaultTools.writesEnabled) : CHAT_SYSTEM_MESSAGE`. With no `VaultTools`, the session gets no tools, so its message must name none. `tools` and `agents` stay `plugin.vaultTools?.tools() ?? []` and `plugin.vaultTools?.agents() ?? []`.

**`CHAT_SYSTEM_MESSAGE` stays.** Actions don't use it (`main.ts` passes each action's own `action.system`). It is the right message for a chat session that has no plugin tools: it stays the `ChatSessionManager` default when no `systemMessage` provider is given (tests, and any manager without the vault-tools provider), and the chat view's fallback while `plugin.vaultTools` is null. Removing it would mean either a manager default that names tools the session doesn't have, or a new text for that case. Its kind becomes `other`, because the spec names only the two chat kinds.

### 5. Settings version 4: rename with a migration (Christoph, 2026-12-02, D1)

`src/core/settings/migrations.ts`: `SETTINGS_VERSION` goes from 3 (the value on `release/1.5` at `b5860ec`) to **4**. New `MIGRATIONS[3]`:

```ts
// 3 → 4 (vault-write-toggle): "Vault tools in chat" becomes "Agents can change notes", which gates
// only the write tools. A boolean vaultToolsEnabled moves to vaultWriteToolsEnabled; any other
// value is dropped, so the section's default (off) applies. The old key always goes.
(data) => {
  const { vaultToolsEnabled, ...rest } = data;
  const result: Record<string, unknown> = { ...rest, settingsVersion: 4 };
  if (typeof vaultToolsEnabled === 'boolean' && !('vaultWriteToolsEnabled' in data)) result.vaultWriteToolsEnabled = vaultToolsEnabled;
  return result;
},
```

| Stored at version 3 | After 3 → 4 | Effect |
|---|---|---|
| `vaultToolsEnabled: true` | `vaultWriteToolsEnabled: true` | writes stay on |
| `vaultToolsEnabled: false` | `vaultWriteToolsEnabled: false` | writes stay off; reads now on |
| missing | nothing added | default off |
| non-boolean (`"no"`, `1`, `null`) | nothing added, old key removed | default off |

An existing `vaultWriteToolsEnabled` wins (same rule as step 1 → 2). It can't occur in real version 3 data, but this keeps the step safe to run twice. Like every step, it is pure, and the file is written on the next save (ADR 0013).

**Consequences, accepted with D1:**
- **Downgrade.** After the first save, `data.json` holds version 4. An older plugin (a BRAT tester going back one RC) sees a newer version and opens the data read-only, with the notice (ADR 0013): changes are lost at restart. It also doesn't know `vaultWriteToolsEnabled` and finds no `vaultToolsEnabled`, so it uses its own default, on (all vault tools, including writes; each write still shows its card). Upgrading again restores the stored value. See Open Questions.
- **Data without the key.** A version 3 file without `vaultToolsEnabled` comes from a user who never saved a setting since vault tools shipped, and who therefore had the old default (on). That user now gets writes off. This follows from the default-off decision and is accepted.

### 6. Logging (ADR 0015)

| Source | Level | Where | What | Change |
|---|---|---|---|---|
| `vault-tools` | warn | `context.ts` `refuseWriteWhenOff`, called from `plan.ts` (`planEdit`, `planCreate`: before the card) and `write-tools.ts` (`applyPlan`: at Allow once) | `Write called while note changes are off: <tool>` | replaces `Called while vault tools are off: <tool>`; write tools only. Tool name only, no path or text |
| `vault-tools` | — | `read-tools.ts`, `search.ts` | — | **removed**: read tools log nothing about the toggle |
| `chat-session` | debug | `session-manager.ts` "Session created" | same fields; `systemMessage` is `read-write`, `read-only` or `other`; `tools` is 5 or 3; `agents` is always `['notes-explorer']` | kinds renamed; no new field |

No new info lines. Changing the setting gets no new log line. Nothing new to redact: no line carries note text, paths beyond today's, or the system message's text.

### 7. Libraries

None. This is one toggle on Obsidian's `Setting` API, a filter in `VaultTools`, and a migration step in existing code.

### 8. No ADR

This narrows one capability's setting and decides nothing across capabilities. ADRs 0021–0024 don't name the setting, so none needs a note.

## Risks / Trade-offs

- [A user who relied on "off" to keep the agent out of their notes now gets reads] → The migration keeps writes off for them. Reads stay inside "Allowed folders", which is the documented lever, and the toggle's description says reads are always on.
- [Open sessions keep their tool list] → A session created with writes on still offers the write tools after the toggle is turned off. Its calls are refused before the card and at Allow once with "refused: note changes off", as today. A session created with writes off can't gain them; a new conversation can.
- [The read-only message could make the model say it can't change notes even after the user turns writes on] → The message is chosen per new session, like the tool list, and the toggle's description says new conversations get the write tools.
- [Downgrade across version 4] → Read-only session with a notice (ADR 0013). Accepted (Decision 5).

## Migration Plan

Shipped in the next `release/1.5` RC. On load, version 3 data migrates in memory, and the next save writes version 4. Rollback means installing the previous RC, which opens the data read-only (Decision 5). No manual steps.

## Open Questions

- **Downgrade default.** A downgraded plugin finds no `vaultToolsEnabled` and uses its default (on), so a user who had writes off sees the write tools again until they upgrade. If that matters, step 3 → 4 could keep `vaultToolsEnabled` next to the new key (the section would ignore it, and the older plugin would honour it). That needs a decision against the "removes the old key" in the brief. It doesn't change the specs or the task breakdown, only one line of the step and its test.
