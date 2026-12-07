# 0040. The plugin's CSS names start with `kinetic-`

- Status: Accepted (decision taken by Christoph as CSS pick 3, 2026-12-07; ADR accepted by Christoph on 2026-12-07 at gate P of `rename-kinetic-css`)
- Date: 2026-12-07
- Capabilities: none in behaviour; the names appear in the UI code of chat-session, chat-controls, chat-commands, conversation-history, editor-actions, vault-context, vault-tools and plugin-settings. Constrains every later change that adds a class, a custom property or a keyframe

## Context

The plugin is Kinetic (`id: kinetic`, `rename-kinetic-runtime`). Its CSS names still started with `copilot-`: about 170 class names, 8 custom properties, 5 `@keyframes` and the internal range id. The Obsidian directory has about 15 "…Copilot" plugins, and two plugins that style the same class style each other's elements. The prefix is also what a user's CSS snippet targets, so it is part of the plugin's outward face. Nothing kept the prefix consistent: every new class picked its own name by habit.

## Decision

Every CSS name the plugin owns starts with `kinetic-`:

- class names (`kinetic-chat-view`, `kinetic-message`, …), including those only set from TypeScript and those built from a template (`kinetic-permission-button…`);
- custom properties (`--kinetic-gutter`, `--kinetic-inline-edit-bottom`, …), including those set from TypeScript;
- `@keyframes` names (`kinetic-spin`, …) and every `animation` that names them;
- the internal tracked-range id prefix (`kinetic-range-`), so one rule covers every `copilot-`-style string the UI builds.

Not covered: modifier classes scoped under a prefixed class (`.kinetic-message.user`; `user`, `assistant`, `system` stay bare), Obsidian's own classes (`is-*`, `mod-*`, `clickable-icon`, `markdown-rendered`, `internal-link`, `cm-*`), and names that are not CSS (module and file names such as `copilot-runtime`, `copilot-session`, `@microsoft/copilot-sdk`; the Copilot CLI's auth kind `copilot-login` and its command and Homebrew formula names such as `copilot-cli`; and the CLI's npm package folders `copilot-<os>-<arch>`).

The guard test `tests/css-prefix.test.cjs` fails on any `copilot-` in `styles.css` and on any `copilot-` token in `src/` that is not on its commented allow list of non-CSS tokens. Each allow entry is keyed to its context and matches a whole token, so a class named like one of them (`copilot-cli-path-input`) still fails. A new class needs no change to the test.

There are no compatibility selectors and no migration code: a user's snippet that targets `copilot-*` must be rewritten to `kinetic-*` (README, user guide).

## Alternatives considered

- Keep `copilot-` — clashes with other "…Copilot" plugins and names a product the plugin is not.
- Keep both prefixes for a while (each rule with two selectors) — doubles every selector for two installs; Christoph decided against compatibility code for the whole rename.
- A shorter prefix (`kn-`) — less readable in snippets and the DOM, and not the plugin's name.
- Prefix by tooling (postcss-prefix-selector at build time) — covers `styles.css` only, not the names set from TypeScript or the tests, and hides the real class names from the source.

## Consequences

- Snippets written against `copilot-*` stop matching once (breaking for snippet users; noted in the README and the user guide).
- Every new class, custom property and keyframe starts with `kinetic-`; the guard test enforces it, and AGENTS.md names the rule.
- Names that look like `copilot-` but are not CSS (module paths, CLI package folders) stay; adding a new one to `src/` means adding it, with a comment, to the guard's allow list.
