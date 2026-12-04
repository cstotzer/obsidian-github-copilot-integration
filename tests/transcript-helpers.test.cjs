// Transcript helpers (chat-transcript, design.md Decisions 3 and 5): tool
// summaries, folding, the reply text, ANSI removal and Markdown block splitting.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { toolSummary, shortenPath, oneLine } = loadSource('core/chat/transcript/summary.ts');
const { foldItems, worstStatus } = loadSource('core/chat/transcript/fold.ts');
const { replyText } = loadSource('core/chat/transcript/reply-text.ts');
const { stripAnsi } = loadSource('core/chat/transcript/ansi.ts');
const { splitBlocks, displayOpenBlock } = loadSource('core/chat/transcript/markdown-blocks.ts');

test('summary: the title when there is one; else the main argument per kind of tool; else the name', () => {
  assert.equal(toolSummary({ toolName: 'view', title: 'Viewing file', arguments: { path: '/a/b/c.md' } }).summary, 'Viewing file');
  assert.equal(toolSummary({ toolName: 'view', arguments: { path: '/Users/x/vault/notes/today.md' } }).summary, '…/notes/today.md');
  assert.equal(toolSummary({ toolName: 'bash', arguments: { command: 'ls -la' }, command: 'ls -la /tmp' }).summary, 'ls -la /tmp');
  assert.equal(toolSummary({ toolName: 'grep', arguments: { pattern: 'TODO', path: '.' } }).summary, 'TODO');
  assert.equal(toolSummary({ toolName: 'web_fetch', arguments: { url: 'https://example.com' } }).summary, 'https://example.com');
  assert.equal(toolSummary({ toolName: 'sql', arguments: { description: 'Track todos', query: 'INSERT …' } }).summary, 'Track todos');
  assert.equal(toolSummary({ toolName: 'custom', arguments: { count: 3, label: 'first string' } }).summary, 'first string');
  assert.equal(toolSummary({ toolName: 'noop' }).summary, 'noop');
});

test('summary: the main argument and all arguments as JSON; a long one-liner is cut at 80 characters', () => {
  const s = toolSummary({ toolName: 'view', arguments: { path: '/a/b/c.md', view_range: [1, 5] } });
  assert.equal(s.mainArg, '/a/b/c.md');
  assert.deepEqual(JSON.parse(s.argsText), { path: '/a/b/c.md', view_range: [1, 5] });
  const long = oneLine('x'.repeat(200));
  assert.equal(long.length, 80);
  assert.ok(long.endsWith('…'));
  assert.equal(oneLine('two\n  lines'), 'two lines');
});

test('paths are shortened at / and at \\ (Windows)', () => {
  assert.equal(shortenPath('C:\\Users\\me\\vault\\notes\\today.md'), '…/notes/today.md');
  assert.equal(shortenPath('/a/b/c/d.md'), '…/c/d.md');
  assert.equal(shortenPath('d.md'), 'd.md');
  assert.equal(shortenPath('c/d.md'), 'c/d.md');
});

const tool = (id, name, mcpServer, status = 'succeeded') => ({ kind: 'tool', id, name, mcpServer, status, summary: name, startedAt: 0 });

test('folding: three calls in a row of the same MCP tool fold into one with the worst status', () => {
  const segments = foldItems([tool('1', 'search', 'kb'), tool('2', 'search', 'kb', 'failed'), tool('3', 'search', 'kb')]);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].kind, 'fold');
  assert.equal(segments[0].items.length, 3);
  assert.equal(segments[0].status, 'failed');
  assert.equal(segments[0].id, 'fold:1');
});

test('folding: a call in between, another server, a built-in tool or a single call is not folded', () => {
  const kinds = (items) => foldItems(items).map((s) => s.kind).join(' ');
  assert.equal(kinds([tool('1', 'search', 'kb'), tool('2', 'view'), tool('3', 'search', 'kb')]), 'item item item');
  assert.equal(kinds([tool('1', 'search', 'kb'), tool('2', 'search', 'other')]), 'item item');
  assert.equal(kinds([tool('1', 'view'), tool('2', 'view')]), 'item item');
  assert.equal(kinds([tool('1', 'search', 'kb'), { kind: 'text', id: 't', markdown: 'x' }, tool('2', 'search', 'kb'), tool('3', 'search', 'kb')]), 'item item fold');
  assert.equal(worstStatus(['succeeded', 'denied', 'stopped']), 'denied');
  assert.equal(worstStatus(['succeeded', 'running']), 'running');
});

test('reply text: the text items joined by a blank line, without tools, notes or reasoning', () => {
  const items = [
    { kind: 'reasoning', id: 'r', text: 'thinking' },
    { kind: 'text', id: 'a', markdown: 'First.  \n' },
    tool('t', 'view'),
    { kind: 'text', id: 'b', markdown: 'Second.' },
    { kind: 'text', id: 'c', markdown: '   ' },
    { kind: 'notice', id: 'n', notice: 'cancelled', text: 'Cancelled' },
  ];
  assert.equal(replyText(items), 'First.\n\nSecond.');
  assert.equal(replyText([]), '');
});

test('ANSI colour and cursor codes are removed; plain text is unchanged', () => {
  assert.equal(stripAnsi('\u001b[1;31mred\u001b[0m and \u001b[2Kclear'), 'red and clear');
  assert.equal(stripAnsi('\u001b]0;title\u0007text'), 'text');
  assert.equal(stripAnsi('no codes [here]'), 'no codes [here]');
});

test('blocks: a blank line closes a block; the rest is the open block', () => {
  assert.deepEqual(splitBlocks('# Title\n\nFirst para\nstill first\n\nSecond'), { closed: ['# Title', 'First para\nstill first'], open: 'Second' });
  assert.deepEqual(splitBlocks('Done.\n\n'), { closed: ['Done.'], open: '' });
  assert.deepEqual(splitBlocks(''), { closed: [], open: '' });
});

test('blocks: a fenced code block keeps its blank lines; an unclosed fence stays open and is shown closed', () => {
  const closedFence = splitBlocks('Intro\n\n```js\nconst a = 1;\n\nconst b = 2;\n```\n\nAfter');
  assert.deepEqual(closedFence.closed, ['Intro', '```js\nconst a = 1;\n\nconst b = 2;\n```']);
  assert.equal(closedFence.open, 'After');

  const open = splitBlocks('Intro\n\n~~~\nline 1\n\nline 2');
  assert.deepEqual(open.closed, ['Intro']);
  assert.equal(open.open, '~~~\nline 1\n\nline 2');
  assert.equal(open.openFence, '~~~');
  assert.equal(displayOpenBlock(open), '~~~\nline 1\n\nline 2\n~~~');

  const longer = splitBlocks('````\n```\nnot closed\n````\n\nx');
  assert.deepEqual(longer.closed, ['````\n```\nnot closed\n````']);
});

test('summary: mainArgIsPath when the main argument came from a path key (note-links)', () => {
  for (const key of ['path', 'file_path', 'filePath']) {
    assert.equal(toolSummary({ toolName: 't', arguments: { [key]: 'notes/today.md' } }).mainArgIsPath, true, key);
  }
  assert.equal(toolSummary({ toolName: 'bash', arguments: { command: 'cat a/b.md' } }).mainArgIsPath, undefined);
  assert.equal(toolSummary({ toolName: 'web_fetch', arguments: { url: 'https://x/y.md' } }).mainArgIsPath, undefined);
  assert.equal(toolSummary({ toolName: 'grep', arguments: { pattern: 'x', path: 'notes' } }).mainArgIsPath, undefined, 'the main argument is the pattern');
});

test('summary: a path argument in [[…]] stays whole and still counts as a path (note-link-tools 5.2)', () => {
  const link = toolSummary({ toolName: 'vault_read_note', arguments: { path: '[[Folder/Plan]]' } });
  assert.equal(link.summary, '[[Folder/Plan]]');
  assert.equal(link.mainArg, '[[Folder/Plan]]');
  assert.equal(link.mainArgIsPath, true);
  assert.equal(toolSummary({ toolName: 'vault_read_note', arguments: { path: '[[Plan|the plan]]' } }).summary, '[[Plan|the plan]]');
  assert.equal(toolSummary({ toolName: 'vault_read_note', arguments: { path: 'A/B/Plan.md' } }).summary, '…/B/Plan.md', 'a plain path is still shortened');
});
