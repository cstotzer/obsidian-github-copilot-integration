# UI checks by agents

How a coding agent checks its own UI work in Obsidian: it clicks through the change, reads what is on screen and takes screenshots. The rules are in AGENTS.md ("Manual checks in Obsidian"); this page covers setup and the reasons.

## How it works

- `scripts/dev-obsidian.mjs` (`npm run dev:obsidian -- <command>`) starts a **separate Obsidian instance**. It has its own config folder (`~/.obsidian-dev`), opens only the dev vault, and listens for the Chrome DevTools Protocol (CDP) on `127.0.0.1:9222`. Your normal Obsidian keeps running.
- The **Playwright MCP server** (`obsidian-ui` in `.mcp.json`, version pinned) attaches to that port. The agent gets `browser_snapshot` (the accessibility tree, with refs to click), `browser_click`, `browser_type`, `browser_press_key`, `browser_take_screenshot`, `browser_console_messages` and `browser_evaluate`.
- Screenshots are captured by the renderer over CDP and show the current frame, including open modals and the state right after a reload. `obsidian dev:screenshot` returned stale frames for both (conversation-list, 2026-12).

## Setup (once)

1. `copy-to-obsidian.sh` exists and points at the dev vault (AGENTS.md, Commands). The script derives the vault from it; `DEV_OBSIDIAN_VAULT` overrides it.
2. Close the dev vault in your normal Obsidian. Two instances writing the same `.obsidian/` folder (workspace, plugin data, conversations) conflict, so `start` refuses while the normal Obsidian has the vault open.
3. `npm run dev:obsidian -- start`. The first start of the dev instance may show Obsidian's "trust this vault" prompt; answer it once in the window.
4. Claude Code asks once to approve the project MCP server `obsidian-ui` from `.mcp.json`. It starts with the session, so start the dev instance before the session, or run `/mcp` to reconnect after starting it.

Node 22 or later is needed for the script (global `WebSocket`). macOS was tested (Obsidian 1.12.4 installer, Playwright MCP 0.0.86, 2026-12-02); the script has default Obsidian paths for Windows and Linux too (`OBSIDIAN_BIN` overrides).

## Commands

| Command | Does |
|---|---|
| `npm run dev:obsidian -- start` | Starts the dev instance, or reports the running one |
| `npm run dev:obsidian -- status` | Running? Which vault? Is `copilot-agents` loaded? |
| `npm run dev:obsidian -- reload` | Reloads the window, plugins included, and shows it. Use after `npm run build` |
| `npm run dev:obsidian -- show` | Unhides or restores the window without taking the focus |
| `npm run dev:obsidian -- stop` | Quits the dev instance |

## A hidden window blocks clicks

When the dev window is hidden (⌘H) or minimized, the page stops drawing frames. Playwright then waits for the element "to be visible, enabled and stable" until the click times out (5 s). Snapshots and screenshots still work. `npm run dev:obsidian -- show` brings the window back without stealing the focus; `start` and `reload` do it too. A window that is only covered by other windows should keep working, because the script starts Obsidian with `--disable-backgrounding-occluded-windows` and `--disable-renderer-backgrounding` (not yet seen failing or passing in that state; use `show` if it does).

## The Obsidian CLI and the dev instance

The Obsidian CLI (`obsidian …`) talks to your **normal** Obsidian, not to the dev instance (checked 2026-12-02). With the dev instance running, `obsidian eval` and `obsidian plugin:reload` reach the wrong app. Use `dev:obsidian -- reload` and the MCP tools instead. Without the dev instance, the CLI loop in AGENTS.md still works as before.

## Risks

| Risk | Containment |
|---|---|
| A check crashes Obsidian | Only the dev instance goes down. Reload through `dev:obsidian -- reload` (a window reload), never by disabling and enabling the plugin: that once crashed Obsidian |
| The CDP port lets any local process control the dev instance, with Node access | Bound to 127.0.0.1, only the dev vault is open, and `stop` after the session. Never start your normal Obsidian with `--remote-debugging-port` |
| Changes to the dev vault | Allowed: the dev vault is disposable and restored from a zip when needed |
| `browser_evaluate` runs arbitrary code | Same rule as `obsidian eval`: read state, never change settings, toggle plugins or touch files outside the dev vault |
| Playwright MCP is still 0.x | The version is pinned in `.mcp.json`. Fallback: a short script with `chromium.connectOverCDP('http://127.0.0.1:9222')` from `playwright-core` |

## Later

Repeatable UI tests in CI (for example with wdio-obsidian-service, which downloads a sandboxed Obsidian and a test vault) are a separate step. This setup is for interactive checks during a change.
