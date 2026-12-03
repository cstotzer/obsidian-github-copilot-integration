# Design: subtle-dividers

## Context

See proposal.md (Why). Today `NoticeView` (`src/ui/chat/renderers/simple.ts:95-104`) draws the `resumed` and `not-resumed` notices as `copilot-transcript-divider` with `is-resumed` / `is-not-resumed`, holding a `-wave` span, a `-label` span and a `-wave` span (archived `2026-12-02-resume-dividers`, design.md Decision 2). `styles.css:1019-1066` colours the divider through `--copilot-divider-color` (`--color-green` / `--color-red` with fallbacks) and draws each wave as that colour masked by a repeating SVG (`mask-image`, Decision 3 there). `tests/transcript-view.test.cjs:453` asserts two waves; `tests/chat-styles.test.cjs:33` forbids hex, `rgb()` and `hsl()` in the "Chat View" and "Chat transcript" sections.

Architecture (ADR 0011): the change is UI only, in `src/ui/chat/renderers/` and `styles.css`. No port, folder or core module is added or used beyond what `NoticeView` already uses. The reducer, the turn events, the saved notice (`saved.ts`) and the session manager stay as they are, so a saved notice from before this change renders in the new look with no migration.

## Goals / Non-Goals

**Goals:**
- The look Christoph approved, in light and dark themes, with theme variables only.
- Tests that fail if the wave, green or red come back.

**Non-Goals:**
- Any change to when a divider shows, its text, or the other notices.
- A general notice redesign.

## Decisions

### 1. The look (accepted by Christoph, approved preview, 2026-12-03)

| | "Resumed" (`is-resumed`) | "Earlier turns" (`is-not-resumed`) |
| --- | --- | --- |
| Label | `--text-muted`, italic, `--font-ui-smaller`, normal weight | `--text-muted`, upright, `--font-ui-smaller`, normal weight |
| Glyph | ↺ (U+21BA) before the label, `--text-faint` | ⚠ (U+26A0 followed by U+FE0E, text presentation) before the label, warning tone at 80% (`color-mix(in srgb, <warning> 80%, transparent)`) |
| Line, both sides | straight, `var(--border-width, 1px)` solid `--background-modifier-border` | straight, `var(--border-width, 1px)` solid, warning tone at 45% (`color-mix(in srgb, <warning> 45%, transparent)`) |

`<warning>` is `var(--color-orange, var(--text-warning, var(--text-muted)))`, the same fallback chain style as today (the chat already uses `--color-orange` for warnings, `styles.css:847`, `:895`). No green, no red, no wave, no colour literal. U+FE0E keeps ⚠ from rendering as a colour emoji on macOS and Windows.

The values in this table (variables, opacities, glyph code points) are **Proposed** as the faithful rendering of the approved preview; the look itself is accepted.

### 2. The glyph is a DOM element (Proposed)

`NoticeView` renders `line · text(glyph, label) · line`:

```
div.copilot-transcript-entry.copilot-transcript-notice.copilot-transcript-divider.is-resumed
  span.copilot-transcript-divider-line
  span.copilot-transcript-divider-text
    span.copilot-transcript-divider-glyph  (aria-hidden="true", "↺")
    span.copilot-transcript-divider-label  ("Resumed")
  span.copilot-transcript-divider-line
```

- The `-wave` spans become `-line` spans; the old class name would describe a shape it no longer has.
- The glyph and label sit in one `-text` span so the glyph hugs the label (a small gap) while the lines keep the divider's wider gap; the label keeps its own span, so its text stays exactly the notice's text (`Copy` and tests read it unchanged).
- The glyph is `aria-hidden`, so a screen reader reads only the label.

Alternatives considered:
- **CSS `::before` on the label with `content`:** keeps the renderer's structure, but the glyph is not testable without Obsidian and screen readers may read generated content. Rejected.
- **Obsidian icons through `setIcon` (`rotate-ccw`, `alert-triangle`):** matches other icons in the chat, but is not the approved preview (text glyphs) and adds an SVG per divider. Rejected; can follow later if Christoph prefers it.

### 3. CSS: straight hairline, per-kind custom properties (Proposed)

- `.copilot-transcript-divider` keeps its layout (flex row, `align-items: center`, `gap: var(--size-4-2)`, no left padding, `min-height: var(--copilot-first-line)`, `::before` marker hidden) and sets `color: var(--text-muted)`.
- `--copilot-divider-color` is replaced by two properties set per kind: `--copilot-divider-line` and `--copilot-divider-glyph`.
- `.copilot-transcript-divider-line`: `flex: 1 0 var(--size-4-8); height: 0; border-top: var(--border-width, 1px) solid var(--copilot-divider-line);` No `mask-image`.
- `.copilot-transcript-divider-text`: `display: inline-flex; align-items: baseline; gap: var(--size-4-1); min-width: 0;` and wraps on a narrow view as the label does today.
- `.copilot-transcript-divider-glyph`: `color: var(--copilot-divider-glyph); flex: none;`
- `.copilot-transcript-divider-label`: as today without `font-weight: var(--font-semibold)`; `.is-resumed .copilot-transcript-divider-label` adds `font-style: italic`.
- The wave rule with its SVG data URL is removed.

### 4. Stale comments in core (Proposed)

`src/core/chat/transcript/reducer.ts:432` and `:436` say the notices are "shown as a red divider" / "a green divider". They are updated to "shown as a divider" (comment only; no code in `src/core/` changes). Alternative: leave them, keeping core untouched. Rejected: a comment that names the old colour misleads the next reader.

### Libraries considered

None needed: CSS and the existing renderer.

## Log points

No log points (CSS and markup only). The existing `chat-session` info "Session resumed" and warn "Session could not be resumed; starting a new one" are unchanged.

## Evidence

| Requirement / scenario | Planned code | Test |
| --- | --- | --- |
| Divider: straight line both sides, no marker | `src/ui/chat/renderers/simple.ts` `NoticeView.update` (~:99-104); `styles.css` `.copilot-transcript-divider-line` | `tests/transcript-view.test.cjs` dividers case (two `-line`, no `-wave`, no dot); `tests/chat-styles.test.cjs` (no `mask-image` in divider rules; line uses `border-top`) |
| "Resumed": muted text, resume glyph, border-colour line, no green | `NoticeView` glyph "↺"; `styles.css` `.is-resumed` | `tests/transcript-view.test.cjs` (glyph text, `aria-hidden`); `tests/chat-styles.test.cjs` (`.is-resumed` uses `--background-modifier-border`; no green/success variable in divider rules) |
| "Earlier turns": warning glyph, faint warning line, no red | `NoticeView` glyph "⚠︎"; `styles.css` `.is-not-resumed` | `tests/transcript-view.test.cjs`; `tests/chat-styles.test.cjs` (`.is-not-resumed` uses the warning variable; no red/error variable in divider rules) |
| A divider saved before this change | unchanged `saved.ts`, same notice kinds | existing `tests/transcript-saved.test.cjs` (notice read back) plus the dividers case (renders by kind) |
| Theme colours, light and dark | `styles.css` theme variables only | `tests/chat-styles.test.cjs` "no colour literal"; UI check 2.2 |
| When dividers show, their text, saved (unchanged scenarios) | unchanged core | existing `tests/chat-session-manager.test.cjs`, `tests/transcript-reducer.test.cjs`, `tests/chat-turns.test.cjs` |

Untested by unit tests: the look itself (does it read calm, is it legible in both themes). Checked in UI check 2.2; the taste check is for Christoph (human).

## Risks / Trade-offs

- [A theme without `--color-orange` or `--text-warning`] → the warning tone falls back to `--text-muted`; the divider is then plain grey, still readable.
- [`color-mix()` unsupported] → Obsidian's Electron supports it, and `styles.css:441` already uses it.
- [⚠ drawn as colour emoji on some platform] → U+FE0E requests text presentation; the UI check looks at it on macOS. Windows and Linux are not checked by hand in this change.
- [Merge with draft PR 33] → it edits `.copilot-chat-messages` (~`styles.css:422`) and appends to `tests/chat-styles.test.cjs`; whichever merges second may need a trivial merge, no overlap in rules.

## Platforms

No platform differences in behaviour. Glyph rendering depends on the system font; see the U+FE0E risk above.

## Open Questions

None that change the specs or tasks. The Proposed decisions (2, 3, 4 and the values in 1) go to gate P.
