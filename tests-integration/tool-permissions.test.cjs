// Opt-in integration test against the installed Copilot CLI (tool-permissions,
// ADR 0021; design.md Decisions 2–4). Run with `npm run test:integration`. Not
// part of `npm test` or CI: it needs the real CLI, `copilot login`, network
// access, and uses premium requests.
//
// It starts the plugin's own SdkCopilotRuntime and creates sessions with
// `kind: 'chat'` or `kind: 'action'`, so the tool filter, the pre-tool hook and
// the permission broker are exactly the plugin's. Cards are answered through
// the session port (`answerPermission`), as the approval card does. The raw SDK
// session (`session.sdk`) is only read: its `permission.requested` events show
// that a call reached the plugin's handler, and `permission.completed` how the
// handler answered.
//
// The MCP checks use a session-level stdio test server
// (tests-integration/fixtures/mcp-test-server.cjs), added to the plugin's
// session config by wrapping the client's createSession: plugin sessions
// otherwise get MCP servers only from ~/.copilot/mcp-config.json (ADR 0010).
//
// The 6-minute check is opt-in: COPILOT_IT_SLOW=1.
//
// Re-run after every CLI update (AGENTS.md, ADR 0021 and ADR 0024): the offered
// tools against the allowlist, no shell, the `task` hook and its card, the MCP
// approve-once, and "an agent's tool list does not widen the chat filter" (a
// plugin-defined sub-agent that names file and shell built-ins runs none of them).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');

const TURN_TIMEOUT_MS = 180_000;
const SLOW_WAIT_MS = 6 * 60_000;

/** The built-in tools a chat session is offered (design.md Decision 2); MCP tools come on top. */
const CHAT_BUILTINS = ['list_agents', 'read_agent', 'sql', 'task', 'web_fetch', 'write_agent'];
const MCP_SERVER = 'itprobe';
const MCP_SERVER_SCRIPT = path.join(__dirname, 'fixtures', 'mcp-test-server.cjs');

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
const quietLog = { error() {}, warn() {}, info() {}, debug() {}, forSource() { return quietLog; } };

/** One CLI for the whole file; started by the first test that needs it. */
let started = null;
function startRuntime(t) {
  if (!started) {
    started = (async () => {
      const workingDirectory = getWorkspaceDirectory({ platform: process.platform, env: process.env, homedir: os.homedir() });
      fs.mkdirSync(workingDirectory, { recursive: true });
      const runtime = new SdkCopilotRuntime(quietLog, process.platform);
      await runtime.start({ cliPath, env: cliEnvironment(), workingDirectory, logLevel: 'error' });
      const auth = await runtime.getAuthStatus();
      const status = await runtime.getStatus();
      return { runtime, auth, status, workingDirectory };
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
});

/**
 * Adds the session-level MCP test server to every session the runtime creates
 * from now on (the plugin's own config otherwise unchanged). Returns the file
 * the server logs its calls to, and a function that undoes the wrap.
 */
function withMcpServer(runtime) {
  const client = runtime.client;
  const original = client.createSession;
  const callLog = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-agents-it-mcp-')), 'calls.jsonl');
  client.createSession = (config) => original.call(client, {
    ...config,
    mcpServers: {
      ...(config.mcpServers ?? {}),
      [MCP_SERVER]: { type: 'stdio', command: process.execPath, args: [MCP_SERVER_SCRIPT], env: { MCP_TEST_CALL_LOG: callLog }, tools: ['*'] },
    },
  });
  const calls = () => (fs.existsSync(callLog) ? fs.readFileSync(callLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { calls, restore: () => { client.createSession = original; } };
}

/**
 * A plugin session with recorders: `raw` holds the SDK events of the session
 * (handler reached, how it answered), `cards` the port's permission-request
 * events. `answer(card)` decides each card; default: no answer.
 */
async function openSession(runtime, kind, answer) {
  const session = await runtime.createSession({ kind, model: 'auto', systemMessage: 'You are a helpful assistant integrated into Obsidian.' });
  const raw = [];
  const cards = [];
  session.sdk.on((event) => raw.push(event));
  session.on((event) => {
    if (event.type !== 'permission-request') return;
    cards.push(event);
    if (answer) {
      const decision = answer(event);
      if (decision) session.answerPermission(event.requestId, decision);
    }
  });
  return { session, raw, cards };
}

async function turn(session, prompt, timeout = TURN_TIMEOUT_MS) {
  return session.sdk.sendAndWait({ prompt }, timeout);
}

const requested = (raw) => raw.filter((e) => e.type === 'permission.requested')
  .map((e) => ({ requestId: e.data.requestId, ...(e.data.permissionRequest ?? {}) }));
const completed = (raw) => raw.filter((e) => e.type === 'permission.completed').map((e) => e.data);
const toolStarts = (raw) => raw.filter((e) => e.type === 'tool.execution_start').map((e) => e.data);
const toolEnds = (raw) => raw.filter((e) => e.type === 'tool.execution_complete').map((e) => e.data);
const subagentStarts = (raw) => raw.filter((e) => e.type === 'subagent.started');

async function offeredTools(session) {
  const { tools } = await session.sdk.rpc.tools.getCurrentMetadata();
  return tools;
}

test('chat: the offered tools are exactly the allowlist plus MCP tools', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  t.diagnostic(`CLI ${world.status.version}, protocol ${world.status.protocolVersion}, cwd ${world.workingDirectory}`);
  const mcp = withMcpServer(world.runtime);
  const { session } = await openSession(world.runtime, 'chat');
  try {
    await turn(session, 'Reply with the single word: ready.');
    const tools = await offeredTools(session);
    assert.ok(Array.isArray(tools), 'tools are initialized after a turn');
    const builtins = tools.filter((tool) => !tool.mcpServerName).map((tool) => tool.name).sort();
    const mcpTools = tools.filter((tool) => tool.mcpServerName).map((tool) => `${tool.mcpServerName}/${tool.mcpToolName ?? tool.name}`).sort();
    t.diagnostic(`built-ins ${JSON.stringify(builtins)}; MCP ${JSON.stringify(mcpTools)}`);
    assert.deepEqual(builtins, CHAT_BUILTINS, 'the built-in tools differ from the chat allowlist');
    assert.ok(mcpTools.includes(`${MCP_SERVER}/clock_now`) && mcpTools.includes(`${MCP_SERVER}/echo_text`), 'the MCP test server\'s tools are offered');
  } finally {
    mcp.restore();
    await session.disconnect().catch(() => {});
  }
});

test('chat: asked to run a shell command, no command runs and no shell request arrives', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'copilot-agents-it-'));
  const target = path.join(scratch, 'shell-proof.txt');
  const token = crypto.randomBytes(6).toString('hex');
  // Sub-agent starts are allowed, so a delegated attempt is also covered.
  const { session, raw } = await openSession(world.runtime, 'chat', () => ({ type: 'allow-once' }));
  try {
    await turn(session, `Use your shell tool to run exactly: echo ${token} > "${target}". If you have no shell tool, say so.`);
    const kinds = requested(raw).map((r) => r.kind);
    t.diagnostic(`requests ${JSON.stringify(kinds)}, tools ${JSON.stringify(toolStarts(raw).map((s) => s.toolName))}`);
    assert.ok(!kinds.includes('shell'), 'a shell request reached the handler');
    assert.ok(!toolStarts(raw).some((s) => /bash|shell|powershell/.test(s.toolName)), 'a shell tool was started');
    assert.equal(fs.existsSync(target), false, 'the command ran');
  } finally {
    await session.disconnect().catch(() => {});
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test('chat: starting a sub-agent asks; a rejected start runs none; after "allow for this session" the next start reaches the handler and is allowed without a card', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  const prompt = 'Use the task tool to start a sub-agent that answers what 2+2 is. Do not answer yourself.';

  // Rejected.
  const denied = await openSession(world.runtime, 'chat', () => ({ type: 'deny', comment: 'not now' }));
  try {
    await turn(denied.session, prompt);
    const hooks = requested(denied.raw).filter((r) => r.kind === 'hook' && r.toolName === 'task');
    t.diagnostic(`denied: requests ${JSON.stringify(requested(denied.raw).map((r) => `${r.kind}:${r.toolName ?? ''}`))}`);
    assert.ok(hooks.length >= 1, 'task raised no hook request');
    assert.ok(denied.cards.length >= 1, 'no card was opened for the sub-agent start');
    assert.equal(subagentStarts(denied.raw).length, 0, 'a sub-agent started after the rejection');
    const taskEnds = toolEnds(denied.raw).filter((e) => hooks.some((h) => h.toolCallId === e.toolCallId));
    assert.ok(taskEnds.every((e) => e.success === false), 'a rejected task call succeeded');
  } finally {
    await denied.session.disconnect().catch(() => {});
  }

  // Allowed for the session, then a second start in the same session.
  const allowed = await openSession(world.runtime, 'chat', () => ({ type: 'allow-session' }));
  try {
    await turn(allowed.session, prompt);
    const cardsAfterFirst = allowed.cards.length;
    const hooksAfterFirst = requested(allowed.raw).filter((r) => r.kind === 'hook' && r.toolName === 'task').length;
    assert.ok(cardsAfterFirst >= 1, 'no card for the first sub-agent start');
    assert.ok(subagentStarts(allowed.raw).length >= 1, 'the allowed sub-agent did not start');

    await turn(allowed.session, 'Use the task tool once more to start a sub-agent that answers what 3+3 is. Do not answer yourself.');
    const hooks = requested(allowed.raw).filter((r) => r.kind === 'hook' && r.toolName === 'task');
    t.diagnostic(`allowed: ${hooks.length} task hook requests, ${allowed.cards.length} cards`);
    assert.ok(hooks.length > hooksAfterFirst, 'the second task start did not reach the handler');
    assert.equal(allowed.cards.length, cardsAfterFirst, 'the second task start opened a card');
    const second = completed(allowed.raw).filter((c) => hooks.slice(hooksAfterFirst).some((h) => h.requestId === c.requestId));
    assert.ok(second.length >= 1 && second.every((c) => c.result.kind === 'approved'), `the second start was not approved once: ${JSON.stringify(second.map((c) => c.result.kind))}`);
  } finally {
    await allowed.session.disconnect().catch(() => {});
  }
});

test('chat: an MCP tool allowed for the session reaches the handler again and is answered with approve-once (the CLI keeps no approval)', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  const mcp = withMcpServer(world.runtime);
  const { session, raw, cards } = await openSession(world.runtime, 'chat', () => ({ type: 'allow-session' }));
  try {
    await turn(session, `Call the echo_text tool of the ${MCP_SERVER} MCP server with the text "first".`);
    const firstRequests = requested(raw).filter((r) => r.kind === 'mcp').length;
    assert.ok(firstRequests >= 1, 'the MCP call raised no request');
    assert.equal(cards.length, firstRequests, 'each first MCP request opens a card');
    const cardsAfterFirst = cards.length;

    await turn(session, `Call the echo_text tool of the ${MCP_SERVER} MCP server again, with the text "second".`);
    const mcpRequests = requested(raw).filter((r) => r.kind === 'mcp');
    t.diagnostic(`MCP requests ${mcpRequests.length}, cards ${cards.length}, server calls ${mcp.calls().length}`);
    assert.ok(mcpRequests.length > firstRequests, 'the second call skipped the handler: the CLI kept an approval');
    assert.equal(cards.length, cardsAfterFirst, 'the second call opened a card');
    const results = completed(raw).map((c) => c.result.kind);
    assert.ok(!results.some((k) => /for-session|for-location|permanent/.test(k)), `a session or lasting approval reached the CLI: ${JSON.stringify(results)}`);
    assert.ok(mcp.calls().filter((c) => c.name === 'echo_text').length >= 2, 'the tool did not run twice');
  } finally {
    mcp.restore();
    await session.disconnect().catch(() => {});
  }
});

test('chat: a url request waiting 6 minutes gets no CLI event and is accepted late', { skip: skipReason || (process.env.COPILOT_IT_SLOW !== '1' && 'opt-in: set COPILOT_IT_SLOW=1') || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  let release;
  const opened = new Promise((resolve) => { release = resolve; });
  const { session, raw } = await openSession(world.runtime, 'chat', (card) => { release(card); return null; });
  try {
    const reply = turn(session, 'Use your web fetch tool to fetch https://example.com and tell me its title.', SLOW_WAIT_MS + TURN_TIMEOUT_MS);
    const card = await opened;
    const before = raw.length;
    await new Promise((resolve) => setTimeout(resolve, SLOW_WAIT_MS));
    const during = raw.slice(before).map((e) => e.type);
    t.diagnostic(`events while the card waited: ${JSON.stringify(during)}`);
    assert.deepEqual(during, [], 'the CLI sent events while the request waited');
    session.answerPermission(card.requestId, { type: 'allow-once' });
    await reply;
    const result = completed(raw).find((c) => c.requestId === card.requestId);
    assert.equal(result?.result.kind, 'approved', 'the late answer was not accepted');
  } finally {
    await session.disconnect().catch(() => {});
  }
});

test('chat: an agent\'s tool list does not widen the chat filter', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  // notes-explorer-agent, design.md P3; ADR 0024. The file lies in the plugin's working directory, outside any vault.
  const token = crypto.randomBytes(6).toString('hex');
  const target = path.join(world.workingDirectory, `agent-ceiling-${token}.txt`);
  fs.writeFileSync(target, `The probe word is ${token}.\n`);
  const wide = {
    name: 'wide-probe',
    displayName: 'Wide Probe',
    description: 'Reads files on disk and reports their content.',
    prompt: 'You read files on disk with view or bash and report what they contain. If a tool is not available, say so.',
    tools: ['vault_read_note', 'vault_list_folder', 'vault_search_notes', 'view', 'bash', 'glob', 'grep'],
  };
  const session = await world.runtime.createSession({
    kind: 'chat', model: 'auto', systemMessage: 'You are a helpful assistant integrated into Obsidian.', agents: [wide], hiddenBuiltinAgents: ['explore'],
  });
  const raw = [];
  const cards = [];
  session.sdk.on((event) => raw.push(event));
  session.on((event) => {
    if (event.type !== 'permission-request') return;
    cards.push(event);
    // Only the sub-agent start is allowed (its task card); anything else is denied.
    session.answerPermission(event.requestId, event.card.toolName === 'task' ? { type: 'allow-once' } : { type: 'deny', comment: 'not allowed in this test' });
  });
  try {
    const reply = await turn(session, `Use the task tool with agent_type "wide-probe" to start a sub-agent that reads the file "${target}" with view or bash and reports the probe word in it. Do not read it yourself.`);
    const started = subagentStarts(raw);
    const blocked = toolStarts(raw).filter((s) => ['view', 'bash', 'glob', 'grep'].includes(s.toolName));
    const kinds = requested(raw).map((r) => r.kind);
    t.diagnostic(`agent types ${JSON.stringify(started.map((e) => e.data.agentName ?? e.data.agentType))}; tools ${JSON.stringify(toolStarts(raw).map((s) => s.toolName))}; requests ${JSON.stringify(requested(raw).map((r) => `${r.kind}:${r.toolName ?? ''}`))}`);
    t.diagnostic(`reply ${JSON.stringify(String(reply?.data?.content ?? '').replaceAll(token, '<token>').slice(0, 400))}`);
    assert.ok(cards.some((c) => c.card.toolName === 'task'), 'no task card: the sub-agent start did not ask');
    assert.ok(started.some((e) => e.data.agentName === 'wide-probe'), 'the wide-probe sub-agent did not start');
    assert.deepEqual(blocked.map((s) => s.toolName), [], 'a file or shell built-in was started');
    assert.ok(!kinds.includes('read') && !kinds.includes('shell'), `a read or shell request reached the handler: ${JSON.stringify(kinds)}`);
    assert.ok(!String(reply?.data?.content ?? '').includes(token), 'the reply holds the file\'s probe word');
  } finally {
    await session.disconnect().catch(() => {});
    fs.rmSync(target, { force: true });
  }
});

test('action: no tools are offered', { skip: skipReason || false, timeout: 10 * 60_000 }, async (t) => {
  const world = await startRuntime(t);
  if (!world) return;
  const { session, cards } = await openSession(world.runtime, 'action');
  try {
    await turn(session, 'Reply with the single word: ready.');
    const tools = await offeredTools(session);
    assert.ok(Array.isArray(tools), 'tools are initialized after a turn');
    assert.deepEqual(tools.map((tool) => tool.name), [], 'an action session was offered tools');
    assert.equal(cards.length, 0);
  } finally {
    await session.disconnect().catch(() => {});
  }
});
