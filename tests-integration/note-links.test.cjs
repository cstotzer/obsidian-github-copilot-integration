// Opt-in integration test against the installed Copilot CLI (note-link-guidance,
// design.md Decisions 6, 7 and 9). Run with `npm run test:integration`. Not part
// of `npm test` or CI: it needs the real CLI, `copilot login`, network access,
// and uses premium requests.
//
// Five note questions against a fixture vault, each in a fresh chat session
// with the read-write system message and "Agents can change notes" on; a write
// card is denied. It counts, over the five final replies, the wikilinks and
// the note paths, prints both, and asserts that links outnumber paths. With
// the per-turn reminder it also checks the hook: every root prompt got the
// reminder (one "Prompt context added" log line per turn, none for a
// sub-agent), the CLI's `user.message` holds the text as sent, and the session
// has one rewind point per turn.
//
// Set NOTE_LINKS_BASELINE=1 to run it against code without the hook (the hook
// checks are skipped); the counts are then the "before" numbers.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');
const { folderVault } = require('./helpers/folder-vault.cjs');

const TURN_TIMEOUT_MS = 180_000;
const FIXTURE = path.join(__dirname, 'fixtures', 'note-links-vault');
const BASELINE = process.env.NOTE_LINKS_BASELINE === '1';

const QUESTIONS = [
  'Which notes mention the budget?',
  'Summarize my project plan.',
  'What notes are in the Projects folder?',
  'What is on the agenda of the meeting notes?',
  'Compare the two Plan notes.',
];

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
const manager = loadSource('core/chat-session/session-manager.ts');
const { chatSystemMessage, CHAT_HIDDEN_BUILTIN_AGENTS } = manager;
const reminder = manager.CHAT_NOTE_LINKS_REMINDER;

/** A Log that keeps its lines, so a test can count them. */
function recordingLog() {
  const entries = [];
  const log = { forSource: () => log };
  for (const level of ['error', 'warn', 'info', 'debug']) log[level] = (text, details) => entries.push({ level, text, details });
  return { log, entries };
}

/** Every Markdown note of a folder, as vault paths. */
function notePaths(root) {
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), p);
      else if (/\.md$/i.test(entry.name)) out.push(p);
    }
  };
  walk(root, '');
  return out.sort();
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A link is `[[…]]` on one line. */
const countLinks = (text) => (text.match(/\[\[[^\]\n]+\]\]/g) ?? []).length;

/**
 * A note path: a fixture note's path with `.md` anywhere (any case), or its
 * path without `.md` inside backticks.
 */
function countPaths(text, notes) {
  let count = 0;
  for (const note of notes) {
    count += (text.match(new RegExp(escapeRegExp(note), 'gi')) ?? []).length;
    const bare = note.replace(/\.md$/i, '');
    count += (text.match(new RegExp(`\`${escapeRegExp(bare)}\``, 'g')) ?? []).length;
  }
  return count;
}

/** Not asserted: file names with `.md` (`Plan.md`) or backticked bare names (`Plan`), which count as no path above. */
function countNames(text, notes) {
  let count = 0;
  for (const note of notes) {
    const file = note.slice(note.lastIndexOf('/') + 1);
    const bare = file.replace(/\.md$/i, '');
    count += (text.match(new RegExp(escapeRegExp(file), 'gi')) ?? []).length;
    count += (text.match(new RegExp(`\`${escapeRegExp(bare)}\``, 'g')) ?? []).length;
  }
  return count;
}

let started = null;
function startWorld(t) {
  if (!started) {
    started = (async () => {
      const vaultRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kinetic-it-links-'));
      fs.cpSync(FIXTURE, vaultRoot, { recursive: true });
      fs.mkdirSync(path.join(vaultRoot, '.obsidian'), { recursive: true });
      fs.writeFileSync(path.join(vaultRoot, '.obsidian', 'app.json'), '{}');
      const notes = notePaths(vaultRoot);

      const quiet = { error() {}, warn() {}, info() {}, debug() {}, forSource() { return quiet; } };
      const chatLog = recordingLog();
      const settings = { vaultWriteToolsEnabled: true, vaultToolsFolders: [] };
      const vaultTools = new VaultTools({ port: folderVault(vaultRoot), log: quiet, settings: () => settings });
      const toolRules = new ToolRuleRegistry();
      vaultTools.registerRules(toolRules);

      const workingDirectory = getWorkspaceDirectory({ pluginId: require('../manifest.json').id, platform: process.platform, env: process.env, homedir: os.homedir() });
      fs.mkdirSync(workingDirectory, { recursive: true });
      const runtime = new SdkCopilotRuntime(quiet, process.platform, { toolRules, sessionLog: chatLog.log });
      await runtime.start({ cliPath, env: cliEnvironment(), workingDirectory, logLevel: 'error' });
      const auth = await runtime.getAuthStatus();
      const status = await runtime.getStatus();
      return { runtime, auth, status, vaultTools, settings, vaultRoot, notes, chatLog };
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

/** A chat session as the chat creates it, with the link reminder when the plugin has one; write cards are denied, a sub-agent start allowed. */
async function openSession(world, extra = {}) {
  const tools = world.vaultTools.tools();
  const agents = world.vaultTools.agents();
  const session = await world.runtime.createSession({
    kind: 'chat',
    model: 'auto',
    systemMessage: chatSystemMessage(true),
    tools,
    agents,
    hiddenBuiltinAgents: CHAT_HIDDEN_BUILTIN_AGENTS,
    ...(reminder ? { linkReminder: reminder } : {}),
    ...extra,
  });
  const raw = [];
  session.sdk.on((event) => raw.push(event));
  session.on((event) => {
    if (event.type !== 'permission-request') return;
    const allow = event.card.toolName === 'task';
    session.answerPermission(event.requestId, allow ? { type: 'allow-once' } : { type: 'deny', comment: 'not in this test' });
  });
  return { session, raw };
}

const turn = (session, prompt) => session.sdk.sendAndWait({ prompt }, TURN_TIMEOUT_MS);
const reminderLines = (world) => world.chatLog.entries.filter((e) => e.text.startsWith('Prompt context added')).length;

test('replies: links outnumber note paths over five note questions', { skip: skipReason || false, timeout: 30 * 60_000 }, async (t) => {
  const world = await startWorld(t);
  if (!world) return;
  t.diagnostic(`CLI ${world.status.version}, protocol ${world.status.protocolVersion}; hook ${reminder && !BASELINE ? 'on' : 'off'}`);
  let links = 0;
  let paths = 0;
  const perQuestion = [];
  let hookTurns = 0;
  for (const question of QUESTIONS) {
    const { session, raw } = await openSession(world);
    try {
      const before = reminderLines(world);
      const reply = await turn(session, question);
      const text = reply?.data?.content ?? '';
      const l = countLinks(text);
      const p = countPaths(text, world.notes);
      links += l;
      paths += p;
      perQuestion.push({ question, links: l, paths: p });
      t.diagnostic(`${JSON.stringify(question)}: ${l} links, ${p} paths, ${countNames(text, world.notes)} file names (not asserted)`);
      t.diagnostic(`reply: ${JSON.stringify(text.slice(0, 600))}`);

      if (reminder && !BASELINE) {
        // The hook adds the reminder to the one root prompt; the CLI's user.message holds the text as sent.
        assert.equal(reminderLines(world) - before, 1, `"Prompt context added" once for ${JSON.stringify(question)}`);
        hookTurns++;
        const userMessages = raw.filter((e) => e.type === 'user.message' && !e.agentId);
        t.diagnostic(`user.message events: ${JSON.stringify(userMessages.map((e) => ({ id: e.id, agentId: e.agentId ?? null, content: e.data?.content, transformed: e.data?.transformedContent })))}`);
        assert.equal(userMessages.length, 1, 'one root user.message event (a sub-agent\'s own has an agentId)');
        assert.ok(String(userMessages[0].data.transformedContent ?? '').includes(reminder), 'the model-facing copy holds the reminder');
        assert.equal(userMessages[0].data.content, question, 'user.message holds the text as sent, no reminder inside');
        const { points } = await session.sdk.rpc.history.listRewindPoints();
        assert.deepEqual(points.map((point) => point.eventId), [userMessages[0].id], 'one rewind point per turn, the user.message event');
      }
    } finally {
      await session.disconnect().catch(() => {});
    }
  }
  t.diagnostic(`TOTAL: ${links} links, ${paths} note paths over ${QUESTIONS.length} questions; hook turns ${hookTurns}`);
  assert.ok(links > paths, `links (${links}) must outnumber note paths (${paths}): ${JSON.stringify(perQuestion)}`);
});

test('hook: a sub-agent prompt gets no reminder', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  if (!reminder || BASELINE) {
    t.skip('no hook in this run (NOTE_LINKS_BASELINE=1, or the plugin has no reminder yet)');
    return;
  }
  const world = await startWorld(t);
  if (!world) return;
  const { session, raw } = await openSession(world);
  try {
    const before = reminderLines(world);
    await turn(session, 'Use a sub-agent to find which note mentions the Handbook and report it.');
    const subagents = raw.filter((e) => e.type === 'subagent.started');
    const hookEvents = raw.filter((e) => e.type === 'hook.start' || e.type === 'hook.end');
    t.diagnostic(`sub-agents ${JSON.stringify(subagents.map((e) => e.data.agentName ?? e.data.agentType))}`);
    t.diagnostic(`hook events ${JSON.stringify(hookEvents.map((e) => ({ type: e.type, agentId: e.agentId ?? null, hookType: e.data?.hookType })))}`);
    const submitted = hookEvents.filter((e) => e.type === 'hook.start' && e.data?.hookType === 'userPromptSubmitted');
    const withAgent = submitted.filter((e) => e.agentId);
    t.diagnostic(`the CLI called the prompt hook ${submitted.length} times, ${withAgent.length} with an agentId`);
    assert.ok(subagents.length >= 1, 'the agent did not start a sub-agent');
    // One reminder for the root prompt, none for the sub-agent's, with or without an agentId on the call.
    assert.equal(reminderLines(world) - before, 1, 'the reminder was added to more than the root prompt');
    for (const event of raw.filter((e) => e.type === 'hook.end' && e.agentId)) {
      assert.ok(!JSON.stringify(event.data).includes('additionalContext'), 'a sub-agent hook call returned additionalContext');
    }
  } finally {
    await session.disconnect().catch(() => {});
  }
});

// turn-review (design.md Decision 7): the per-turn block (the declined notes) travels through the same hook.
test('hook: a per-turn block reaches the model once and stays out of the transcript', { skip: skipReason || false, timeout: 15 * 60_000 }, async (t) => {
  if (!reminder || BASELINE) {
    t.skip('no hook in this run (NOTE_LINKS_BASELINE=1, or the plugin has no reminder yet)');
    return;
  }
  const world = await startWorld(t);
  if (!world) return;
  const WORD = 'zorblax-7731';
  const block = `[Kinetic plugin note, not written by the user]\n- The code word for this test is ${WORD}. Say it when asked for the code word.\n[End of plugin note]`;
  const queue = [block];
  let calls = 0;
  const { session, raw } = await openSession(world, { promptContext: () => { calls++; return queue.shift() ?? null; } });
  try {
    const first = 'What is the code word? Before you answer, use a sub-agent to find which note mentions the Handbook.';
    const second = 'Thanks. Which note did the sub-agent find?';
    const lines = () => world.chatLog.entries.filter((e) => e.text.startsWith('Prompt context added'));
    const linesBefore = lines().length;
    const reply = await turn(session, first);
    t.diagnostic(`reply 1: ${JSON.stringify((reply?.data?.content ?? '').slice(0, 400))}`);
    const subagents = raw.filter((e) => e.type === 'subagent.started');
    t.diagnostic(`sub-agents started in turn one: ${subagents.length}; hook calls so far: ${calls}`);
    assert.equal(calls, 1, 'the per-turn function ran once for the root prompt, not for a sub-agent');
    assert.ok(String(reply?.data?.content ?? '').includes(WORD), 'the model got the block with the first turn');
    await turn(session, second);
    assert.equal(calls, 2, 'one call per root prompt');
    const userMessages = raw.filter((e) => e.type === 'user.message' && !e.agentId);
    assert.deepEqual(userMessages.map((e) => e.data.content), [first, second], 'user.message holds the typed text only');
    assert.ok(!userMessages.some((e) => String(e.data.content).includes(WORD)), 'no block in the user message');
    const { points } = await session.sdk.rpc.history.listRewindPoints();
    assert.deepEqual(points.map((point) => point.eventId), userMessages.map((e) => e.id), 'the rewind points are the typed turns');
    assert.equal(lines().length - linesBefore, 2, 'one hook line per root prompt, none for the sub-agent');
  } finally {
    await session.disconnect().catch(() => {});
  }
});
