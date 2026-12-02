# 0019. The chat transcript is a timeline of typed items, built in core from core turn events

- Status: Accepted
- Date: 2026-11-30
- Capabilities: chat-session, conversation-history, chat-controls, tool-permissions, chat-commands, custom-agents, vault-tools, mcp-servers

## Context

Until now a chat reply was one string. `runTurn` passed on only text deltas, and the chat view showed them as plain text. FR-4 asks the chat to show tool calls, MCP calls and sub-agents while they run. Several later capabilities will show their own work in the same reply:

- tool-permissions: approval cards;
- chat-controls: edit and rewind points;
- chat-commands: command results;
- custom-agents: delegation;
- vault-tools: diffs and undo.

The SDK reports all of this as `SessionEvent`s, about 200 event types in SDK 2.0.4, in public preview. The CLI also sends event types that are not in the SDK's union (`model.*`, seen in the probe of 2026-12-01). ADR 0011 keeps SDK types out of core. The chat-transcript probe (CLI 1.0.117) showed that the events carry stable ids: `toolCallId` for tool calls, `agentId` for sub-agent events, `reasoningId` for reasoning and `messageId` for text. So a reply can be rebuilt as an ordered list of parts, each keyed by an id.

Every capability that adds to the reply needs to know where its part lives, how it is keyed, and how it is saved. Without a shared model each would bolt its own DOM onto the reply.

## Decision

- **A reply is a timeline of typed items.** `TranscriptItem` is a tagged union in `src/core/chat/transcript/`. The kinds:
  - `user`;
  - `text`: Markdown, with a streaming flag;
  - `reasoning`;
  - `tool`: id, name, title, MCP server, status, summary, progress, output, detail;
  - `subagent`: its own nested items;
  - `notice`: error, cancelled, inactive, compaction, interrupted.

  The kinds `permission` and `question` are reserved. Their shape is fixed when tool-permissions and the question change add them. A new kind is added to the union. Nothing else in a reply is added outside the items.
- **Items have stable ids.** A tool item's id is its tool call id, so an approval card or a later event finds it. A text item's id is its message id, and a reasoning item's id is its reasoning id. A notice gets a generated id. An event for a tool call that has no item yet creates the item.
- **Core turn events, mapped in the SDK adapter.** `src/adapters/sdk/` maps each `SessionEvent` to a core `TurnEvent` (`src/core/turn/events.ts`) or drops it. Core never imports SDK types. A dropped event still reaches `runTurn` as a content-free `activity` event, so the inactivity rule sees every event the CLI sends. Adding an SDK event to the transcript means one mapping in the adapter and one case in the reducer.
- **A pure reducer.** `reduce(state, event) → { state, changed, anomalies }` builds the items. It takes no clock, no DOM and no logger. Times come in on the events, and the caller logs the anomalies. Folding of consecutive MCP calls is done by a separate pure function at render time, not stored in the items.
- **The UI renders by id and by kind.** `src/ui/chat/` has one renderer per kind. It updates only the items the reducer reports as changed.
- **The saved form is the same model, compacted.** A saved reply holds its items in the shape of the live ones, cut to fixed limits, without reasoning (conversation-history). The reply text that Copy and Insert use is derived from the `text` items, not stored on its own. The message's `content` field holds that text for older versions and for search.

## Alternatives considered

- **Keep the reply a string and add HTML for tools.** That is fast once. But every later capability would parse or patch the string, and saved replies could not be shown again.
- **Render straight from SDK events in the view.** Less code. But SDK types would reach `src/ui/` (against ADR 0011), and each SDK change would touch the view. Nothing would be testable without the DOM.
- **Keep the raw event log and rebuild the view from it on load.** Exact replay, but the log is large: a short probe turn sent 300 events. It also holds prompts, reasoning and full tool output, which the saved data should not keep.
- **One generic "block" kind with free-form fields.** Flexible, but nothing checks the fields, and each renderer guesses what is present.

## Consequences

- Every capability that adds to a reply adds a kind or extends one. It adds a mapping in the adapter, a case in the reducer and a renderer, and says how the kind is saved.
- tool-permissions renders its approval card into the `permission` kind, keyed by the tool call id, next to the tool item.
- The question change does the same with `question`, keyed by the request id.
- Saved replies change shape. Settings version 3 migrates old replies to one `text` item (ADR 0013). A downgrade reads `content` and keeps the unknown `items` key.
- The reducer and the mapping are tested from recorded, redacted event fixtures. An SDK update re-runs them, and a new event type that matters shows up in the adapter's debug line for dropped types.
- The transcript is not a full audit log. What the user sees after a restart is the compact form.
