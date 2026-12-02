#!/usr/bin/env node
// A minimal stdio MCP server for the opt-in integration tests (tool-permissions
// task 1.4). No dependencies: newline-delimited JSON-RPC 2.0 on stdin/stdout.
// Two tools: `clock_now` (marked readOnlyHint) and `echo_text`.
// Each call is appended to the file named by MCP_TEST_CALL_LOG, if set, so a
// test can tell whether a tool really ran.

const fs = require('node:fs');
const readline = require('node:readline');

const TOOLS = [
  {
    name: 'clock_now',
    title: 'clock_now',
    description: 'Returns the current time as an ISO 8601 string.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'echo_text',
    title: 'echo_text',
    description: 'Returns the given text unchanged.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function logCall(name, args) {
  const file = process.env.MCP_TEST_CALL_LOG;
  if (file) fs.appendFileSync(file, `${JSON.stringify({ name, args, at: new Date().toISOString() })}\n`);
}

function handle(request) {
  const { id, method, params } = request;
  if (id === undefined) return; // a notification
  switch (method) {
    case 'initialize':
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'copilot-agents-test-server', version: '1.0.0' },
        },
      });
      return;
    case 'ping':
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    case 'tools/list':
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    case 'tools/call': {
      const name = params?.name;
      const args = params?.arguments ?? {};
      logCall(name, args);
      if (name === 'clock_now') {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: new Date().toISOString() }] } });
      } else if (name === 'echo_text') {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(args.text ?? '') }] } });
      } else {
        send({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${name}` } });
      }
      return;
    }
    default:
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  try {
    handle(JSON.parse(line));
  } catch {
    // Ignore lines that are not JSON.
  }
});
