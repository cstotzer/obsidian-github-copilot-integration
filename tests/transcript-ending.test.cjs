// The ending model (tool-block-outcomes design.md, Decisions 2, 3 and 5; ADR 0023):
// status per ending, the card's endings, the CLI fallback, the short reason.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const E = loadSource('core/chat/transcript/ending.ts');

test('statusFor: each ending maps to one of the five statuses', () => {
  assert.deepEqual(
    E.TOOL_ENDINGS.map((e) => [e, E.statusFor(e)]),
    [
      ['succeeded', 'succeeded'],
      ['failed', 'failed'],
      ['refused', 'failed'],
      ['denied-user', 'denied'],
      ['denied-policy', 'denied'],
      ['cancelled', 'stopped'],
    ],
  );
});

test('endingFromCard: every card state', () => {
  assert.equal(E.endingFromCard('allowed-once'), null);
  assert.equal(E.endingFromCard('allowed-session'), null);
  assert.equal(E.endingFromCard('allowed-by-session'), null);
  assert.deepEqual(E.endingFromCard('denied-user', 'keep it'), { ending: 'denied-user', reason: 'denied by you', detail: 'keep it' });
  assert.deepEqual(E.endingFromCard('denied-user'), { ending: 'denied-user', reason: 'denied by you', detail: 'No comment.' });
  assert.deepEqual(E.endingFromCard('denied-user', '   '), { ending: 'denied-user', reason: 'denied by you', detail: 'No comment.' });
  assert.deepEqual(E.endingFromCard('denied-stopped'), { ending: 'cancelled', reason: 'cancelled: turn stopped', detail: 'The turn was stopped before you answered.' });
  assert.deepEqual(E.endingFromCard('denied-closed'), { ending: 'cancelled', reason: 'cancelled: chat closed', detail: 'The chat was closed.' });
  assert.deepEqual(E.endingFromCard('denied-left'), { ending: 'cancelled', reason: 'cancelled: conversation switched', detail: 'You started another conversation.' });
  const error = E.endingFromCard('denied-error');
  assert.equal(error.ending, 'failed');
  assert.equal(error.reason, 'card could not be shown');
});

test('endingFromComplete: success, a failure code (first line), and denied (failed, flagged unknown)', () => {
  assert.deepEqual(E.endingFromComplete({ success: true }), { info: { ending: 'succeeded', reason: '' }, unknown: false });
  const failed = E.endingFromComplete({ success: false, errorCode: 'failure', errorMessage: 'MCP error -32000: connection reset\n  at stack line' });
  assert.deepEqual(failed, {
    info: { ending: 'failed', reason: 'MCP error -32000: connection reset', detail: 'MCP error -32000: connection reset\n  at stack line' },
    unknown: false,
  });
  assert.deepEqual(E.endingFromComplete({ success: false }), { info: { ending: 'failed', reason: 'failed' }, unknown: false });
  const denied = E.endingFromComplete({ success: false, errorCode: 'denied', errorMessage: 'The user rejected this tool call.' });
  assert.equal(denied.unknown, true);
  assert.equal(denied.info.ending, 'failed');
  assert.equal(denied.info.reason, 'ended without a known reason');
  assert.equal(denied.info.detail, 'The user rejected this tool call.');
});

test('shortReason: the first non-empty line, cut to 80 characters', () => {
  const long = `\n  ${'x'.repeat(120)}\nsecond line`;
  const short = E.shortReason(long);
  assert.equal(short.length, 80);
  assert.ok(short.endsWith('…'));
  assert.ok(!short.includes('second'));
  assert.equal(E.shortReason('one\ntwo'), 'one');
  assert.equal(E.SHORT_REASON_MAX, 80);
});

test('endingFromRule: policy denials and a refusal with the prefix added once', () => {
  assert.deepEqual(E.endingFromRule('excluded', 'fb'), { ending: 'denied-policy', reason: 'not allowed: excluded tool', detail: 'fb' });
  assert.equal(E.endingFromRule('unknown', 'fb').reason, 'not allowed: unknown request');
  assert.equal(E.endingFromRule('action-session', 'fb').reason, 'not allowed: editor action');
  assert.deepEqual(E.endingFromRule('refused', 'Not a user decision: …', 'old text found 2 times'), { ending: 'refused', reason: 'refused: old text found 2 times', detail: 'Not a user decision: …' });
  assert.equal(E.endingFromRule('refused', 'x', 'refused: config').reason, 'refused: config');
});

test('endingFromDenyOpen: the three cancel reasons and a render failure', () => {
  assert.equal(E.endingFromDenyOpen('cancelled').reason, 'cancelled: turn stopped');
  assert.equal(E.endingFromDenyOpen('turn-ended').reason, 'cancelled: turn stopped');
  assert.equal(E.endingFromDenyOpen('closed').reason, 'cancelled: chat closed');
  assert.equal(E.endingFromDenyOpen('left').reason, 'cancelled: conversation switched');
  assert.equal(E.endingFromDenyOpen('render-failed').ending, 'failed');
});

test('endingFromToolResult: refused, failed, failed inside the plugin, success', () => {
  assert.deepEqual(E.endingFromToolResult({ ok: false, forModel: 'Not a user decision: …', reason: 'refused: config', refused: true }), {
    info: { ending: 'refused', reason: 'refused: config', detail: 'Not a user decision: …' }, reasonCode: 'refused',
  });
  assert.deepEqual(E.endingFromToolResult({ ok: false, forModel: 'Note not found: X.md.', reason: 'not found' }), {
    info: { ending: 'failed', reason: 'not found', detail: 'Note not found: X.md.' }, reasonCode: 'tool-failed',
  });
  assert.equal(E.endingFromToolResult({ ok: false, forModel: 'x', reason: 'failed inside the plugin' }).reasonCode, 'plugin-error');
  assert.equal(E.endingFromToolResult({ ok: true, text: 'ok' }), null);
});

test('endingFromSubagentEnd: completed, failed (first line), cancelled', () => {
  assert.deepEqual(E.endingFromSubagentEnd('completed'), { ending: 'succeeded', reason: '' });
  assert.deepEqual(E.endingFromSubagentEnd('failed', 'boom\nstack'), { ending: 'failed', reason: 'boom', detail: 'boom\nstack' });
  assert.deepEqual(E.endingFromSubagentEnd('cancelled'), { ending: 'cancelled', reason: 'cancelled: sub-agent stopped', detail: 'The sub-agent was stopped.' });
});

test('detailLabel and cardLineLabel', () => {
  assert.deepEqual(E.TOOL_ENDINGS.map(E.detailLabel), [null, 'ERROR', 'REFUSED', 'DENIED', 'DENIED', 'CANCELLED']);
  assert.equal(E.cardLineLabel('denied-stopped'), 'Cancelled');
  assert.equal(E.cardLineLabel('denied-error'), 'Failed');
  assert.equal(E.cardLineLabel('denied-user'), 'Denied by you');
  assert.equal(E.cardLineLabel('something-new'), null);
});
