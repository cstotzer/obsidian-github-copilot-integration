# Tasks: subtle-dividers

Known gaps (register kept outside this repo): fixes none, partly fixes none, finds none. No row is about the dividers' look; the change comes from Christoph's review feedback.

No settings, no settings migration, no conversation format change, no log points, no version bumps.

## 1. The dividers' markup and look

- [x] 1.1 In `tests/transcript-view.test.cjs`, dividers case (red, then green): `resumed` and `not-resumed` render `copilot-transcript-divider` with their modifier, two `copilot-transcript-divider-line` and no `-wave`, one `copilot-transcript-divider-glyph` with `aria-hidden="true"` ("↺" for resumed, "⚠︎" for not-resumed) and the `-label` holding exactly the notice's text, inside `copilot-transcript-divider-text`; no dot; other notices keep their marker; a notice changing kind drops the old row. Change `NoticeView` in `src/ui/chat/renderers/simple.ts` (design.md Decision 2) and the two comments in `src/core/chat/transcript/reducer.ts:432`, `:436` (Decision 4, comment only). Verify: `npm test` and `npm run build:release` pass.
- [x] 1.2 In `tests/chat-styles.test.cjs` (red, then green): the rules whose selector has `.copilot-transcript-divider` hold no `mask-image`, no `--color-green`, `--text-success`, `--color-red` or `--text-error`; `.copilot-transcript-divider-line` draws a `border-top`; `.is-resumed` uses `--background-modifier-border`; `.is-not-resumed` uses `--color-orange` or `--text-warning`. Replace the divider rules in `styles.css` ("Chat transcript" section) per design.md Decisions 1 and 3, theme variables only; the "no colour literal" test still passes. Verify: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build:release` pass.

## 2. Docs and checks

- [x] 2.1 Update `docs/architecture.md` (the `src/core/chat/transcript/` line, ~:48): `NoticeView` draws the two notices as a divider with a straight line, "Resumed" muted with a resume glyph, the "earlier turns" one with a soft warning accent, no marker (subtle-dividers). Verify: no "wavy", "green" or "red" left about the dividers (`grep -n -i "wavy" docs/architecture.md` finds nothing); `npm test` and `npm run build:release` pass.
- [ ] 2.2 UI check in the dev Obsidian (AGENTS.md, Manual checks; dev instance and the `obsidian-ui` MCP): `npm run dev:obsidian -- status` (start if needed), `npm run build`, `npm run dev:obsidian -- reload`. (a) Open a conversation that shows both dividers (in the dev vault, conversation `1796244941144` holds a saved `resumed` and a saved `not-resumed` notice from the resume-dividers check; otherwise switch to an earlier conversation and send a message for "Resumed", then edit a message from an earlier session and send for the "earlier turns" divider). Expected: both are straight lines on both sides, no wave, no marker; "Resumed" grey italic with ↺ and a border-coloured line; "earlier turns" muted text with an amber ⚠ (not a colour emoji) and a faint amber line; no green, no red. Screenshot `.ui-checks/subtle-dividers-light.png`. (b) Switch to the dark theme by toggling `theme-dark` / `theme-light` on `document.body` with `browser_evaluate` (no setting changed; restore it afterwards); same expectations, readable. Screenshot `.ui-checks/subtle-dividers-dark.png`. (c) `browser_console_messages`: no errors. Record what was checked below. Whether it looks calm enough is for Christoph (human).

## Check record

(Filled in by VERIFY.)
