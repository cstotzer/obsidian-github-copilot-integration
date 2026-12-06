// The user's message rendered as Obsidian Markdown (user-message-markdown,
// design.md Decisions 2 and 5): one render, the unresolved look, and the
// plain fallback with one warn that holds no message text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { createDiv, createEl, createSpan, setIcon } = require('./helpers/fake-dom.cjs');
const { fakeTimers } = require('./helpers/fake-timers.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');

globalThis.createDiv = createDiv;
globalThis.createEl = createEl;
globalThis.createSpan = createSpan;
const { renderUserMessage } = loadSource('ui/chat/user-markdown.ts');

const VAULT = ['Plan.md'];

/** A fake renderer: records its calls and draws each [[link]] as Obsidian's a.internal-link. */
function context({ fail = false, notes = fakeNotes(VAULT) } = {}) {
  const rec = recordingLogger();
  const calls = [];
  const ctx = {
    renderMarkdown: async (md, el) => {
      calls.push(md);
      if (fail) throw new Error('render boom');
      for (const m of md.matchAll(/\[\[([^\]]+)\]\]/g)) {
        el.createEl('a', { cls: 'internal-link', text: m[1], attr: { 'data-href': m[1], href: m[1] } });
      }
    },
    setIcon,
    log: rec.logger.forSource('chat-session'),
    timers: fakeTimers(),
    now: () => 0,
    verbose: false,
  };
  if (notes) ctx.notes = notes;
  return { ctx, calls, entries: rec.entries };
}

const links = (el) => el.querySelectorAll('a.internal-link');
const linkInfo = (a) => [a.getAttribute('data-href'), a.hasClass('is-unresolved')];

test('user markdown: renders the typed text once and marks links to missing notes, logging nothing', async () => {
  const { ctx, calls, entries } = context();
  const el = createDiv();
  await renderUserMessage(el, 'See **[[Plan]]** and [[Ideas]]', ctx, 'u1');
  assert.deepEqual(calls, ['See **[[Plan]]** and [[Ideas]]']);
  assert.deepEqual(links(el).map(linkInfo), [['Plan', false], ['Ideas', true]]);
  assert.equal(el.hasClass('copilot-md-plain'), false);
  assert.equal(entries.length, 0);
});

test('user markdown: without a resolver it still renders and marks nothing', async () => {
  const { ctx, calls } = context({ notes: null });
  const el = createDiv();
  await renderUserMessage(el, 'Maybe [[Ideas]]', ctx, 'u1');
  assert.deepEqual(calls, ['Maybe [[Ideas]]']);
  assert.deepEqual(links(el).map(linkInfo), [['Ideas', false]]);
});

test('user markdown: a failed render falls back to plain text with wikilinks and one warn without the text', async () => {
  const { ctx, entries } = context({ fail: true });
  const el = createDiv();
  await renderUserMessage(el, 'secret **x** [[Plan]] and [[Ideas]]', ctx, 'u1');
  assert.ok(el.hasClass('copilot-md-plain'));
  assert.equal(el.textContent, 'secret **x** Plan and Ideas');
  assert.deepEqual(links(el).map(linkInfo), [['Plan', false], ['Ideas', true]]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'warn');
  assert.equal(entries[0].source, 'chat-session');
  assert.match(entries[0].text, /^User message could not be rendered as Markdown, showing plain text/);
  assert.match(entries[0].text, /"message":"u1"/);
  assert.match(entries[0].text, /render boom/);
  assert.doesNotMatch(entries[0].text, /secret/);
});

// ── note-link-input-pills 4.5: the sent message looks as the input did (Decision 14) ──

const SCOPED = ['Projects/Plan.md', 'Private/Plan.md'];
const projectsOnly = (path) => path.startsWith('Projects/');

test('user markdown: a note outside the allowed folders looks unresolved, in range it does not', async () => {
  const el = createDiv();
  const { ctx, entries } = context({ notes: fakeNotes(SCOPED, { inScope: projectsOnly }) });
  await renderUserMessage(el, 'Read [[Private/Plan|Plan]] and [[Projects/Plan]]', ctx, 'u1');
  const [outside, inside] = el.querySelectorAll('a.internal-link');
  assert.equal(outside.hasClass('is-unresolved'), true);
  assert.equal(inside.hasClass('is-unresolved'), false);
  assert.equal(entries.length, 0);
});

test('user markdown: the plain fallback gives the same look', async () => {
  const el = createDiv();
  const { ctx } = context({ fail: true, notes: fakeNotes(SCOPED, { inScope: projectsOnly }) });
  await renderUserMessage(el, 'Read [[Private/Plan|Plan]]', ctx, 'u1');
  assert.equal(el.querySelector('a.internal-link').hasClass('is-unresolved'), true);
});
