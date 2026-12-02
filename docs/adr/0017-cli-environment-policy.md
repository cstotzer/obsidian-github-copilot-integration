# 0017. The Copilot CLI gets the environment a terminal would give it

- Status: Accepted
- Date: 2026-11-29
- Capabilities: runtime-connection; mcp-servers (servers inherit the CLI's environment); custom-agents and tool-permissions (tools run in it)

## Context

ADR 0010 says plugin sessions use the user's Copilot CLI configuration, including their MCP servers. Those servers and the tools agents run inherit the CLI's environment. Today the plugin starts the CLI with a fixed environment: on macOS and Linux only a fixed `PATH`, on Windows a `Path` and four variables (known gaps F10). That breaks in practice:
- an npm-installed CLI is a Node script (`#!/usr/bin/env node`) and fails when Node comes from nvm, Volta, fnm, asdf or mise;
- `npx` and `uvx` MCP servers need Node or uv on `PATH` and `HOME` for their caches;
- proxy and CA variables, `COPILOT_HOME`, `TMPDIR`, `LANG` and `SSH_AUTH_SOCK` are dropped;
- on Windows `PATHEXT`, `TEMP` and `USERPROFILE` are missing.

GUI apps on macOS start with launchd's minimal `PATH` and don't read shell profiles. Editors such as VS Code solve this by resolving the login shell's environment once at startup. A Windows probe on 2026-11-29 showed that a running process doesn't see PATH entries an installer adds to the registry, and that the native `copilot.exe` avoids the `cmd.exe` quoting problems of `.cmd` shims (F12).

## Decision

- **Source.** On macOS and Linux the plugin resolves the user's login-shell environment once per CLI start (interactive login shell, `env` output between markers, 10 s timeout with kill, guard variables for common rc-file plugins), in the background. A setting turns this off. On Windows it uses the process environment with `Path` rebuilt from the registry (User and Machine, expanded, through `reg query`).
- **Pass-through with a denylist.** Every variable passes through except Electron's and Node's own controls (`ELECTRON_*`, `NODE_OPTIONS`, `NODE_DEBUG`, `CHROME_*`) and the plugin's marker. The exact list is in the change's design.
- **Tokens pass through.** `GH_TOKEN` and `GITHUB_TOKEN` from the user's environment reach the CLI, as in a terminal. The CLI then uses them instead of the `copilot login` session; ADR 0007 is unchanged, and showing which auth is active belongs to runtime-connection 4b.
- **User additions.** The Runtime settings take extra `PATH` entries and `KEY=value` variables, applied last. Their values are treated as secrets in logs.
- **Fallback.** If resolution fails or times out, the CLI gets the process environment with the known install folders prepended to `PATH`, and the Runtime section says so.
- **Native binary first.** Discovery prefers the native CLI binary over the npm loader or a Windows `.cmd` shim when it sits beside them; the shim is the fallback.
- **Sandboxed Obsidian** (Flatpak, Snap) is not supported in 1.5; the not-found notice says so.

## Alternatives considered

- **Keep a fixed minimal environment.** Predictable, but it breaks npm installs and most MCP servers, which contradicts ADR 0010.
- **An allowlist of variables.** Tighter, but every MCP server with other needs (`JAVA_HOME`, `AWS_PROFILE`, `KUBECONFIG`, …) would need a plugin release or a manual setting.
- **Pass Obsidian's own `process.env` only.** On macOS it lacks the shell's `PATH`; it does carry Electron's variables.
- **`fix-path` or `shell-env`.** `fix-path` rewrites Obsidian's `process.env` for every plugin; `shell-env` has no timeout. The approach is copied, the packages are not used.
- **Strip `GH_TOKEN`/`GITHUB_TOKEN`.** Forces `copilot login`, but differs from the terminal and would break MCP servers that read those variables.

## Consequences

- MCP servers and tools behave as in the user's terminal; problems reproduce outside Obsidian.
- Startup costs one shell run (usually well under a second; slow rc files hit the 10 s timeout and the fallback).
- More of the user's environment reaches the CLI, including secrets; logs show variable names only, never values.
- 4b must show which authentication the CLI uses.
- Flatpak and Snap support stays a possible later change.

## Relation to other ADRs

- **ADR 0006** (use the user-installed CLI): unchanged. This ADR extends its discovery: the resolved `PATH` is searched, and the native binary beside a loader or shim is preferred. The version check stays with 0006 and 4b.
- **ADR 0007** (sign-in through `copilot login`): unchanged. A token in the environment is the user's own CLI configuration, not a credential the plugin asks for or stores.
- **ADR 0010** (use the user's CLI configuration): this ADR carries 0010 over to the environment, so that the user's MCP servers and tools find what they find in a terminal.
- Supersedes none.
