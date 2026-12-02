# Design: resume-dividers

## Context

`conversation-resume` resumes a conversation's last Copilot session on its next message (ADR 0026). A failed resume sends a `session-not-resumed` turn event; the transcript reducer turns it into a root notice of kind `not-resumed`, which `NoticeView` (`src/ui/chat/renderers/simple.ts`) shows as a muted italic line with a neutral marker. A successful resume shows nothing. Review asked for a green "Resumed" divider and a red divider for the not-resumed line.

## Goals / Non-Goals

**Goals:** a visible, saved marker for both outcomes; theme colours; no change to resume behaviour.

**Non-Goals:** dividers for other notices; model or session details in the divider.

## Decisions

### 1. A `session-resumed` turn event, like `session-not-resumed`

The session manager already knows the outcome of `openSession`. It returns `resumed: true` when this call resumed the session (not when it reused an open one), and `sendMessage` emits `{ type: 'session-resumed' }` before the turn, in the same place it emits `session-not-resumed`. The reducer adds a root notice of the new `NoticeKind` `resumed` with the text "Resumed" (`RESUMED_TEXT`). Like the other notices it is saved, so a reopened conversation shows it. Alternative considered: a flag on the reply instead of a notice. Rejected: notices are already the saved, ordered way to put a line into a reply, and the not-resumed line is one.

Code stays in place per ADR 0011: the event and the notice are core (`src/core/turn/`, `src/core/chat/transcript/`), the divider is UI (`src/ui/chat/renderers/simple.ts`).

### 2. The renderer draws `resumed` and `not-resumed` as dividers

`NoticeView` renders these two kinds as a divider instead of a marker row: the entry gets `copilot-transcript-divider` and `is-resumed` or `is-not-resumed`, and holds a wave, the label and a wave. The divider takes the full width of the column (no gutter padding) and has no marker, and it draws no piece of the reply's line, so the line starts at the reply's first marker below it. A saved `not-resumed` notice from before this change renders as the red divider too, since the kind is the same. Unknown kinds keep the neutral row.

### 3. The wave is a CSS mask over a theme colour

Each wave is an element whose background is the divider colour, masked by a small repeating SVG wave (`mask-image`, with the `-webkit-` form). The colour comes from the theme: `--color-green` for resumed and `--color-red` for not-resumed, through one custom property `--copilot-divider-color`; the label uses the same colour. No hex values. The label does not shrink the waves below a minimum width, and wraps on a narrow view.

## Log points

No log points. The existing `chat-session` info "Session resumed" and warn "Session could not be resumed; starting a new one" are unchanged.

## Risks / Trade-offs

- A theme without `--color-green` or `--color-red` → the divider falls back to `--text-success` / `--text-error`, then to the text colour (`var()` fallbacks).
- More visual weight in the transcript → only one divider per resume, on the first reply.

## Platforms

No platform differences; CSS masks are supported by Obsidian's Electron on Windows, macOS and Linux.
