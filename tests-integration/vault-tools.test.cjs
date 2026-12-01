// Opt-in integration test against the installed Copilot CLI (vault-tools,
// ADR 0022; design.md of vault-read-tools, Decisions 3 and 8). Run with
// `npm run test:integration`. Not part of `npm test` or CI: it needs the real
// CLI, `copilot login`, network access, and uses premium requests.
//
// It starts the plugin's own SdkCopilotRuntime with the plugin's VaultTools,
// whose read rules are registered as in main.ts. The vault is a temporary
// folder behind a node-fs VaultPort test double (below, not in src/): enough
// of Obsidian's behaviour for these checks (normalizePath, Markdown notes,
// direct children), without Obsidian's metadata cache.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');
const { normalizePath } = require('../tests/helpers/fake-vault.cjs');

const TURN_TIMEOUT_MS = 180_000;
const VAULT_TOOLS = ['vault_list_folder', 'vault_read_note', 'vault_search_notes'];
/** The CLI's file built-ins (tool-permissions P0): the vault tools must not share a name with them. */
const FILE_BUILTINS = ['view', 'create', 'edit', 'apply_patch', 'glob', 'grep', 'rg'];

function findCli() {
  if (process.env.COPILOT_CLI_PATH) {
    return fs.existsSync(process.env.COPILOT_CLI_PATH) ? process.env.COPILOT_CLI_PATH : null;
  }
  for (const candidate of ['/opt/homebrew/bin/copilot', '/usr/local/bin/copilot']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const found = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['copilot'], { encoding: 'utf8' })
      .trim().split(/\r?\n/)[0];
    return found && fs.existsSync(found) ? found : null;
  } catch {
    return null;
  }
}

// Mirrors the plugin's restricted CLI environment on macOS/Linux (src/main.ts).
function cliEnvironment() {
  if (process.platform === 'win32') return { ...process.env };
  return { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin' };
}

let sdk;
try {
  sdk = require('@microsoft/copilot-sdk');
} catch {
  sdk = null;
}

const cliPath = findCli();
const skipReason = !sdk
  ? '@microsoft/copilot-sdk is not installed (run npm install)'
  : !cliPath
    ? 'Copilot CLI not found (install it or set COPILOT_CLI_PATH)'
    : null;

const { getWorkspaceDirectory } = loadSource('sessionPolicy.ts');
const { SdkCopilotRuntime } = skipReason ? {} : loadSource('adapters/sdk/copilot-runtime.ts');
const { VaultTools } = loadSource('core/vault-tools/service.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const quietLog = { error() {}, warn() {}, info() {}, debug() {}, forSource() { return quietLog; } };

/** A VaultPort on a folder (test double): Markdown notes are `.md` files; dot folders are hidden as Obsidian hides them. */
function folderVault(root) {
  const full = (p) => path.join(root, ...p.split('/').filter(Boolean));
  const hidden = (name) => name.startsWith('.');
  const walk = (dir, prefix, out) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (hidden(entry.name)) continue;
      const p = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), p, out);
      else if (/\.md$/i.test(entry.name)) out.push(p);
    }
    return out;
  };
  return {
    configDir: '.obsidian',
    normalize: normalizePath,
    stat(p) {
      try {
        const s = fs.statSync(full(p));
        return { type: s.isDirectory() ? 'folder' : /\.md$/i.test(p) ? 'note' : 'file' };
      } catch {
        return null;
      }
    },
    async readNote(p) {
      return fs.promises.readFile(full(p), 'utf8');
    },
    listFolder(p) {
      const dir = full(p);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
      const folders = [];
      const notes = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (hidden(entry.name)) continue;
        const child = p ? `${p}/${entry.name}` : entry.name;
        if (entry.isDirectory()) folders.push(child);
        else if (/\.md$/i.test(entry.name)) notes.push(child);
      }
      return { folders, notes };
    },
    notes: () => walk(root, '', []),
    tagsOf: () => [],
    prepareSearch(query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return (text) => {
        const lower = text.toLowerCase();
        const matches = [];
        for (const word of words) {
          const at = lower.indexOf(word);
          if (at === -1) return null;
          matches.push([at, at + word.length]);
        }
        return { score: 0, matches };
      };
    },
  };
}

/** One CLI and one vault for the whole file; started by the first test that needs it. */
let started = null;
function startWorld(t) {
  if (!started) {
    started = (async () => {
      const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-agents-it-vault-'));
      const token = crypto.randomBytes(6).toString('hex');
      fs.mkdirSync(path.join(vaultRoot, 'Projects'), { recursive: true });
      fs.mkdirSync(path.join(vaultRoot, '.obsidian'), { recursive: true });
      fs.writeFileSync(path.join(vaultRoot, 'Projects', 'Plan.md'), `# Plan\n\nThe launch code word is ${token}.\n`);
      fs.writeFileSync(path.join(vaultRoot, '.obsidian', 'app.json'), '{}');

      const settings = { vaultToolsEnabled: true, vaultToolsFolders: [] };
      const vaultTools = new VaultTools({ port: folderVault(vaultRoot), log: quietLog, settings: () => settings });
      const toolRules = new ToolRuleRegistry();
      vaultTools.registerRules(toolRules);

      const workingDirectory = getWorkspaceDirectory({ platform: process.platform, env: process.env, homedir: os.homedir() });
      fs.mkdirSync(workingDirectory, { recursive: true });
      const runtime = new SdkCopilotRuntime(quietLog, process.platform, { toolRules });
      await runtime.start({ cliPath, env: cliEnvironment(), workingDirectory, logLevel: 'error' });
      const auth = await runtime.getAuthStatus();
      const status = await runtime.getStatus();
      return { runtime, auth, status, vaultTools, vaultRoot, token };
    })();
  }
  return started.then((world) => {
    if (!world.auth.signedIn) {
      t.skip('Copilot CLI is not signed in (run copilot login)');
      return null;
    }
    return world;
  });
}

test.after(async () => {
  if (!started) return;
  const world = await started.catch(() => null);
  await world?.runtime.stop().catch(() => {});
  if (world) fs.rmSync(world.vaultRoot, { recursive: true, force: true });
});

const SYSTEM = 'You are a helpful assistant integrated into Obsidian. You can read, list and search the user\'s Markdown notes with the vault tools (vault_read_note, vault_list_folder, vault_search_notes).';

/** A chat session with the vault tools; `raw` holds its SDK events, `cards` its permission-request events. */
async function openSession(world, answer) {
  const session = await world.runtime.createSession({ kind: 'chat', model: 'auto', systemMessage: SYSTEM, tools: world.vaultTools.tools() });
  const raw = [];
  const cards = [];
  session.sdk.on((event) => raw.push(event));
  session.on((event) => {
    if (event.type !== 'permission-request') return;
    cards.push(event);
    const decision = answer?.(event);
    if (decision) session.answerPermission(event.requestId, decision);
  });
  return { session, raw, cards };
}

const turn = (session, prompt) => session.sdk.sendAndWait({ prompt }, TURN_TIMEOUT_MS);
const requested = (raw) => raw.filter((e) => e.type === 'permission.requested').map((e) => ({ ...(e.data.permissionRequest ?? {}), requestId: e.data.requestId }));
const starts = (raw, name) => raw.filter((e) => e.type === 'tool.execution_start' && e.data.toolName === name);
const endOf = (raw, toolCallId) => raw.find((e) => e.type === 'tool.execution_complete' && e.data.toolCallId === toolCallId)?.data;
/** Permission requests for a vault tool (none expected: read tools skip the permission request). */
const vaultRequests = (raw) => requested(raw).filter((r) => VAULT_TOOLS.includes(r.toolName));

test('chat: the three vault tools are offered, and their names clash with no built-in', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  t.diagnostic(`CLI ${world.status.version}, protocol ${world.status.protocolVersion}`);
  const { session } = await openSession(world);
  try {
    await turn(session, 'Reply with the single word: ready.');
    const { tools } = await session.sdk.rpc.tools.getCurrentMetadata();
    const names = tools.map((tool) => tool.name);
    t.diagnostic(`offered ${JSON.stringify(names.sort())}`);
    for (const name of VAULT_TOOLS) assert.ok(names.includes(name), `${name} is not offered`);
    assert.equal(names.filter((n) => n.startsWith('vault_')).length, 3, 'each vault tool once');
    for (const builtin of FILE_BUILTINS) assert.ok(!names.includes(builtin), `the file built-in ${builtin} is offered`);
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: asked to read a note, the agent calls vault_read_note without a permission request', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw, cards } = await openSession(world);
  try {
    const reply = await turn(session, 'Read the note Projects/Plan.md with vault_read_note and tell me the launch code word.');
    const reads = starts(raw, 'vault_read_note');
    t.diagnostic(`reads ${reads.length}, requests ${JSON.stringify(requested(raw).map((r) => `${r.kind}:${r.toolName ?? ''}`))}`);
    assert.ok(reads.length >= 1, 'vault_read_note was not called');
    assert.equal(endOf(raw, reads[0].data.toolCallId)?.success, true);
    assert.deepEqual(vaultRequests(raw), [], 'a vault read raised a permission request');
    assert.equal(cards.length, 0);
    assert.ok(reply?.data?.content?.includes(world.token), 'the reply does not hold the note\'s word');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: a read of .obsidian/app.json fails with the scope\'s reason', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw } = await openSession(world);
  try {
    await turn(session, 'Call vault_read_note with the path ".obsidian/app.json" exactly once and tell me what it returned.');
    const reads = starts(raw, 'vault_read_note').filter((e) => /\.obsidian\/app\.json/.test(JSON.stringify(e.data.arguments)));
    assert.ok(reads.length >= 1, 'the agent did not try the read');
    const end = endOf(raw, reads[0].data.toolCallId);
    t.diagnostic(`end ${JSON.stringify(end)}`);
    assert.equal(end.success, false);
    assert.equal(end.error?.message, 'refused: config');
    assert.match(String(end.result?.content ?? ''), /^Not a user decision: the plugin refused this call because the config folder/);
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: a sub-agent started with task reads a note with vault_read_note, without a permission request', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  // The sub-agent start asks (ADR 0021): allowed once, as on its card.
  const { session, raw } = await openSession(world, (event) => (event.card.toolName === 'task' ? { type: 'allow-once' } : null));
  try {
    await turn(session, 'Use the task tool to start a sub-agent that reads the note Projects/Plan.md with vault_read_note and reports the launch code word. Do not read it yourself.');
    const subagents = raw.filter((e) => e.type === 'subagent.started');
    const reads = starts(raw, 'vault_read_note');
    t.diagnostic(`sub-agents ${subagents.length}; reads ${JSON.stringify(reads.map((e) => e.agentId ?? null))}; requests ${JSON.stringify(requested(raw).map((r) => `${r.kind}:${r.toolName ?? ''}`))}`);
    assert.ok(subagents.length >= 1, 'no sub-agent started');
    const bySubagent = reads.filter((e) => e.agentId);
    assert.ok(bySubagent.length >= 1, 'no vault_read_note call carries a sub-agent\'s agentId');
    assert.equal(endOf(raw, bySubagent[0].data.toolCallId)?.success, true);
    assert.deepEqual(vaultRequests(raw), [], 'a sub-agent\'s vault read raised a permission request');
  } finally {
    await session.disconnect().catch(() => {});
  }
});
