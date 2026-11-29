# 0015. One logger with named sources, redaction in core, no direct console use

- Status: Proposed
- Date: 2026-11-29
- Capabilities: diagnostics-logging; every capability that logs (runtime-connection, chat-session, conversation-history, vault-context, custom-agents, mcp-servers, tool-permissions, semantic-context, vault-tools, editor-actions, plugin-settings)

## Context

FR-14 and `openspec/config.yaml` require that tokens and MCP credentials never appear in logs. ADR 0008 decided where the log file goes. The product spec gives `diagnostics-logging` the logger and leaves "what each capability logs and when" to each capability. Every later change adds log points, so how they log has to be the same everywhere. That covers which API they call, how a line says where it came from, and where redaction happens. Today the code calls `console.*` directly, in 29 places.

## Decision

- **One logger, one API.** Code logs only through a `Log` from the core logger (`src/core/diagnostics/`): `log.error/warn/info/debug(message, ...details)`. The signature mirrors `console`. Code in `src/` does not call `console.*`; ESLint `no-console` enforces this. The exceptions are the console sink and the settings store's fallback default.
- **Named sources.** Each `Log` comes from `logger.forSource(name)`. The name is the capability name from `docs/product-spec.md` (for example `runtime-connection`), or the module name for code without one. Every line shows it.
- **Redaction in core, before any sink.** The logger redacts the message and the details before it builds the record, both structurally for secret-named keys and header values and by text pattern. Sinks (`LogSink` port) receive only redacted, formatted lines. A new sink can't leak what the file sink doesn't. A capability that knows a secret value, such as a configured MCP credential, registers it with `logger.addSecret()`.
- **Sinks are adapters; libraries stay inside them.** Writing and rotating files is done by a library (`rotating-file-stream`) inside `src/adapters/node/`, behind `LogSink`. Core never imports a logging or file library, so a sink library can be replaced without touching any log point.
- **Pass details, don't pre-format.** Log points pass errors and objects as details instead of building strings from them, so structural redaction sees the keys.
- **Levels mean the same everywhere:**
  - error: something failed that the user may notice
  - warn: something unexpected, but the plugin handled it
  - info: results and state changes, at most a few per user action
  - debug: progress and detail
- **Developer console mirror.** Errors and warnings also go to the developer console, and everything does while the log file can't be written.

## Alternatives considered

- **Each capability uses `console` and a global hook patches it to write the file.** That needs no new API, but redaction would only see formatted strings, sources would be missing, and patching globals affects other plugins.
- **A full logging framework (for example winston or pino) used directly by every capability.** Every log point would depend on a third-party API. The heavier frameworks bring transports and dependencies that the renderer and the bundle don't need. Redaction would be configured per framework instead of tested in core.
- **Redaction in each sink.** Every new sink would have to repeat it, and one that forgets leaks.
- **A logger instance per capability, with its own level.** That is more settings with little benefit, and FR-14 asks for one level.
- **Structured JSON lines.** Easier to parse, harder for users to read when they attach a log to a bug report. The line format can change later without changing this API.

## Consequences

- Each capability change adds its log points through `forSource('<capability>')`, and chooses levels by the rule above.
- A new outside system that handles secrets, such as MCP config or Smart Connections, adds redaction cases and tests in core with its change.
- Tests that load `main.ts` or modules using the logger can pass a recording `Log` fake. Assertions on log output check source, level and text.
- `no-console` catches leftover `console.*` calls in review and CI.
