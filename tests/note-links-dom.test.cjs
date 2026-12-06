// The unresolved look in a rendered reply (note-links, design.md Decision 3)
// on the fake DOM: the input is built as Obsidian's MarkdownRenderer renders
// it (design.md, finding 1); links whose note does not exist get is-unresolved.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { FakeElement, createDiv, createEl, createSpan } = require('./helpers/fake-dom.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');
const { recordingLogger } = require('./helpers/recording-log.cjs');

globalThis.createDiv = createDiv;
globalThis.createEl = createEl;
globalThis.createSpan = createSpan;
const { markUnresolved, noteLookupOf, linkLooksUnresolved } = loadSource('ui/chat/note-links.ts');

function context(notes = fakeNotes(['Plan.md', 'Projects/Plan.md', 'Folder/My Note.md'])) {
  const rec = recordingLogger();
  return { ctx: { notes, log: rec.logger.forSource('chat-session') }, entries: rec.entries };
}

/** A paragraph as MarkdownRenderer renders it. */
function rendered(build) {
  const root = new FakeElement('div');
  build(root.createEl('p'));
  return root;
}
const internal = (p, href, text) => p.createEl('a', { cls: 'internal-link', text, attr: { 'data-href': href, href, target: '_blank', rel: 'noopener nofollow' } });
const unresolved = (el) => el.querySelectorAll('a.internal-link').filter((a) => a.hasClass('is-unresolved')).map((a) => a.textContent);

test('markUnresolved: a resolving link stays as is; a missing one gets is-unresolved', () => {
  const el = rendered((p) => { internal(p, 'Plan#Agenda', 'Plan > Agenda'); p.appendText(' and '); internal(p, 'Ideas', 'my ideas'); });
  const { ctx } = context();
  markUnresolved(el, ctx, 'r1');
  const [plan, ideas] = el.querySelectorAll('a.internal-link');
  assert.deepEqual([plan.getAttribute('data-href'), plan.textContent, plan.hasClass('is-unresolved')], ['Plan#Agenda', 'Plan > Agenda', false]);
  assert.deepEqual([ideas.getAttribute('data-href'), ideas.textContent, ideas.hasClass('is-unresolved')], ['Ideas', 'my ideas', true]);
});

test('markUnresolved: a decoded Markdown link (data-href "Folder/My Note.md") resolves', () => {
  const el = rendered((p) => internal(p, 'Folder/My Note.md', 'x'));
  markUnresolved(el, context().ctx, 'r1');
  assert.deepEqual(unresolved(el), []);
});

test('markUnresolved: without data-href the href is used', () => {
  const el = rendered((p) => p.createEl('a', { cls: 'internal-link', text: 'gone', attr: { href: 'Gone' } }));
  markUnresolved(el, context().ctx, 'r1');
  assert.deepEqual(unresolved(el), ['gone']);
});

test('markUnresolved: a link marked earlier whose note now exists loses the class', () => {
  const notes = fakeNotes(['Plan.md']);
  const el = rendered((p) => internal(p, 'Ideas', 'Ideas'));
  markUnresolved(el, context(notes).ctx, 'r1');
  assert.deepEqual(unresolved(el), ['Ideas']);
  notes.files.add('Ideas.md');
  markUnresolved(el, context(notes).ctx, 'r1');
  assert.deepEqual(unresolved(el), []);
});

test('markUnresolved: external links and embeds are untouched', () => {
  const el = rendered((p) => {
    p.createEl('a', { cls: 'external-link', text: 'web', attr: { href: 'https://obsidian.md' } });
    internal(p, 'obsidian://open?vault=x', 'uri');
    const embed = p.createSpan({ cls: 'internal-embed file-embed mod-empty', text: '“Gone” is not created', attr: { src: 'Gone', alt: 'Gone' } });
    const inEmbed = embed.createEl('a', { cls: 'internal-link', text: 'inner', attr: { 'data-href': 'Inner', href: 'Inner' } });
    inEmbed.addClass('marker');
  });
  markUnresolved(el, context().ctx, 'r1');
  assert.equal(el.querySelector('a.external-link').hasClass('is-unresolved'), false);
  assert.deepEqual(unresolved(el), []);
  const embed = el.querySelector('.internal-embed');
  assert.deepEqual([...embed.classes].sort(), ['file-embed', 'internal-embed', 'mod-empty']);
});

test('markUnresolved: without a resolver nothing is marked', () => {
  const el = rendered((p) => internal(p, 'Ideas', 'Ideas'));
  markUnresolved(el, { log: context().ctx.log }, 'r1');
  assert.deepEqual(unresolved(el), []);
});

test('markUnresolved: a throwing resolver logs at error and leaves the DOM', () => {
  const el = rendered((p) => { internal(p, 'Ideas', 'secret text'); });
  const { ctx, entries } = context({ resolveNote: () => { throw new Error('cache gone'); }, vaultPathOf: () => null });
  markUnresolved(el, ctx, 'r1');
  assert.deepEqual(unresolved(el), []);
  assert.equal(el.querySelector('a.internal-link').textContent, 'secret text');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].level, 'error');
  assert.equal(entries[0].source, 'chat-session');
  assert.match(entries[0].text, /^Unresolved links could not be marked/);
  assert.match(entries[0].text, /"message":"r1"/);
  assert.match(entries[0].text, /cache gone/);
  assert.doesNotMatch(entries[0].text, /secret/);
});

// ── noteIdentityLinkEl (note-link-display, Decision 5) ────────────────────────

const { noteIdentityLinkEl } = loadSource('ui/chat/note-links.ts');

test('noteIdentityLinkEl: the label as text, the canonical link as data-href, the vault path as data-note-path', () => {
  const a = noteIdentityLinkEl({ link: 'Projects/Plan', label: 'Plan' }, 'Projects/Plan.md', true);
  assert.equal(a.textContent, 'Plan');
  assert.equal(a.getAttribute('data-href'), 'Projects/Plan');
  assert.equal(a.getAttribute('href'), 'Projects/Plan');
  assert.equal(a.getAttribute('data-note-path'), 'Projects/Plan.md');
  assert.ok(a.hasClass('internal-link'));
  assert.equal(a.hasClass('is-unresolved'), false);
  assert.equal(a.hasAttribute('data-tool-path'), false);
});

test('noteIdentityLinkEl: a note that does not exist is unresolved, and keeps its marks', () => {
  const a = noteIdentityLinkEl({ link: 'NLD/New', label: 'New' }, 'NLD/New.md', false);
  assert.ok(a.hasClass('is-unresolved'));
  assert.equal(a.getAttribute('data-note-path'), 'NLD/New.md');
  assert.equal(a.getAttribute('data-href'), 'NLD/New');
});

test('noteLookupOf: notePath and identity come from the resolver; resolveLink gives notes only', () => {
  const lookup = noteLookupOf(fakeNotes(['Projects/Plan.md', 'Archive/Plan.md', 'assets/logo.png'], { basePath: '/v' }));
  assert.deepEqual(lookup.notePath('Projects/Plan'), { path: 'Projects/Plan.md', exists: true });
  assert.deepEqual(lookup.notePath('Ideas/New.md'), { path: 'Ideas/New.md', exists: false });
  assert.equal(lookup.notePath('/elsewhere/x.md'), null);
  assert.deepEqual(lookup.identity('Projects/Plan.md', '#Goals'), { link: 'Projects/Plan#Goals', label: 'Projects/Plan > Goals' });
  assert.equal(lookup.resolveLink('Projects/Plan#Goals'), 'Projects/Plan.md');
  assert.equal(lookup.resolveLink('assets/logo.png'), null, 'a file that is not a note');
  assert.equal(lookup.resolveLink('Missing'), null);
});

// ── Plain text with note links (note-link-replies 4.1) ────────────────────────

const { appendPlainWithNoteLinks } = loadSource('ui/chat/note-links.ts');

test('appendPlainWithNoteLinks: a path becomes the plugin\'s own link, the rest stays text nodes', () => {
  const { ctx } = context(fakeNotes(['Projects/Plan.md']));
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'read Projects/Plan.md first, then `Projects/Plan.md`', ctx, 'r1');
  const links = el.querySelectorAll('a.internal-link');
  assert.deepEqual(links.map((a) => [a.textContent, a.getAttribute('data-href'), a.getAttribute('data-note-path'), a.hasClass('is-unresolved')]), [
    ['Plan', 'Projects/Plan', 'Projects/Plan.md', false],
    ['Plan', 'Projects/Plan', 'Projects/Plan.md', false],
  ]);
  assert.equal(el.textContent, 'read Plan first, then Plan');
});

test('appendPlainWithNoteLinks: a missing note gets the unresolved look and the data-note-path mark', () => {
  const { ctx } = context(fakeNotes(['Plan.md']));
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'Write `Ideas/New.md`', ctx, 'r1');
  const [a] = el.querySelectorAll('a.internal-link');
  assert.equal(a.textContent, 'New');
  assert.equal(a.getAttribute('data-note-path'), 'Ideas/New.md');
  assert.ok(a.hasClass('is-unresolved'));
});

test('appendPlainWithNoteLinks sets data-note-create on a missing note only; noteIdentityLinkEl never does (note-link-create 1.2)', () => {
  const { ctx } = context(fakeNotes(['Plan.md']));
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'Write `Ideas/New.md` and Plan.md', ctx, 'r1');
  const [missing, existing] = el.querySelectorAll('a.internal-link');
  assert.equal(missing.hasAttribute('data-note-create'), true);
  assert.equal(existing.hasAttribute('data-note-create'), false);
  assert.equal(noteIdentityLinkEl({ link: 'NLD/New', label: 'New' }, 'NLD/New.md', false).hasAttribute('data-note-create'), false);
  assert.equal(noteIdentityLinkEl({ link: 'NLD/New', label: 'New' }, 'NLD/New.md', true).hasAttribute('data-note-create'), false);
});

test('appendPlainWithNoteLinks: shows again replace the content; text without a path is one text', () => {
  const { ctx } = context(fakeNotes(['Plan.md']));
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'one Plan.md', ctx, 'r1');
  appendPlainWithNoteLinks(el, 'nothing here', ctx, 'r1');
  assert.equal(el.textContent, 'nothing here');
  assert.equal(el.querySelectorAll('a').length, 0);
});

test('appendPlainWithNoteLinks: without a resolver the text as it is; a failing lookup the text as it is and one warn without the text', () => {
  const none = context(null);
  const plain = new FakeElement('div');
  appendPlainWithNoteLinks(plain, 'see Projects/Plan.md', none.ctx, 'r1');
  assert.equal(plain.textContent, 'see Projects/Plan.md');
  const failing = context({ ...fakeNotes(['Projects/Plan.md']), notePathOf() { throw new Error('gone'); } });
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'secret Projects/Plan.md', failing.ctx, 'r7');
  assert.equal(el.textContent, 'secret Projects/Plan.md');
  assert.equal(el.querySelectorAll('a').length, 0);
  const warns = failing.entries.filter((e) => e.level === 'warn');
  assert.equal(warns.length, 1);
  assert.match(warns[0].text, /Note paths could not be shown as links/);
  assert.equal(warns[0].text.includes('secret'), false);
});

test('appendPlainWithNoteLinks: open leaves a path that may still grow at the end', () => {
  const { ctx } = context(fakeNotes(['Projects/Plan.md']));
  const el = new FakeElement('div');
  appendPlainWithNoteLinks(el, 'read Projects/Plan.md', ctx, 'r1', { open: true });
  assert.equal(el.querySelectorAll('a').length, 0);
  appendPlainWithNoteLinks(el, 'read Projects/Plan.md', ctx, 'r1');
  assert.equal(el.querySelectorAll('a').length, 1);
});

// ── note-link-input-pills 3.1: linkLooksUnresolved (Decisions 3 and 14) ──

test('linkLooksUnresolved: missing is true; in scope false; out of scope Markdown true; no service false; out-of-scope non-Markdown false', () => {
  const files = ['Projects/Plan.md', 'Private/Plan.md', 'Projects/pic.png', 'Private/pic.png'];
  const scoped = fakeNotes(files, { inScope: (p) => p.startsWith('Projects/') });
  assert.equal(linkLooksUnresolved(scoped, 'Nope'), true);
  assert.equal(linkLooksUnresolved(scoped, 'Projects/Plan'), false);
  assert.equal(linkLooksUnresolved(scoped, 'Private/Plan'), true);
  assert.equal(linkLooksUnresolved(scoped, 'Private/pic.png'), false);
  assert.equal(linkLooksUnresolved(fakeNotes(files, { inScope: () => null }), 'Private/Plan'), false);
});

test('markUnresolved: a reply block does not apply the scope; with { scope: true } it does', () => {
  const notes = fakeNotes(['Private/Plan.md'], { inScope: () => false });
  const reply = rendered((p) => internal(p, 'Private/Plan', 'Plan'));
  markUnresolved(reply, context(notes).ctx, 'r1');
  assert.deepEqual(unresolved(reply), []);
  const user = rendered((p) => internal(p, 'Private/Plan', 'Plan'));
  markUnresolved(user, context(notes).ctx, 'u1', { scope: true });
  assert.deepEqual(unresolved(user), ['Plan']);
});
