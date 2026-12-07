# Design: rename-kinetic-css

## Context

See proposal.md for why. Survey at `91fa5a1` (the branch base):

- `styles.css` holds about 350 occurrences of 159 names: 146 class names with a rule (`grep -oE '\.copilot-[a-zA-Z0-9_-]+' styles.css | sort -u`), 8 custom properties and 5 `@keyframes`; 6 `animation` declarations name the keyframes (lines 22, 51, 64, 87, 425, 1034). Comments quote some classes (e.g. `.copilot-chat-input` in the comment above its rule).
- `src/` holds 219 occurrences of CSS names in 32 files, all under `src/ui/` (`chat/` 19, `chat/renderers/` 4, `editor/` 5, `settings/` 4 — counted with the non-CSS tokens below left out). The forms: `cls: '…'` in `createDiv`/`createSpan`/`createEl` (most), `addClass`/`addClasses`/`removeClass`/`toggleClass`, `querySelectorAll('.…')`, `closest?.('.…')`, a field default (`keyed-list.ts:38`), a ternary (`queued-messages.ts:43`), `setCssProps` keys (`inline-edit-popup.ts:120–121`), template strings (`context-labels.ts:72`, `message-view.ts:194`, `permission.ts:163`, `request-position-tracker.ts:83`) and doc comments (`command-menu.ts:38`, `message-view.ts:151,182`).
- 24 class names are set only from TypeScript and have no rule (`copilot-changed-notes-title`, `copilot-chat-history`, `copilot-chat-verbose`, `copilot-history-modal`, `copilot-md-block`, `copilot-md-final`, `copilot-md-open`, `copilot-message-time`, `copilot-message-transcript`, `copilot-permission`, `copilot-permission-button`, `copilot-permission-server`, `copilot-queued-edit`, `copilot-queued-play`, `copilot-status-elapsed`, `copilot-status-model`, `copilot-transcript-diff`, `copilot-transcript-fold`, `copilot-transcript-reasoning`, `copilot-transcript-section`, `copilot-transcript-subagent`, `copilot-transcript-text`, `copilot-transcript-tool`, `copilot-vault-tools-folder-notes`). Two rules have no code at all: `copilot-chat-attach`, `copilot-permission-undo`.
- **Not CSS, and they stay:** module and file names `copilot-runtime`, `copilot-session`, `copilot-sdk` (imports and paths, `@microsoft/copilot-sdk`, comments); `'copilot-login'`, the CLI's auth kind value (`src/core/runtime/auth.ts:6,23`, `src/adapters/sdk/copilot-runtime.ts:81`); `copilot-cli`, the CLI's Homebrew formula (`brew upgrade copilot-cli` in `src/core/runtime/versions.ts:56`; the paths `/Cellar/copilot-cli/` and `/Caskroom/copilot-cli/` at line 49) and part of the docs URL `…/install-copilot-cli` (line 60); `` `copilot-${os}-${arch}` `` in `src/core/runtime/discovery.ts:177–178` (the CLI's npm package folders). The class `copilot-cli-path-input` (`src/ui/settings/diagnostics-section.ts:53`, `runtime-section.ts:191`) is CSS and is renamed. In `tests/` also the package folders `copilot-darwin-arm64`, `copilot-linux-x64`, `copilot-linux-x64-native`, `copilot-linuxmusl-x64`, `copilot-win32-x64` and fixtures `copilot-linux-x`, `copilot-linux-y`, and the temp-folder prefixes `copilot-check`, `copilot-probe-`, `copilot-log-test-`, `copilot-crash-`.
- `tests/`: about 430 occurrences of CSS names in 18 files (change-highlights, changed-notes, chat-input, chat-styles, chat-turns, chat-view-wiring, command-menu, context-chips, conversation-list-ui, input-note-links, message-view, note-link-completion, permission-card, queued-messages, settings-tab, transcript-view-endings, transcript-view, user-markdown). Three names occur only in tests, as negative assertions (`copilot-message-timestamp` in `message-view.test.cjs:126`, `copilot-permission-undone` in `permission-card.test.cjs:300`, `copilot-transcript-divider-wave` in `chat-styles.test.cjs:121` and `transcript-view.test.cjs:468`). `tests/chat-styles.test.cjs` reads `styles.css` by its section headers, which are prose and stay. `tests-integration/` and `openspec/specs/` hold no CSS name.
- `docs/architecture.md` quotes five class names on three lines: `copilot-turn-running` (lines 41, 65), `copilot-command-row` and `copilot-input-note-link` (line 65), `copilot-agent-*` (line 145, a wildcard).
- `src/core/` and `src/adapters/` hold no CSS name (ADR 0011 placement holds; nothing moves).

## Goals / Non-Goals

**Goals:**
- No `copilot-` CSS name is left in `styles.css`, `src/`, `tests/` or the class names `docs/architecture.md` quotes.
- One guard keeps it that way without needing an update for each new class.
- The rendered look is identical before and after (checked by before/after screenshots in VERIFY).

**Non-Goals:**
- Compatibility for old snippets (Decision 7).
- Renaming non-CSS `copilot-` tokens or runtime type names (proposal.md, Out of scope).

## Decisions

Decisions 1 to 7 are **accepted**: Christoph, CSS picks 2026-12-07 ("all ok" to the 7 CSS picks; pick 8 of the runtime rename earlier the same day). Q1 (as amended at gate P) and Q2 were **accepted by Christoph on 2026-12-07 (gate P)**.

### Decision 1: Scope of names (accepted)

All three kinds of names the plugin owns become `kinetic-*`: class names, custom properties (`--kinetic-*`, including the two set from TS) and `@keyframes` (with every `animation` that names them). The internal range id prefix becomes `kinetic-range-`, so one guard covers every `copilot-` string the UI builds. Unchanged: names scoped under a prefixed class (`.copilot-message.user` → `.kinetic-message.user`; `.user`, `.assistant`, `.system` stay), Obsidian's own classes (`is-*`, `mod-*`, `clickable-icon`, `markdown-rendered`, `internal-link`, `cm-*`), the non-CSS tokens in Context, internal type and file names, and the section-header comments in `styles.css` unless they quote a class. The new name is the old one with `copilot-` replaced by `kinetic-`; nothing else in a name changes.

### Decision 2: No spec delta (accepted)

No requirement in `openspec/specs/` names a class and the look does not change, so the change sets `skip_specs: true` in `.openspec.yaml` (supported by OpenSpec 2.2 for refactors; without it `openspec validate --strict` fails with "Change must have at least one delta"). ARCHIVE syncs nothing into the main specs.

### Decision 3: ADR 0040 (accepted; the ADR file is Accepted)

[ADR 0040](../../../docs/adr/0040-the-plugins-css-names-start-with-kinetic.md), "The plugin's CSS names start with `kinetic-`": classes, custom properties, keyframes; it constrains every future change that adds one. Drafted at PROPOSE as Proposed; Christoph took the decision as pick 3, and the ADR file was marked **Accepted** by Christoph on 2026-12-07 (gate P), so ARCHIVE does not touch its status. APPLY adds its line to `docs/adr/README.md` and one AGENTS.md pitfall line pointing at it and at the guard test.

### Decision 4: Guard test (accepted; its reach is Q1)

`tests/css-prefix.test.cjs` fails on any `copilot-` class selector, custom property or `@keyframes` in `styles.css`, and on any `copilot-` CSS name in a string in `src/`. It allows the non-CSS tokens by an explicit, commented list. It is written first and fails against today's code (Q2 says how that fits the green-group rule).

### Decision 5: No library; a one-off script by exact name list (accepted)

A one-off Node script, not committed (APPLY keeps it in its scratchpad), renames by an exact name list over `styles.css`, `src/`, `tests/` and `docs/architecture.md`:

- **The list** is built from the survey commands: every `copilot-…` token in `styles.css`, `src/` and `tests/`, minus the non-CSS tokens in Context. The exclusions are exact whole tokens (`copilot-cli`, not every name that starts with it), so `copilot-cli-path-input` stays on the list. Custom properties are listed with their `--` (`--copilot-gutter`), so the boundary rule below matches them. Expected size: about 173 class names (146 + 24 + the 3 test-only names), 8 custom properties, 5 keyframes, and the prefix `copilot-range-`.
- **Matching:** longest name first; a name matches only where it is not preceded by a letter, digit, `_` or `-` (custom properties: not preceded by a letter, digit or `_`) and not followed by a letter, digit, `_` or `-`. So `copilot-message` never matches inside `copilot-message-time`, `copilot-session-in-place` (part of an ADR file name in `docs/architecture.md`) is untouched, and template-built names (`` `copilot-permission-button${…}` ``) and the prefix `copilot-range-` (followed by `$`) do match.
- **By hand:** the wildcard `copilot-agent-*` in `docs/architecture.md:145`.

Considered and rejected: **postcss-rename** and **postcss-prefix-selector** (CSS only, so the names in TS strings and tests are left, and a prefixer rewrites selectors at build time instead of renaming them in the source); **jscodeshift** and **ts-morph** (AST tools, too heavy for string literals and template strings, and they do not cover `styles.css` or the tests); a bare **`sed s/copilot-/kinetic-/g`** (would hit the module and package names in Context, e.g. `./core/ports/copilot-session`, `@microsoft/copilot-sdk`, `copilot-${os}-${arch}`).

### Decision 6: Dead rules (accepted)

Remove `.copilot-chat-attach` (`styles.css:778–782`) and `.copilot-permission-undo` with its `svg` rule and comment (`styles.css:1402–1414`). Checked at PROPOSE: `git grep` finds neither in `src/`; `git log -S copilot-chat-attach -- . ':!styles.css'` finds no commit (the rule came with the inherited code in `569cfd2` and no code ever built it); `copilot-permission-undo` was added in `43ecac7` (vault-undo) and its last use removed in `2ccca5e` (turn-review, card without Undo). APPLY re-runs both checks before deleting. The negative assertions on them in `tests/permission-card.test.cjs:299–300` stay (renamed): they pin that the card builds no Undo. The 24 names without a rule stay, renamed: they are hooks for snippets and tests.

### Decision 7: Snippets and history (accepted)

No compatibility selectors and no migration code (Christoph's decision for the whole rename). The note "CSS snippets need the `kinetic-` prefix" goes to the README in `rename-kinetic-docs` and to the user guide at the after-merge wrap-up; proposal.md names the change as breaking for snippet users. Archived changes and ADR prose are not edited.

### Q1 (accepted by Christoph on 2026-12-07, gate P, as amended there): the guard test's reach in `src/`

**Decision:** scan the **whole text** of every `src/**/*.ts` file (code, strings and comments) for the token `copilot-` followed by a letter, digit, `$` or `{`, and fail on every hit that is not on the allow list. Do not try to recognise call forms (`cls:`, `addClass`, `classList`, `className`, `querySelector(All)`, `setCssProps`, `style.setProperty`, templates, ternaries, field defaults …).

- **Left boundary:** a token counts only where `copilot-` is not preceded by a letter, digit or `_`, and not by a `-` that itself follows a letter, digit or `_`. So `install-copilot-cli` inside the docs URL (`versions.ts:60`) is no hit, while a custom property `--copilot-x` still is (the same boundary as custom properties in Decision 5).
- **Allow list** (explicit, one commented entry each, matched with its context and as a whole token, i.e. not followed by a letter, digit, `_` or `-`, so a *class* named like a module still fails):
  - `copilot-runtime`, `copilot-session`, `copilot-sdk`, `copilot-cli`, `copilot-login` **directly after a `/`** (an import path, `@microsoft/copilot-sdk`, a file path in a comment, the Homebrew paths `/Cellar/copilot-cli/`);
  - `copilot-login` **directly between single quotes** (`'copilot-login'`, the CLI's auth kind value: `auth.ts:6,23`, `adapters/sdk/copilot-runtime.ts:81`);
  - `copilot-cli` **directly after `brew upgrade `** (the Homebrew formula, `versions.ts:56`);
  - the template `` copilot-${os}-${arch} `` (the CLI's npm package folders, `discovery.ts`).
- **`styles.css`:** any `copilot-` at all fails (selectors, custom properties, keyframes, `animation`, comments): nothing in it is legitimately `copilot-`.
- **Failure message:** one line per hit, `path:line: token`, so the fix is obvious.
- **Self-check:** the scanner is a small function in the test file, with cases on inline samples: a `cls: 'copilot-x'`, `addClass("copilot-x")`, `` `copilot-x${y}` ``, `'--copilot-x'`, `querySelector('.copilot-x')` and `addClass('copilot-cli-path-input')` are flagged; `'../core/ports/copilot-session'`, `'@microsoft/copilot-sdk'`, `` `copilot-${os}-${arch}` ``, `'copilot-login'` and `'brew upgrade copilot-cli'` are allowed; a URL ending in `install-copilot-cli` is not a hit; `cls: 'copilot-session'` is flagged.
- **Not scanned:** `tests/` (it legitimately names CLI package folders and temp prefixes; an old class name in a positive DOM test fails on its own, and the three negative assertions are on the rename list); `docs/` (task 4.1's grep covers the quoted names).
- **Checked at UPDATE-1** against `e52aa21`'s `src/` with a throwaway script: the rule allows 47 tokens (41 module paths, 3 auth kinds, 2 package-folder templates, 1 Homebrew formula) and flags 219, every one a CSS name under `src/ui/` (171 distinct, none of them a module name); so after the rename it leaves no hit. The self-check samples above give the expected result.

**Why:** a whole-text scan with a context-keyed allow list needs no update for a new class or a new call form, and today there are at least nine forms (Context). Comments are included because a comment quoting an old class is stale; there is none to keep. Log texts hold no `copilot-` token today; one that ever needs to name a CLI package or command would be added to the allow list deliberately. **Alternative:** scan only recognised call forms — misses the ternary, the field default and the `addClasses([...])` array today, and every new form later.

### Q2 (accepted by Christoph on 2026-12-07, gate P): order of tasks

**Decision:**
1. Group 1: build the name list (counts recorded) and remove the two dead rules. Green on its own.
2. Group 2, **one commit**: write the guard test and run it (red: record the count of hits), then rename `styles.css` and `src/` together (the guard turns green; the DOM tests are red), then rename `tests/` (all green). Only the group's end state is committed, so no commit ships a half-renamed state, and the guard is still written before the code it guards.
3. Group 3: docs (`docs/architecture.md`, ADR index line, AGENTS.md pitfall).
4. Group 4: the whole-tree check and the four commands.
5. Group 5: the before/after UI checks (VERIFY).

**How the red guard fits the rule** "every task group ends with `npm test` and `npm run build:release` passing": the rule is about the end of a group; the guard is red only inside group 2 and is committed together with the rename it guards. **Alternatives:** commit the guard red on its own (breaks the rule); commit it with `{ skip: true }` and unskip later (an extra step that proves nothing more); rename `src/` and `tests/` in separate groups (the DOM tests would be red at the end of the `src/` group).

## Log points

No log points: a rename translates no error and adds no flow, so there is nothing to log. Existing log lines hold no `copilot-` CSS name (checked with the survey grep).

## Evidence

| What holds the names today | Path | Planned path | Test |
| --- | --- | --- | --- |
| Class selectors, custom properties, keyframes, `animation` | `styles.css` | `styles.css` (renamed in place; two dead rules removed) | `tests/css-prefix.test.cjs` (new); `tests/chat-styles.test.cjs` (renamed: layout, divider label `--kinetic-divider-label`, no wave class) |
| Classes on chat messages, transcript and renderers | `src/ui/chat/message-view.ts`, `transcript-view.ts`, `keyed-list.ts`, `renderers/*.ts` | same files | `tests/transcript-view.test.cjs`, `transcript-view-endings.test.cjs`, `message-view.test.cjs`, `permission-card.test.cjs`, `chat-turns.test.cjs` (renamed) |
| Template-built classes | `src/ui/chat/context-labels.ts:72`, `message-view.ts:194`, `renderers/permission.ts:163` | same | `tests/chat-turns.test.cjs`, `message-view.test.cjs`, `permission-card.test.cjs` (renamed); guard |
| Chat view, input, toolbar, queue, changed notes, status, todo, history, rename, menus | `src/ui/chat/chat-view.ts`, `chat-input.ts`, `toolbar.ts`, `queued-messages.ts`, `changed-notes.ts`, `status-line.ts`, `todo-list.ts`, `history-modal.ts`, `rename-modal.ts`, `command-menu.ts`, `note-link-completion.ts`, `input-note-links.ts`, `context-chips.ts`, `markdown-stream.ts`, `user-markdown.ts` | same | `tests/chat-view-wiring.test.cjs`, `chat-input.test.cjs`, `queued-messages.test.cjs`, `changed-notes.test.cjs`, `conversation-list-ui.test.cjs`, `context-chips.test.cjs`, `command-menu.test.cjs`, `note-link-completion.test.cjs`, `input-note-links.test.cjs`, `user-markdown.test.cjs` (renamed) |
| Editor UI: inline edit popup and its two custom properties, inline diff, spinner, change highlights | `src/ui/editor/inline-edit-popup.ts`, `inline-diff-view.ts`, `spinner-plugin.ts`, `change-highlights.ts` | same | `tests/change-highlights.test.cjs` (renamed); guard; VERIFY screenshots (popup position, diff toolbar, spinner) |
| Range id prefix | `src/ui/editor/request-position-tracker.ts:83` | same | guard (the id is internal; no test reads it) |
| Settings tab classes | `src/ui/settings/actions-section.ts`, `diagnostics-section.ts`, `runtime-section.ts`, `vault-tools-section.ts` | same | `tests/settings-tab.test.cjs` (renamed); VERIFY screenshot |
| Quoted class names | `docs/architecture.md:41,65,145` | same | task 4.1 grep |

## Risks / Trade-offs

- [The script hits a non-CSS token] → the exact name list plus boundaries (Decision 5); the guard's allow list and the whole-tree grep (task 4.1) show what is left; `git diff --stat` is read before the commit.
- [A name is missed because it is built at run time from parts] → none found besides the four templates; the guard flags any `copilot-` left in `src/`, and VERIFY checks `document.querySelectorAll('[class*="copilot-"]').length === 0` with each state open.
- [The look changes silently, e.g. a keyframe renamed in the `@keyframes` but not in its `animation`] → both are in the same list; VERIFY compares before and after screenshots of 13 states and reads the computed `animation-name` of the spinner.
- [Users' snippets break] → accepted (Decision 7); documented in README and user guide.
- [`chat-styles.test.cjs` finds sections by header] → headers are prose and stay; only class names inside them would change, and none of the headers quotes one.
