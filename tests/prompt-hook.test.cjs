// The prompt hook (note-link-guidance, ADR 0034; turn-review task 1.1): the link
// reminder reaches the model through additionalContext for a root prompt only,
// and nothing here throws into the turn.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { createLinkReminderHook } = loadSource('adapters/sdk/prompt-hook.ts', {
  '@microsoft/copilot-sdk': {},
});

function log() {
  const lines = [];
  const add = (level) => (...args) => lines.push({ level, args });
  return { lines, debug: add('debug'), info: add('info'), warn: add('warn'), error: add('error') };
}

test('a root prompt gets the reminder as additional context', () => {
  const l = log();
  const hook = createLinkReminderHook('Use full links.', l);
  assert.deepEqual(hook({ sessionId: 's1' }, { sessionId: 's1' }), { additionalContext: 'Use full links.' });
  assert.equal(l.lines.length, 1);
  assert.equal(l.lines[0].level, 'debug');
});

test('a sub-agent prompt gets nothing', () => {
  const hook = createLinkReminderHook('Use full links.', log());
  assert.equal(hook({ sessionId: 's1', agentId: 'a1' }, { sessionId: 's1' }), undefined);
});

test('a throwing log or a missing input ends in no context and no throw', () => {
  const throwing = { debug() { throw new Error('log'); }, warn() { throw new Error('log'); } };
  const hook = createLinkReminderHook('Use full links.', throwing);
  assert.equal(hook({ sessionId: 's1' }, { sessionId: 's1' }), undefined);
  assert.doesNotThrow(() => createLinkReminderHook('x', log())(undefined, undefined));
});
