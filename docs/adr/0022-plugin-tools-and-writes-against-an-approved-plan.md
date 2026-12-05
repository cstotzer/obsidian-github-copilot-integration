# 0022. Plugin tools are core definitions passed per session, and a write runs only against the plan the user approved

- Status: Accepted (2026-12-01, with `vault-read-tools`; `vault-write-tools` reviews the write part again); superseded in part by [0037](0037-agent-note-writes-apply-without-a-card-while-note-changes-are-on.md)
- Date: 2026-12-01
- Capabilities: vault-tools, tool-permissions, chat-session; later semantic-context and the rest of vault-tools (M3)

## Context

The first slice of `vault-tools` gives chat agents their first plugin tools, registered as SDK custom tools (`tools.definitions`). ADR 0021 already says that a plugin tool registers a rule, that read tools are allowed and that write tools ask without a session option. It leaves open how a tool reaches a session and how a write's approval card can show the change.

Probes of 2026-12-01 (CLI 1.0.117, SDK 2.0.4; `vault-read-tools` and `vault-write-tools` design.md):

- A handler that returns `{ resultType: 'failure', textResultForLlm, error }` gives the model the text and shows `success: false` with `error.message` in `tool.execution_complete`. A handler that **throws** loses its message: the model and the event see only "Tool execution failed".
- For a tool without `skipPermission`, the permission request arrives before the handler runs and carries the full arguments. A rejected request never runs the handler.
- The CLI runs the handler only after it got an approval, but the handler gets only the arguments. It does not get what the card showed.
- A note can change between the moment the card opens and the moment the handler runs: the user may edit it while the card waits.

`semantic-context` and the rest of `vault-tools` add more plugin tools. They need the same contract.

## Decision

- **Plugin tools are core definitions.** A plugin tool is a `PluginTool` in core (`src/core/ports/copilot-runtime.ts`): name, description for the model, JSON-schema parameters, `access: 'read' | 'write'`, and a handler that returns a `PluginToolResult` (success text, or a failure with a message for the model and a short reason for the transcript). It holds no SDK types (ADR 0011).
- **Passed per session.** Chat sessions get their plugin tools in `SessionOptions.tools` when they are created. The SDK adapter maps them to SDK `Tool` objects: `skipPermission` for read tools only, `defer: 'never'`. Action and inline-edit sessions get none. A capability that turns its tools off gives new sessions none, and its handlers refuse while it is off, so open sessions stop using them too.
- **Handlers never throw.** Each tool returns a failure result for every refusal. A refusal by the plugin (scope, tools off, no match, note changed, no approved plan) starts with "Not a user decision: the plugin refused this call because …", whether it is sent as a failure result or as a rejection's feedback, so the model never takes it for the user's answer. The SDK adapter also wraps each handler: an exception becomes a failure result ("The tool failed inside the plugin") and an error log line.
- **A write is prepared before its card.** A write tool's rule has `prepare(args, toolCallId)`. The broker awaits it before it decides. It returns either a refusal, which is denied without a card and with that "Not a user decision" feedback, or a plan: the path, the text before (none for a new note) and the text after. The card shows that plan as a diff.
- **A write runs only against the approved plan.** The plan is kept in core by tool call id. The handler takes the plan of its call, never one rebuilt from the arguments, and writes only if the note still holds the plan's before text (or, for a new note, still does not exist). Otherwise the call fails with "the note changed, read it again".
- **Plans are cleaned up with their card and turn.** The broker releases a plan when its card is denied, and releases every plan it prepared and the handler has not taken when the turn is cancelled or ends, the conversation switches, or the view or session closes. A plan never outlives its turn, so a late handler finds none and writes nothing.
- **Sub-agents get the plugin tools too.** Starting a sub-agent asks (ADR 0021). Its write cards show inside its block and name it.

## Alternatives considered

- **Recompute the change in the handler.** Simpler, but the write could differ from what the card showed when the note changed meanwhile.
- **Deny refused writes with no card, or allow them and let the handler fail.** Allowing a write tool by rule, even one that will fail, weakens "writes always ask". Denying gives the model the reason as feedback. The CLI prefixes it with "The user rejected this tool call", so the feedback starts with "Not a user decision: …".
- **SDK tool objects built in each capability.** This would spread SDK types outside `src/adapters/sdk/` (ADR 0011).
- **Let handlers throw.** The message is lost (probe), so the agent could not tell the user why.

## Consequences

- `semantic-context` defines its tools as read `PluginTool`s and passes them through the same session option.
- Every write tool in M3 (delete, rename, move, frontmatter) provides `prepare`, and the card shows its plan.
- The broker's `handle` awaits the rule's `prepare` for write tools. A slow preparation delays the card, not the CLI: the CLI waits for the answer (ADR 0021, P7).
- Plans live in memory and end with the plugin. They are never saved.
