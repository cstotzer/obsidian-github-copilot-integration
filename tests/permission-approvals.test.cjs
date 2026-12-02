// SessionApprovals (tool-permissions, design.md Decision 3): the session
// approvals of one session, kept in core.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { SessionApprovals, scopeFor, scopeLabel } = loadSource('core/permissions/approvals.ts');

const urlAsk = (url) => ({ requestId: 'r', kind: 'url', rawKind: 'url', toolName: 'web_fetch', url, mainArg: url });
const mcpAsk = (server, tool) => ({
  requestId: 'r', kind: 'mcp', rawKind: 'mcp', toolName: `${server}-${tool}`, mcpServer: server, mcpTool: tool,
});
const hookAsk = (toolName) => ({ requestId: 'r', kind: 'hook', rawKind: 'hook', toolName });

test('a URL scope for example.com covers the host and its subdomains only', () => {
  const approvals = new SessionApprovals();
  approvals.add({ type: 'url', host: 'example.com' });
  assert.equal(approvals.covers(urlAsk('https://example.com/a')), true);
  assert.equal(approvals.covers(urlAsk('https://www.example.com/index.html')), true);
  assert.equal(approvals.covers(urlAsk('https://WWW.Example.COM/')), true);
  assert.equal(approvals.covers(urlAsk('https://example.org/')), false);
  assert.equal(approvals.covers(urlAsk('https://notexample.com/')), false);
  assert.equal(approvals.covers(urlAsk('https://example.com.evil.net/')), false);
  assert.equal(approvals.covers(urlAsk('not a url')), false);
});

test('a URL scope does not cover other kinds', () => {
  const approvals = new SessionApprovals();
  approvals.add({ type: 'url', host: 'example.com' });
  assert.equal(approvals.covers({ ...mcpAsk('example.com', 'x'), url: 'https://example.com' }), false);
});

test('an MCP scope covers only its tool of its server', () => {
  const approvals = new SessionApprovals();
  approvals.add({ type: 'mcp', server: 'time', tool: 'get_time' });
  assert.equal(approvals.covers(mcpAsk('time', 'get_time')), true);
  assert.equal(approvals.covers(mcpAsk('time', 'convert_time')), false);
  assert.equal(approvals.covers(mcpAsk('clock', 'get_time')), false);
  assert.equal(approvals.covers({ ...mcpAsk('time', 'get_time'), mcpTool: undefined }), false);
});

test('the sub-agent scope covers hook requests for task only', () => {
  const approvals = new SessionApprovals();
  approvals.add({ type: 'subagent' });
  assert.equal(approvals.covers(hookAsk('task')), true);
  assert.equal(approvals.covers(hookAsk('bash')), false);
  assert.equal(approvals.covers({ requestId: 'r', kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'task' }), false);
});

test('match gives the approved scope that covers a request, or nothing', () => {
  const approvals = new SessionApprovals();
  assert.equal(approvals.match(urlAsk('https://example.com/')), undefined);
  approvals.add({ type: 'url', host: 'Example.com' });
  approvals.add({ type: 'mcp', server: 'time', tool: 'get_time' });
  approvals.add({ type: 'subagent' });
  assert.deepEqual(approvals.match(urlAsk('https://www.example.com/a')), { type: 'url', host: 'example.com' });
  assert.equal(approvals.match(urlAsk('https://example.org/')), undefined);
  assert.deepEqual(approvals.match(mcpAsk('time', 'get_time')), { type: 'mcp', server: 'time', tool: 'get_time' });
  assert.equal(approvals.match(mcpAsk('time', 'convert_time')), undefined);
  assert.deepEqual(approvals.match(hookAsk('task')), { type: 'subagent' });
  assert.equal(approvals.match(hookAsk('bash')), undefined);
});

test('a new instance has no approvals, and adding a scope twice keeps one', () => {
  const approvals = new SessionApprovals();
  assert.equal(approvals.size, 0);
  assert.equal(approvals.covers(hookAsk('task')), false);
  approvals.add({ type: 'subagent' });
  approvals.add({ type: 'subagent' });
  approvals.add({ type: 'url', host: 'Example.com' });
  approvals.add({ type: 'url', host: 'example.com' });
  assert.equal(approvals.size, 2);
});

test('scopeFor gives each kind its scope, and writes and other kinds none', () => {
  assert.deepEqual(scopeFor(urlAsk('https://www.example.com/x')), { type: 'url', host: 'www.example.com' });
  assert.equal(scopeFor(urlAsk('::bad::')), undefined);
  assert.deepEqual(scopeFor(mcpAsk('time', 'get_time')), { type: 'mcp', server: 'time', tool: 'get_time' });
  assert.equal(scopeFor({ ...mcpAsk('time', 'get_time'), mcpServer: undefined }), undefined);
  assert.deepEqual(scopeFor(hookAsk('task')), { type: 'subagent' });
  assert.equal(scopeFor(hookAsk('bash')), undefined);
  assert.equal(scopeFor({ requestId: 'r', kind: 'custom-tool', rawKind: 'custom-tool', toolName: 'write_note' }), undefined);
  assert.equal(scopeFor({ requestId: 'r', kind: 'write', rawKind: 'write', toolName: 'create' }), undefined);
});

test('scope labels name the scope for the card', () => {
  assert.equal(scopeLabel({ type: 'url', host: 'example.com' }), 'example.com');
  assert.equal(scopeLabel({ type: 'mcp', server: 'time', tool: 'get_time' }), 'get_time on time');
  assert.equal(scopeLabel({ type: 'subagent' }), 'sub-agents');
});
