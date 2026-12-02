// Opt-in integration test against the installed Copilot CLI (message-edit,
// ADR 0028). Run with `npm run test:integration`. Not part of `npm test` or
// CI: it needs the real CLI, `copilot login`, network access, and uses premium requests.
//
// It starts the plugin's own SdkCopilotRuntime and checks what editing a message
// relies on: the `user-turn` event id of each turn is a point of
// `history.listRewindPoints()`; `rewindTo` (history.rewind in conversation
// mode) at turn 2 of 3 drops turns 2 and 3, so the next turn does not know
// turn 2; the cut holds after a new CLI process and a resume; and a rewind
// while a turn runs answers `session-busy`.
//
// Re-run after every CLI or SDK update (AGENTS.md).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { loadSource } = require('../tests/helpers/load-source.cjs');

const TURN_TIMEOUT_MS = 180_000;
const WORD = 'Heron';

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
const { chatSystemMessage } = loadSource('core/chat-session/session-manager.ts');
const quietLog = { error() {}, warn() {}, info() {}, debug() {}, forSource() { return quietLog; } };

async function startRuntime() {
  const workingDirectory = getWorkspaceDirectory({ platform: process.platform, env: process.env, homedir: os.homedir() });
  fs.mkdirSync(workingDirectory, { recursive: true });
  const runtime = new SdkCopilotRuntime(quietLog, process.platform);
  await runtime.start({ cliPath, env: cliEnvironment(), workingDirectory, logLevel: 'error' });
  return runtime;
}

const chatOptions = (model) => ({ kind: 'chat', model, systemMessage: chatSystemMessage(false), tools: [], agents: [], hiddenBuiltinAgents: ['explore'] });

/** One turn; returns the reply text and the `user-turn` events (the plugin's mapping of the CLI's user.message). */
async function turn(session, prompt) {
  const userTurns = [];
  const off = session.on((event) => { if (event.type === 'user-turn') userTurns.push(event); });
  try {
    const reply = await session.sdk.sendAndWait({ prompt }, TURN_TIMEOUT_MS);
    return { text: String(reply?.data?.content ?? ''), userTurns };
  } finally {
    off();
  }
}

test('message-edit: rewinding a chat session against the installed CLI', { skip: skipReason || false, timeout: 20 * 60_000 }, async (t) => {
  const runtime = await startRuntime();
  t.after(() => runtime.stop().catch(() => {}));
  const auth = await runtime.getAuthStatus();
  if (!auth.signedIn) {
    t.skip('Copilot CLI is not signed in (run copilot login)');
    return;
  }
  const status = await runtime.getStatus();
  t.diagnostic(`CLI ${status.version}, protocol ${status.protocolVersion}`);

  const session = await runtime.createSession(chatOptions('auto'));
  const sessionId = session.id;
  const t1 = await turn(session, 'Remember the number 7. Reply with only: OK');
  const t2 = await turn(session, `Remember the word ${WORD}. Reply with only: OK`);
  const t3 = await turn(session, 'Remember the colour teal. Reply with only: OK');

  await t.test('each turn reports one user-turn whose event id is a rewind point of the session', async () => {
    const ids = [t1, t2, t3].map((r) => {
      assert.equal(r.userTurns.length, 1, 'one user-turn for the main agent per turn');
      assert.equal(r.userTurns[0].sessionId, sessionId);
      return r.userTurns[0].eventId;
    });
    const points = await session.sdk.rpc.history.listRewindPoints();
    const listed = JSON.stringify(points);
    for (const id of ids) assert.ok(listed.includes(id), `rewind point ${id} is listed: ${listed.slice(0, 300)}`);
  });

  await t.test('a rewind while a turn runs answers session-busy and changes nothing', async () => {
    const running = session.sdk.sendAndWait({ prompt: 'Count slowly from 1 to 30, one number per line.' }, TURN_TIMEOUT_MS);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const answer = await session.rewindTo(t2.userTurns[0].eventId);
      assert.equal(answer.outcome, 'session-busy');
    } finally {
      await running.catch(() => {});
    }
  });

  await t.test('rewindTo at turn 2 of 3 succeeds and the next turn does not know turn 2', async () => {
    const answer = await session.rewindTo(t2.userTurns[0].eventId);
    t.diagnostic(`rewind: ${JSON.stringify(answer)}`);
    assert.equal(answer.outcome, 'success');
    assert.ok((answer.eventsRemoved ?? 0) > 0);
    const asked = await turn(session, 'Which word did I ask you to remember, if any? Reply with only the word, or NONE.');
    t.diagnostic(`after the cut: ${JSON.stringify(asked.text)}`);
    assert.doesNotMatch(asked.text, new RegExp(WORD, 'i'));
    const number = await turn(session, 'Which number did I ask you to remember? Reply with only the number.');
    assert.match(number.text, /7/, 'turn 1 is still known');
  });

  await t.test('the cut holds after a new CLI process and a resume', async () => {
    await session.disconnect();
    await runtime.stop();
    const second = await startRuntime();
    t.after(() => second.stop().catch(() => {}));
    const resumed = await second.resumeSession(sessionId, chatOptions('auto'));
    try {
      const { text } = await turn(resumed, 'Which colour did I ask you to remember, if any? Reply with only the colour, or NONE.');
      t.diagnostic(`after resume: ${JSON.stringify(text)}`);
      assert.doesNotMatch(text, /teal/i, 'turn 3 stays cut');
    } finally {
      await resumed.disconnect().catch(() => {});
    }
  });
});
