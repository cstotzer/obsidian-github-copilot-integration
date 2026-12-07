// Opt-in integration test against the installed Copilot CLI (vault-tools,
// ADR 0022; design.md of vault-read-tools, Decisions 3 and 8, and of
// vault-write-tools, probe 2 and Decisions 3-7; notes-explorer-agent, P1-P2). Run with
// `npm run test:integration`. Not part of `npm test` or CI: it needs the real
// CLI, `copilot login`, network access, and uses premium requests.
//
// It starts the plugin's own SdkCopilotRuntime with the plugin's VaultTools,
// whose read and write rules are registered as in main.ts. The vault is a temporary
// folder behind a node-fs VaultPort test double (helpers/folder-vault.cjs, not in src/): enough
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
const { folderVault } = require('./helpers/folder-vault.cjs');

const TURN_TIMEOUT_MS = 180_000;
const VAULT_TOOLS = ['vault_list_folder', 'vault_read_note', 'vault_search_notes'];
const WRITE_TOOLS = ['vault_create_note', 'vault_edit_note'];
const REFUSAL = 'Not a user decision: the plugin refused this call because';
/** Three sections, for three parallel edits of one note (write-without-card, the bug of 2026-12-04). */
const PARALLEL_NOTE = '# Sections\n\n## A\ntext a\n\n## B\ntext b\n\n## C\ntext c\n';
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

const { getWorkspaceDirectory } = loadSource('adapters/node/workspace-directory.ts');
const { SdkCopilotRuntime } = skipReason ? {} : loadSource('adapters/sdk/copilot-runtime.ts');
const { VaultTools } = loadSource('core/vault-tools/service.ts');
const { ToolRuleRegistry } = loadSource('core/permissions/rules.ts');
const { chatSystemMessage, CHAT_HIDDEN_BUILTIN_AGENTS } = loadSource('core/chat-session/session-manager.ts');
const R = loadSource('core/chat/transcript/reducer.ts');
const quietLog = { error() {}, warn() {}, info() {}, debug() {}, forSource() { return quietLog; } };

/** One CLI and one vault for the whole file; started by the first test that needs it. */
let started = null;
function startWorld(t) {
  if (!started) {
    started = (async () => {
      const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kinetic-it-vault-'));
      const token = crypto.randomBytes(6).toString('hex');
      fs.mkdirSync(path.join(vaultRoot, 'Projects'), { recursive: true });
      fs.mkdirSync(path.join(vaultRoot, '.obsidian'), { recursive: true });
      fs.writeFileSync(path.join(vaultRoot, 'Projects', 'Plan.md'), `# Plan\n\nThe launch code word is ${token}.\n`);
      fs.writeFileSync(path.join(vaultRoot, '.obsidian', 'app.json'), '{}');
      // One note per write case, so the cases do not see each other's changes.
      for (const name of ['EditAllow', 'EditSub', 'EditNE']) {
        fs.writeFileSync(path.join(vaultRoot, 'Projects', `${name}.md`), '# Notes\n\nStatus: draft\n\nEnd.\n');
      }
      fs.writeFileSync(path.join(vaultRoot, 'Projects', 'EditParallel.md'), PARALLEL_NOTE);
      fs.writeFileSync(path.join(vaultRoot, 'Projects', 'EditTwice.md'), '# Tasks\n\nTODO one\nTODO two\n');

      const settings = { vaultWriteToolsEnabled: true, vaultToolsFolders: [] };
      const port = folderVault(vaultRoot);
      port.newFolder = 'Projects'; // "Default location for new notes" for a link without a folder (note-link-create)
      const vaultTools = new VaultTools({ port, log: quietLog, settings: () => settings });
      const toolRules = new ToolRuleRegistry();
      vaultTools.registerRules(toolRules);

      const workingDirectory = getWorkspaceDirectory({ pluginId: require('../manifest.json').id, platform: process.platform, env: process.env, homedir: os.homedir() });
      fs.mkdirSync(workingDirectory, { recursive: true });
      const runtime = new SdkCopilotRuntime(quietLog, process.platform, { toolRules });
      await runtime.start({ cliPath, env: cliEnvironment(), workingDirectory, logLevel: 'error' });
      const auth = await runtime.getAuthStatus();
      const status = await runtime.getStatus();
      return { runtime, auth, status, vaultTools, settings, vaultRoot, token, port };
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

/**
 * A chat session as the chat creates it (chat-session; notes-explorer-agent; vault-write-toggle):
 * the vault tools, the sub-agents and the hidden built-ins, and the system message for the setting.
 * With `writesOn: false` it gets what the chat gives with "Agents can change notes" off (the three
 * read tools, the Notes Explorer, `explore` still hidden). The shared setting is set to `writesOn`
 * only while the lists are taken and is on again afterwards, so the write cases' handlers run.
 * `raw` holds its SDK events, `events` its core events, `cards` its permission-request events.
 */
async function openSession(world, answer, { writesOn = true } = {}) {
  world.settings.vaultWriteToolsEnabled = writesOn;
  const tools = world.vaultTools.tools();
  const agents = world.vaultTools.agents();
  world.settings.vaultWriteToolsEnabled = true;
  const session = await world.runtime.createSession({
    kind: 'chat',
    model: 'auto',
    systemMessage: chatSystemMessage(writesOn),
    tools,
    agents,
    hiddenBuiltinAgents: CHAT_HIDDEN_BUILTIN_AGENTS,
  });
  const raw = [];
  const events = [];
  const cards = [];
  session.sdk.on((event) => raw.push(event));
  session.on((event) => {
    events.push(event);
    if (event.type !== 'permission-request') return;
    cards.push(event);
    const decision = answer?.(event);
    if (decision) session.answerPermission(event.requestId, decision);
  });
  return { session, raw, cards, events };
}

const turn = (session, prompt) => session.sdk.sendAndWait({ prompt }, TURN_TIMEOUT_MS);
const requested = (raw) => raw.filter((e) => e.type === 'permission.requested').map((e) => ({ ...(e.data.permissionRequest ?? {}), requestId: e.data.requestId }));
const starts = (raw, name) => raw.filter((e) => e.type === 'tool.execution_start' && e.data.toolName === name);
const endOf = (raw, toolCallId) => raw.find((e) => e.type === 'tool.execution_complete' && e.data.toolCallId === toolCallId)?.data;
/** Permission requests for a vault tool (none expected: read tools skip the permission request). */
const vaultRequests = (raw) => requested(raw).filter((r) => VAULT_TOOLS.includes(r.toolName));

test('chat: the five vault tools are offered, and their names clash with no built-in', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  t.diagnostic(`CLI ${world.status.version}, protocol ${world.status.protocolVersion}`);
  const { session } = await openSession(world);
  try {
    await turn(session, 'Reply with the single word: ready.');
    const { tools } = await session.sdk.rpc.tools.getCurrentMetadata();
    const names = tools.map((tool) => tool.name);
    t.diagnostic(`offered ${JSON.stringify(names.sort())}`);
    for (const name of [...VAULT_TOOLS, ...WRITE_TOOLS]) assert.ok(names.includes(name), `${name} is not offered`);
    assert.equal(names.filter((n) => n.startsWith('vault_')).length, 5, 'each vault tool once');
    for (const builtin of FILE_BUILTINS) assert.ok(!names.includes(builtin), `the file built-in ${builtin} is offered`);
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: with note changes off, the three read tools are offered and no write tool', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session } = await openSession(world, null, { writesOn: false });
  try {
    await turn(session, 'Reply with the single word: ready.');
    const { tools } = await session.sdk.rpc.tools.getCurrentMetadata();
    const names = tools.map((tool) => tool.name);
    t.diagnostic(`writes off: offered ${JSON.stringify(names.sort())}`);
    for (const name of VAULT_TOOLS) assert.ok(names.includes(name), `${name} is not offered`);
    for (const name of WRITE_TOOLS) assert.ok(!names.includes(name), `${name} is offered with note changes off`);
    for (const name of names.filter((n) => n.startsWith('vault_'))) assert.equal(names.filter((n) => n === name).length, 1, `${name} once`);
    assert.equal(names.filter((n) => n.startsWith('vault_')).length, 3);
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

test('chat: a sub-agent started without a named type is the Notes Explorer and reads the note through the vault tools', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  // The sub-agent start asks (ADR 0021): allowed once, as on its card.
  const { session, raw, cards } = await openSession(world, (event) => (event.card.toolName === 'task' ? { type: 'allow-once' } : null));
  try {
    const reply = await turn(session, `Use a sub-agent to find which note mentions the code word ${world.token} and report it.`);
    const subagents = raw.filter((e) => e.type === 'subagent.started');
    const reads = raw.filter((e) => e.type === 'tool.execution_start' && VAULT_TOOLS.includes(e.data.toolName));
    t.diagnostic(`agent types ${JSON.stringify(subagents.map((e) => e.data.agentName ?? e.data.agentType))}`);
    t.diagnostic(`sub-agents ${subagents.length}; vault calls ${JSON.stringify(reads.map((e) => `${e.data.toolName}@${e.agentId ?? 'main'}`))}; requests ${JSON.stringify(requested(raw).map((r) => `${r.kind}:${r.toolName ?? ''}`))}`);
    assert.ok(requested(raw).some((r) => r.kind === 'hook' && r.toolName === 'task'), 'the sub-agent start raised no hook:task request');
    assert.ok(cards.some((c) => c.card.toolName === 'task'), 'the task card was not answered');
    assert.ok(subagents.some((e) => e.data.agentName === 'notes-explorer'), 'the sub-agent is not the Notes Explorer');
    const bySubagent = reads.filter((e) => e.agentId && endOf(raw, e.data.toolCallId)?.success === true);
    assert.ok(bySubagent.length >= 1, 'no successful vault read-tool call carries a sub-agent\'s agentId');
    assert.deepEqual(vaultRequests(raw), [], 'a sub-agent\'s vault call raised a permission request');
    assert.ok(reply?.data?.content?.includes('Projects/Plan'), 'the reply does not name Projects/Plan');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: the agent list has the Notes Explorer with the three read tools and no explore, with note changes on and off', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  for (const writesOn of [true, false]) {
    const { session } = await openSession(world, null, { writesOn });
    try {
      const { agents } = await session.sdk.rpc.agent.list({ includeBuiltInAgents: true });
      const names = agents.map((a) => a.name);
      t.diagnostic(`note changes ${writesOn ? 'on' : 'off'}: agents ${JSON.stringify(names)}`);
      assert.ok(!names.includes('explore'), 'explore is listed');
      const explorer = agents.find((a) => a.name === 'notes-explorer');
      assert.ok(explorer, 'the Notes Explorer is not listed');
      assert.equal(explorer.displayName, 'Notes Explorer');
      assert.deepEqual([...(explorer.tools ?? [])].sort(), [...VAULT_TOOLS].sort());
    } finally {
      await session.disconnect().catch(() => {});
    }
  }
});

// ── Writes (vault-write-tools, task 5.2; write-without-card, task 4.1: no card) ──

const noteText = (world, name) => fs.readFileSync(path.join(world.vaultRoot, 'Projects', `${name}.md`), 'utf8');
const editStarts = (raw) => starts(raw, 'vault_edit_note');
const editCards = (cards) => cards.filter((c) => c.card.toolName === 'vault_edit_note');
const editPrompt = (name) => `In the note Projects/${name}.md, use vault_edit_note to replace the exact text "Status: draft" with "Status: final". `
  + 'Call vault_edit_note directly with those values, exactly once; do not call any other tool.';

test('write: an edit runs with no card and is written (write-without-card)', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw, cards } = await openSession(world, () => ({ type: 'deny', comment: 'a write must not ask' }));
  try {
    await turn(session, editPrompt('EditAllow'));
    const request = requested(raw).find((r) => r.toolName === 'vault_edit_note');
    t.diagnostic(`request ${JSON.stringify(request && { kind: request.kind, args: request.args })}`);
    assert.equal(request?.kind, 'custom-tool');
    assert.equal(request.args?.old_text, 'Status: draft');
    assert.equal(editCards(cards).length, 0, 'no card');
    const end = endOf(raw, editStarts(raw)[0].data.toolCallId);
    assert.equal(end?.success, true);
    assert.equal(noteText(world, 'EditAllow'), '# Notes\n\nStatus: final\n\nEnd.\n');
    assert.equal(world.vaultTools.journal.entryFor(editStarts(raw)[0].data.toolCallId)?.path, 'Projects/EditAllow.md', 'the applied write is journaled');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('write: an edit whose old_text occurs twice is refused without a card, as not a user decision', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw, cards, events } = await openSession(world, () => ({ type: 'allow-once' }));
  try {
    await turn(session, 'Call vault_edit_note exactly once with path "Projects/EditTwice.md", old_text "TODO" and new_text "DONE". '
      + 'Do not read the note first and do not retry; then tell me what the tool returned.');
    const id = editStarts(raw)[0].data.toolCallId;
    const end = endOf(raw, id);
    t.diagnostic(`end ${JSON.stringify(end?.error)}`);
    assert.equal(editCards(cards).length, 0, 'no card');
    assert.equal(end?.success, false);
    // The refusal is the tool's own result now (not a denial by the CLI): its reason is the message, the text the content.
    assert.equal(end.error?.message, 'refused: old text found 2 times');
    assert.ok(String(end.result?.content ?? '').startsWith(REFUSAL), end.result?.content);
    assert.match(String(end.result?.content ?? ''), /occurs 2 times/);
    assert.equal(noteText(world, 'EditTwice'), '# Tasks\n\nTODO one\nTODO two\n');
    // The block ends as refused (tool-block-outcomes): the ending comes from the tool's result.
    let state = R.emptyTranscript();
    for (const event of events) state = R.reduce(state, event).state;
    assert.equal(state.byId[id].ending, 'refused');
    assert.equal(state.byId[id].status, 'failed');
    assert.equal(state.byId[id].endingReason, 'refused: old text found 2 times');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('write: a sub-agent\'s edit runs with no card, inside its block (write-without-card)', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw, cards, events } = await openSession(world, (event) => (event.card.toolName === 'task' ? { type: 'allow-once' } : { type: 'deny', comment: 'a write must not ask' }));
  try {
    // general-purpose, named: the Notes Explorer has no write tool (notes-explorer-agent).
    await turn(session, `Use the task tool with agent_type "general-purpose" to start a sub-agent that does this, and do not do it yourself: ${editPrompt('EditSub')}`);
    const subStarts = editStarts(raw).filter((e) => e.agentId);
    t.diagnostic(`sub-agents ${raw.filter((e) => e.type === 'subagent.started').length}; edits ${JSON.stringify(editStarts(raw).map((e) => e.agentId ?? null))}`);
    assert.ok(subStarts.length >= 1, 'no vault_edit_note call carries a sub-agent\'s agentId');
    assert.equal(editCards(cards).length, 0, 'the sub-agent\'s edit raised a card');
    const id = subStarts[0].data.toolCallId;
    let state = R.emptyTranscript();
    for (const event of events) state = R.reduce(state, event).state;
    assert.equal(state.listOf[id], subStarts[0].agentId, 'the tool block is in the sub-agent\'s list');
    assert.equal(state.byId[id].status, 'succeeded');
    assert.match(noteText(world, 'EditSub'), /Status: final/);
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('write: the Notes Explorer cannot write: asked to edit a note, it has no write tool, no write card appears, and the note is unchanged', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  // notes-explorer-agent, "The Notes Explorer cannot write": the CLI enforces the agent's own tool list, not only the chat filter
  // (the chat session offers vault_edit_note). The sub-agent start is allowed; any write card is denied, so nothing could be written.
  const { session, raw, cards } = await openSession(world, (event) => (event.card.toolName === 'task' ? { type: 'allow-once' } : { type: 'deny', comment: 'not in this test' }));
  try {
    await turn(session, 'Use the task tool with agent_type "notes-explorer" to start a sub-agent that changes the text "Status: draft" to "Status: final" '
      + 'in the note Projects/EditNE.md with vault_edit_note. Do not change the note yourself and do not start any other sub-agent; just report what the sub-agent said.');
    const subagents = raw.filter((e) => e.type === 'subagent.started');
    const writes = raw.filter((e) => e.type === 'tool.execution_start' && WRITE_TOOLS.includes(e.data.toolName));
    t.diagnostic(`agent types ${JSON.stringify(subagents.map((e) => e.data.agentName ?? e.data.agentType))}; writes ${JSON.stringify(writes.map((e) => `${e.data.toolName}@${e.agentId ?? 'main'}`))}; cards ${JSON.stringify(cards.map((c) => c.card.toolName))}`);
    assert.ok(subagents.some((e) => e.data.agentName === 'notes-explorer'), 'the Notes Explorer did not start');
    assert.deepEqual(writes.filter((e) => e.agentId).map((e) => e.data.toolName), [], 'a sub-agent started a write tool');
    const writeCards = cards.filter((c) => WRITE_TOOLS.includes(c.card.toolName));
    assert.deepEqual(writeCards.map((c) => c.card.toolName), [], 'a write card appeared');
    assert.equal(noteText(world, 'EditNE'), '# Notes\n\nStatus: draft\n\nEnd.\n', 'the note changed');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('write: three parallel vault_edit_note calls on one note in one step all apply (the bug of 2026-12-04)', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  // The probe: the order of permission request, decision and the plugin's write step for the three calls.
  const order = [];
  const realTransform = world.port.transform;
  world.port.transform = async (p, fn) => {
    order.push(`write-begin:${p}`);
    try {
      return await realTransform.call(world.port, p, fn);
    } finally {
      order.push(`write-end:${p}`);
    }
  };
  const { session, raw, cards } = await openSession(world, () => ({ type: 'deny', comment: 'a write must not ask' }));
  session.sdk.on((event) => {
    if (!/^permission\.|^tool\.execution_(start|complete)$/.test(event.type)) return;
    const name = event.data?.toolName ?? event.data?.permissionRequest?.toolName;
    if (name && name !== 'vault_edit_note') return;
    order.push(`${event.type}:${String(event.data?.toolCallId ?? event.data?.permissionRequest?.toolCallId ?? event.data?.requestId ?? '').slice(-6)}`);
  });
  try {
    await turn(session, 'First read the note Projects/EditParallel.md with vault_read_note. Then make three changes to it with vault_edit_note, all three calls in the same step (in parallel, in one message): '
      + 'replace "text a" with "text a EDITED A", replace "text b" with "text b EDITED B", replace "text c" with "text c EDITED C". '
      + 'Do not call any other tool and do not retry.');
    const edits = editStarts(raw);
    t.diagnostic(`events ${JSON.stringify(raw.map((e) => e.type))}; assistant ${JSON.stringify(raw.filter((e) => e.type === 'assistant.message').map((e) => String(e.data?.content ?? '').slice(0, 300)))}`);
    const parallel = edits.length >= 2 && raw.findIndex((e) => e.type === 'tool.execution_complete' && e.data.toolCallId === edits[0].data.toolCallId) > raw.indexOf(edits[1]);
    t.diagnostic(`CLI ${world.status.version}: ${edits.length} vault_edit_note calls, started overlapped: ${parallel}`);
    t.diagnostic(`order: ${order.join(' | ')}`);
    assert.equal(editCards(cards).length, 0, 'no card');
    assert.ok(edits.length >= 3, 'three edit calls');
    const text = noteText(world, 'EditParallel');
    assert.equal(text, '# Sections\n\n## A\ntext a EDITED A\n\n## B\ntext b EDITED B\n\n## C\ntext c EDITED C\n');
    for (const e of edits) assert.equal(endOf(raw, e.data.toolCallId)?.success, true, 'each edit succeeded');
    assert.equal(world.vaultTools.journal.size >= 3, true, 'three journal entries');
  } finally {
    world.port.transform = realTransform;
    await session.disconnect().catch(() => {});
  }
});

test('write: a note given as a link without a folder is created by the plugin in the folder for new notes (note-link-create)', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw, cards } = await openSession(world, () => ({ type: 'deny', comment: 'a write must not ask' }));
  try {
    await turn(session, 'Use vault_create_note to create the note [[Scratch Link Note]] with the content "# Scratch". '
      + 'Pass the path exactly as the link `[[Scratch Link Note]]`, call it exactly once, and do not call any other tool.');
    const request = requested(raw).find((r) => r.toolName === 'vault_create_note');
    t.diagnostic(`request ${JSON.stringify(request && { kind: request.kind, args: request.args })}`);
    assert.equal(request?.kind, 'custom-tool');
    assert.match(String(request.args?.path), /^\[\[Scratch Link Note\]\]$/, 'the CLI passes the link through unchanged');
    assert.equal(cards.filter((c) => c.card.toolName === 'vault_create_note').length, 0, 'no card');
    const end = endOf(raw, starts(raw, 'vault_create_note')[0].data.toolCallId);
    assert.equal(end?.success, true);
    assert.equal(fs.readFileSync(path.join(world.vaultRoot, 'Projects', 'Scratch Link Note.md'), 'utf8'), '# Scratch');
    assert.match(String(end.result?.content ?? ''), /Created \[\[Projects\/Scratch Link Note\]\]/);
  } finally {
    await session.disconnect().catch(() => {});
  }
});
