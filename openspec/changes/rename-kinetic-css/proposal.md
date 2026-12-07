# Proposal: rename-kinetic-css

## Why

The plugin is now Kinetic (`id: kinetic`, `rename-kinetic-runtime`), but every CSS name it owns still starts with `copilot-`. That prefix clashes with the about 15 "…Copilot" plugins in the Obsidian directory (two plugins styling the same class style each other's elements) and is the name users' CSS snippets target. It changes now, before the first Kinetic release, while there are only two installs. This is step 2b of the Kinetic 0.x launch; Christoph accepted the 7 CSS picks on 2026-12-07 (design.md, Decisions 1 to 7).

## What Changes

- **BREAKING for CSS snippets:** every CSS name the plugin owns that starts with `copilot-` starts with `kinetic-`:
  - about 170 class names: the 146 with a rule in `styles.css`, the 24 set only from TypeScript (hooks for snippets and tests, e.g. `copilot-chat-history`, `copilot-md-block`, `copilot-transcript-tool`), and the three built from templates (`copilot-message-context-label…`, `copilot-message-action-btn…`, `copilot-permission-button…`);
  - the 8 custom properties (`--copilot-gutter`, `--copilot-divider-*`, `--copilot-first-line`, `--copilot-row-gap`, and `--copilot-inline-edit-bottom`/`-left`, set from TypeScript);
  - the 5 `@keyframes` (`copilot-spin`, `copilot-spin10`, `copilot-stream-reveal`, `copilot-diff-reveal`, `copilot-message-in`) and the 6 `animation` declarations that name them;
  - the internal tracked-range id prefix `copilot-range-` → `kinetic-range-`.
  A snippet that targets `copilot-*` stops matching. There are no compatibility selectors and no migration code (Decision 7).
- **Dead rules removed:** `.copilot-chat-attach` (no code has ever built it) and `.copilot-permission-undo` with its `svg` rule (its button went with the card's Undo in `turn-review`).
- **Guard test** `tests/css-prefix.test.cjs`: fails on any `copilot-` in `styles.css` and on any `copilot-` token in `src/` that is not on its commented, context-keyed allow list of non-CSS tokens (module paths such as `copilot-runtime`, `copilot-session`, `@microsoft/copilot-sdk`; the CLI's auth kind `'copilot-login'`; the Homebrew formula in `brew upgrade copilot-cli`; the CLI package folders `copilot-${os}-${arch}`). A token inside a longer word (the docs URL `…/install-copilot-cli`) is not a hit (design.md Q1).
- **ADR 0040** "The plugin's CSS names start with `kinetic-`" (Accepted: Christoph's pick 3, marked Accepted by Christoph on 2026-12-07 at gate P), its line in `docs/adr/README.md`, and one AGENTS.md pitfall line pointing at it and at the guard test.
- `docs/architecture.md`: only the five class names it quotes.
- The look does not change: selectors, values and the order of rules stay as they are.

**Out of scope** (named so nobody does them here):
- README, AGENTS.md beyond the one pitfall line, `docs/` beyond the class names in `docs/architecture.md` (including its stale `copilot-agents` folder and key names), ADR notes, repo URLs: `rename-kinetic-docs`;
- the note "CSS snippets need the `kinetic-` prefix": README in `rename-kinetic-docs`, user guide at the after-merge wrap-up;
- the user guide and the known-gaps register (after the merge);
- any change to the look (selectors, values, order of rules);
- the Copilot runtime's internal names (`src/adapters/sdk/copilot-*`, `src/core/ports/copilot-*`, `CopilotChatView`, `VIEW_TYPE_COPILOT_CHAT`, …) and the CLI's package folder names in `src/core/runtime/discovery.ts`;
- the section-header comments in `styles.css` (they are prose; `tests/chat-styles.test.cjs` finds sections by them), except where a comment quotes a class name;
- the cut-over to the fresh repo, releases, version numbers;
- archived changes under `openspec/changes/archive/` and ADR prose.

**Settings (plugin-settings):** none added, renamed or removed. **Log output (diagnostics-logging):** none; no log points (design.md, Log points).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. No requirement in `openspec/specs/` names a CSS class, custom property or keyframe (checked: `git grep copilot- -- openspec/specs` finds only module names), and nothing the user sees changes, so the change has no delta spec and sets `skip_specs: true` in `.openspec.yaml` (Decision 2). The names appear in the UI code of chat-session, chat-controls, chat-commands, conversation-history, editor-actions, vault-context, vault-tools and plugin-settings.

## Known gaps

- **Fixes:** none. No row of the known-gaps register is about CSS names (checked 2026-12-07).
- **Partly fixes:** none.
- **Finds:** none so far. (`docs/architecture.md` still names the old folder `copilot-agents` and key `copilot-agents-open-reviews`; that is already in `rename-kinetic-docs`'s scope, not a new gap.)

## Impact

- `styles.css` (about 350 occurrences of 159 names: 146 classes, 8 custom properties, 5 keyframes; two dead rules removed).
- 32 files in `src/ui/` (`chat/`, `chat/renderers/`, `editor/`, `settings/`); none in `src/core/` or `src/adapters/` (their `copilot-` tokens are module names and CLI package folders, which stay).
- 18 test files in `tests/` (about 430 occurrences; most in `transcript-view`, `message-view`, `permission-card`, `chat-styles`, `chat-view-wiring`, `queued-messages`, `transcript-view-endings`, `chat-turns`, `changed-notes`); none in `tests-integration/`.
- New `tests/css-prefix.test.cjs`; new `docs/adr/0040-the-plugins-css-names-start-with-kinetic.md`; one line each in `docs/adr/README.md` and AGENTS.md; five names in `docs/architecture.md`.
- No new dependency, no new folder, no structure change.
