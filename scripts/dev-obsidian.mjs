#!/usr/bin/env node
// Starts and controls a separate Obsidian instance for agent UI checks
// (docs/ui-checks.md). It runs next to your normal Obsidian, with its own
// config folder, opens only the dev vault, and listens for the Chrome
// DevTools Protocol (CDP) on 127.0.0.1, so Playwright MCP or a Playwright
// script can click, read and screenshot what the user sees.
//
//   node scripts/dev-obsidian.mjs start    start it (or report the running one)
//   node scripts/dev-obsidian.mjs status   is it running, which vault
//   node scripts/dev-obsidian.mjs reload   reload the window (after npm run build)
//   node scripts/dev-obsidian.mjs show     unhide the window without taking focus
//   node scripts/dev-obsidian.mjs stop     quit it
//
// Settings (environment variables, all optional):
//   DEV_OBSIDIAN_VAULT      vault path; default: derived from OBSIDIAN_PLUGIN_DIR
//                           in copy-to-obsidian.sh
//   DEV_OBSIDIAN_PORT       CDP port; default 9222 (.mcp.json expects 9222)
//   DEV_OBSIDIAN_USER_DATA  config folder of the dev instance; default ~/.obsidian-dev
//   OBSIDIAN_BIN            Obsidian executable; default per OS
//
// Needs Node 22 or later (global WebSocket).

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.DEV_OBSIDIAN_PORT || 9222);
const host = '127.0.0.1';
const userData = process.env.DEV_OBSIDIAN_USER_DATA || path.join(os.homedir(), '.obsidian-dev');
const base = `http://${host}:${port}`;

function fail(message) {
  console.error(`dev-obsidian: ${message}`);
  process.exit(1);
}

function obsidianBin() {
  if (process.env.OBSIDIAN_BIN) return process.env.OBSIDIAN_BIN;
  if (process.platform === 'darwin') return '/Applications/Obsidian.app/Contents/MacOS/Obsidian';
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Obsidian', 'Obsidian.exe');
  }
  return 'obsidian';
}

// Config folder of the user's normal Obsidian, to see whether it has the vault open.
function mainConfigFile() {
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'obsidian', 'obsidian.json');
  }
  if (process.platform === 'win32') return path.join(process.env.APPDATA || '', 'obsidian', 'obsidian.json');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'obsidian', 'obsidian.json');
}

function devVault() {
  if (process.env.DEV_OBSIDIAN_VAULT) return path.resolve(process.env.DEV_OBSIDIAN_VAULT);
  const copyScript = path.join(repoRoot, 'copy-to-obsidian.sh');
  if (!fs.existsSync(copyScript)) {
    fail('set DEV_OBSIDIAN_VAULT, or create copy-to-obsidian.sh from its .sample (AGENTS.md, Commands).');
  }
  const match = fs.readFileSync(copyScript, 'utf8').match(/^OBSIDIAN_PLUGIN_DIR="([^"]+)"/m);
  if (!match) fail('no OBSIDIAN_PLUGIN_DIR="…" line in copy-to-obsidian.sh; set DEV_OBSIDIAN_VAULT.');
  const pluginDir = match[1];
  const marker = `${path.sep}.obsidian${path.sep}plugins${path.sep}`;
  const at = pluginDir.indexOf(marker);
  if (at < 0) fail(`cannot find the vault in ${pluginDir}; set DEV_OBSIDIAN_VAULT.`);
  return pluginDir.slice(0, at);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function version() {
  try {
    const res = await fetch(`${base}/json/version`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function obsidianPage() {
  const res = await fetch(`${base}/json/list`);
  const targets = await res.json();
  return targets.find((t) => t.type === 'page' && t.url.startsWith('app://obsidian.md'));
}

// One CDP call over a fresh WebSocket.
function cdp(wsUrl, method, params = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`${method} timed out`));
    }, 10000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== 1) return;
      clearTimeout(timer);
      ws.close();
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`cannot reach ${wsUrl}`));
    };
    ws.onclose = () => clearTimeout(timer);
  });
}

async function evaluate(expression) {
  const page = await obsidianPage();
  if (!page) throw new Error('no Obsidian window');
  const result = await cdp(page.webSocketDebuggerUrl, 'Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result?.value;
}

async function waitFor(check, what, seconds = 30) {
  for (let i = 0; i < seconds * 2; i++) {
    try {
      if (await check()) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`timed out waiting for ${what}.`);
}

const layoutReady = () => evaluate('!!(window.app && app.workspace && app.workspace.layoutReady)');
const pluginLoaded = () => evaluate("!!app.plugins.plugins['copilot-agents']");

// Community plugins load after the layout; wait a little, but don't fail:
// the plugin may be disabled on purpose.
async function waitForPlugin() {
  for (let i = 0; i < 20; i++) {
    if (await pluginLoaded().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

// A hidden or minimized window stops animation frames, and Playwright's
// clicks then time out ("waiting for element to be visible, enabled and
// stable"). showInactive() brings it back without taking the focus.
const showWindow = () =>
  evaluate(
    "(() => { const w = require('@electron/remote').getCurrentWindow(); if (w.isMinimized()) w.restore(); w.showInactive(); return true; })()",
  );

async function isOurs(info) {
  return info && /obsidian\//i.test(info['User-Agent'] || '');
}

async function start() {
  const running = await version();
  if (running) {
    if (!(await isOurs(running))) fail(`port ${port} is in use by something other than Obsidian.`);
    await showWindow().catch(() => undefined);
    console.log(`Already running: vault "${await evaluate('app.vault.getName()')}", CDP ${base}`);
    return;
  }

  const vault = devVault();
  if (!fs.existsSync(path.join(vault, '.obsidian'))) fail(`${vault} is not an Obsidian vault.`);

  // Two instances writing the same .obsidian/ folder (workspace, plugin data) conflict.
  const main = readJson(mainConfigFile());
  const openInMain = Object.values(main?.vaults || {}).some(
    (v) => v.open && path.resolve(v.path) === vault,
  );
  if (openInMain && !process.argv.includes('--force')) {
    fail(
      `the dev vault is open in your normal Obsidian. Close it there first (Obsidian → Open another vault, ` +
        `or close its window), then run start again. --force skips this check.`,
    );
  }

  fs.mkdirSync(userData, { recursive: true });
  const configFile = path.join(userData, 'obsidian.json');
  const config = readJson(configFile) || {};
  const id = createHash('sha256').update(vault).digest('hex').slice(0, 16);
  config.vaults = { [id]: { path: vault, ts: Date.now(), open: true } };
  fs.writeFileSync(configFile, JSON.stringify(config));

  const log = fs.openSync(path.join(userData, 'dev-obsidian.log'), 'a');
  const child = spawn(
    obsidianBin(),
    [
      `--user-data-dir=${userData}`,
      `--remote-debugging-port=${port}`,
      `--remote-debugging-address=${host}`,
      // Keep the page "visible" while the window is behind others. Otherwise
      // animation frames stop and Playwright's clicks time out waiting for
      // the element to be stable.
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
    { detached: true, stdio: ['ignore', log, log] },
  );
  child.on('error', (err) => fail(`cannot start ${obsidianBin()}: ${err.message}`));
  child.unref();

  await waitFor(version, 'the CDP port');
  await waitFor(layoutReady, 'the Obsidian workspace');
  await waitForPlugin();
  console.log(`Started: vault "${await evaluate('app.vault.getName()')}", CDP ${base}`);
  console.log(`Log: ${path.join(userData, 'dev-obsidian.log')}`);
}

async function status() {
  const info = await version();
  if (!info || !(await isOurs(info))) {
    console.log(`Not running (nothing on ${base}).`);
    process.exit(1);
  }
  const name = await evaluate('app.vault.getName()');
  const plugin = await pluginLoaded();
  console.log(`Running: vault "${name}", copilot-agents loaded: ${plugin}, CDP ${base}`);
}

async function reload() {
  if (!(await isOurs(await version()))) fail('not running; use start.');
  // Reloads the whole window, plugins included. Safer than disabling and
  // enabling the plugin, which once crashed Obsidian.
  await evaluate("app.commands.executeCommandById('app:reload')").catch(() => undefined);
  await new Promise((r) => setTimeout(r, 1000));
  await waitFor(layoutReady, 'the reloaded workspace');
  await waitForPlugin();
  await showWindow().catch(() => undefined);
  await status();
}

async function show() {
  if (!(await isOurs(await version()))) fail('not running; use start.');
  await showWindow();
  console.log('Window shown.');
}

async function stop() {
  const info = await version();
  if (!info || !(await isOurs(info))) {
    console.log('Not running.');
    return;
  }
  await cdp(info.webSocketDebuggerUrl, 'Browser.close').catch(() => undefined);
  await waitFor(async () => !(await version()), 'Obsidian to quit', 15);
  console.log('Stopped.');
}

const commands = { start, status, reload, show, stop };
const command = commands[process.argv[2]];
if (!command) fail('usage: node scripts/dev-obsidian.mjs start|status|reload|show|stop [--force]');
await command();
