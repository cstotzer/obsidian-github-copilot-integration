// The prompt context hook (note-link-guidance, ADR 0034; turn-review tasks 1.1 and 3.2): the link reminder
// and a per-turn block reach the model through additionalContext for a root prompt only, and nothing here
// throws into the turn.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { createPromptContextHook } = loadSource('adapters/sdk/prompt-hook.ts', {
  '@microsoft/copilot-sdk': {},
});

function log() {
  const lines = [];
  const add = (level) => (...args) => lines.push({ level, args });
  return { lines, debug: add('debug'), info: add('info'), warn: add('warn'), error: add('error') };
}
const ROOT = [{ sessionId: 's1' }, { sessionId: 's1' }];

test('a root prompt gets the reminder as additional context', () => {
  const l = log();
  const hook = createPromptContextHook({ reminder: 'Use full links.' }, l);
  assert.deepEqual(hook(...ROOT), { additionalContext: 'Use full links.' });
  assert.equal(l.lines.length, 1);
  assert.equal(l.lines[0].level, 'debug');
  assert.equal(l.lines[0].args[0], 'Prompt context added');
  assert.deepEqual(l.lines[0].args[1], { session: 's1', reminder: true, perTurnLength: 0 });
});

test('the reminder and the per-turn block come together; only the block works without a reminder', () => {
  const both = createPromptContextHook({ reminder: 'R', perTurn: () => 'BLOCK' }, log());
  assert.deepEqual(both(...ROOT), { additionalContext: 'R\n\nBLOCK' });
  const blockOnly = createPromptContextHook({ perTurn: () => 'BLOCK' }, log());
  assert.deepEqual(blockOnly(...ROOT), { additionalContext: 'BLOCK' });
});

test('nothing to add: no context and no log line', () => {
  const l = log();
  const hook = createPromptContextHook({ reminder: '', perTurn: () => null }, l);
  assert.equal(hook(...ROOT), undefined);
  assert.equal(l.lines.length, 0);
});

test('a sub-agent prompt gets nothing and does not take the per-turn block', () => {
  let calls = 0;
  const hook = createPromptContextHook({ reminder: 'R', perTurn: () => { calls++; return 'BLOCK'; } }, log());
  assert.equal(hook({ sessionId: 's1', agentId: 'a1' }, { sessionId: 's1' }), undefined);
  assert.equal(calls, 0);
  assert.deepEqual(hook(...ROOT), { additionalContext: 'R\n\nBLOCK' });
  assert.equal(calls, 1);
});

test('a throwing log, per-turn function or input ends in no context and no throw', () => {
  const throwing = { debug() { throw new Error('log'); }, warn() { throw new Error('log'); } };
  assert.equal(createPromptContextHook({ reminder: 'R' }, throwing)(...ROOT), undefined);
  const l = log();
  assert.equal(createPromptContextHook({ perTurn: () => { throw new Error('boom'); } }, l)(...ROOT), undefined);
  assert.equal(l.lines[0].level, 'warn');
  assert.equal(l.lines[0].args[0], 'Prompt context not added');
  assert.doesNotThrow(() => createPromptContextHook({ reminder: 'x' }, log())(undefined, undefined));
});

test('the log holds the session and lengths, never the context text', () => {
  const l = log();
  createPromptContextHook({ reminder: 'secret reminder', perTurn: () => 'secret block' }, l)(...ROOT);
  assert.ok(!JSON.stringify(l.lines).includes('secret'));
  assert.equal(l.lines[0].args[1].perTurnLength, 'secret block'.length);
});
