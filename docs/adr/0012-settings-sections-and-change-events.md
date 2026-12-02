# 0012. Settings are sections owned by capabilities, with typed change events per section

- Status: Accepted
- Date: 2026-11-29
- Capabilities: plugin-settings; every capability that owns settings (runtime-connection, chat-session, conversation-history, vault-context, editor-actions, diagnostics-logging and later ones)

## Context

FR-15 asks for settings that apply without a restart. The product spec (`plugin-settings` row) says each capability owns its own options, and `plugin-settings` owns the shared machinery. The first settings store (`plugin-settings-store`) needs a data model and a way to tell other parts of the plugin that a setting changed. Its first users are already known: runtime-connection 4a restarts the CLI when the CLI path changes, `diagnostics-logging` applies its log level, and `plugin-settings-tab` builds one tab section per capability. The way capabilities declare their settings and receive changes constrains all of them, so it is decided once.

Today's code edits settings objects in place: the settings tab assigns a field and then saves, and the chat view appends messages to a conversation during streaming and then saves.

## Decision

- **Sections.** Settings are grouped in sections. Each section belongs to one capability (or, for the stored chat data, to the capabilities that share that stored object) and is declared in that capability's `src/core/` module as a `SettingsSection<T>`: its id, the top-level keys of the data file it owns, a `read` that builds a valid `T` from the data (defaults and fallback per field, never throws), and a `write` that turns `T` back into those keys. The store is created with the list of sections; `main.ts` passes them in. Sections never share a key.
- **One live value per section.** `store.get(id)` returns the one in-memory value of the section, shared by every reader. Writers change it and call `store.save(id)`, or use `store.update(id, change)`.
- **Typed change events per section.** `store.subscribe(id, listener)` returns an unsubscribe function. After each `save(id)` that changed at least one top-level field of the section, listeners get `{ section: id, value, changed }`, where `changed` lists the section's top-level field names that differ from the last save or load. Events are sent when the save is requested, before the disk write, so a change applies at once. They are not sent on load. A listener that throws does not stop other listeners or the save.
- Events go through a small typed emitter in `src/core/events/`. Core never calls the UI. The UI and adapters subscribe.

## Alternatives considered

- **One generic event per key** (`subscribe('cliPath', …)`). Keys become strings, with no type tying a key to its value. A subscriber that needs two keys (`cliPathOverride` and `cliPath`) gets two events for one change. For list fields such as `actions` or the conversations, a key-level event says nothing more than the section-level one.
- **One event for all settings.** Every subscriber filters for what it cares about, and a chat save would wake the runtime connection.
- **Immutable snapshots with the previous value in each event.** This is cleaner to reason about, but it needs a deep copy of the chat data on every save and a rewrite of the chat view's in-place streaming. That is too large a change for a refactor that keeps behaviour.

## Consequences

- A capability adds its settings by declaring a section in its core module and adding it to the list in `main.ts`. Its events and types come with it. `diagnostics-logging` is the next one.
- A subscriber compares `changed` with the fields it cares about. Field-level granularity is enough for the known users.
- Because values are shared and edited in place, a reader must not keep a copy and expect it to stay current. It reads `get(id)` again, or subscribes.
- Computing `changed` compares each top-level field with the last saved one. For the chat data, that means serialising the conversations once more per save. This is accepted for now. Moving the conversations into their own storage (conversation-history) removes the cost.
  - Note (2026-12-02): the change `conversation-store` moves the conversations out of the settings ([ADR 0025](0025-conversations-are-stored-outside-the-plugin-data-file.md)). The chat section then holds only `autoIncludeContext`, so this cost goes away. Conversations are saved per conversation by their own store, which sends no change events.
