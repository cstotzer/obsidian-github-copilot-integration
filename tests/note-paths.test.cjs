// The converter of note-link-replies (design.md Decisions 2 to 7): vault paths
// of notes in the agent's text as note links, against a fake lookup. Every form
// that is left alone stays byte for byte.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');
const { fakeNotes } = require('./helpers/fake-notes.cjs');

const { linkNotePaths, notePathSegments } = loadSource('core/chat/note-paths.ts');

const VAULT = ['Projects/Plan.md', 'Projects/My Plan.md', 'Archive/Plan.md', 'Tools/File Formats/Pipapo.md', 'Root.md', 'Ideas/Other.md'];

/** A NoteLookup over a fake vault (the real identity and path rules; calls recorded). */
function lookupOf(paths = VAULT, options = {}) {
  const notes = fakeNotes(paths, options);
  const calls = [];
  return {
    calls,
    notePath: (written) => { calls.push(written); return notes.notePathOf(written); },
    resolveLink: (linktext) => { const p = notes.resolveNote(linktext); return p && /\.md$/i.test(p) ? p : null; },
    identity: (path, sub) => notes.noteIdentity(path, sub),
  };
}

const link = (text, paths, options, linkOptions) => linkNotePaths(text, lookupOf(paths, options), linkOptions);
const md = (text, paths, options, linkOptions) => link(text, paths, options, linkOptions).markdown;

// ── 2.1 What is left alone ────────────────────────────────────────────────────

test('left alone: fenced code, an open fence, ~~~ fences and $$ math stay byte for byte', () => {
  for (const text of [
    '```\nProjects/Plan.md\n```',
    'see\n```js\nProjects/Plan.md',
    '~~~\nProjects/Plan.md\n~~~',
    '````\n```\nProjects/Plan.md\n```\n````',
    '$$\nProjects/Plan.md\n$$',
    '$$ Projects/Plan.md $$',
    '$$\nProjects/Plan.md',
  ]) {
    const out = link(text);
    assert.equal(out.markdown, text, text);
    assert.equal(out.converted, 0);
  }
});

test('left alone: a path before and after a fence converts, the fence stays', () => {
  assert.equal(
    md('see Projects/Plan.md\n```\nProjects/Plan.md\n```\nand Projects/Plan.md again'),
    'see [[Projects/Plan|Projects/Plan]]\n```\nProjects/Plan.md\n```\nand [[Projects/Plan|Projects/Plan]] again',
  );
});

test('left alone: HTML blocks and indented code after a paragraph, but not a list continuation', () => {
  for (const text of ['<div>\nProjects/Plan.md\n</div>', '<!-- Projects/Plan.md -->', 'Intro\n\n    Projects/Plan.md\n    more', 'Intro\n\n\tProjects/Plan.md']) {
    assert.equal(md(text), text, text);
  }
  assert.equal(md('- item\n\n    Projects/Plan.md'), '- item\n\n    [[Projects/Plan|Projects/Plan]]');
});

test('left alone: Markdown links and images, with their labels, autolinks, tags, math and URLs', () => {
  for (const text of [
    '[the plan](Projects/Plan.md)',
    '[see Projects/Plan.md here](other.md)',
    '![Projects/Plan.md](Projects/Plan.md)',
    '[the plan][ref]',
    '<https://x.com/Projects/Plan.md> and <Projects/Plan.md>',
    '<span title="Projects/Plan.md">x</span>',
    'math $a Projects/Plan.md b$ here',
    'https://example.com/Projects/Plan.md and www.example.com/Projects/Plan.md',
    '(https://example.com/Projects/Plan.md)',
    '![[Projects/Plan]] and ![[Projects/Plan.md]]',
    'see Plan and Projects/Missing and Root',
    'a `cat Projects/Plan.md` b',
  ]) {
    assert.equal(md(text), text, text);
  }
});

test('left alone: a path next to math with a space after the dollar is still prose', () => {
  assert.equal(md('costs $5 and $ 10, see Projects/Plan.md'), 'costs $5 and $ 10, see [[Projects/Plan|Projects/Plan]]');
});

test('left alone: the user text and an empty text', () => {
  assert.deepEqual(link(''), { markdown: '', converted: 0, labelled: 0 });
});

// ── 2.2 Paths of existing notes ───────────────────────────────────────────────

test('prose: a .md path, with spaces, from the root, at the line start, after punctuation', () => {
  assert.equal(md('see Tools/File Formats/Pipapo.md for details'), 'see [[Tools/File Formats/Pipapo|Pipapo]] for details');
  assert.equal(md('I updated Projects/My Plan.md.'), 'I updated [[Projects/My Plan|My Plan]].');
  assert.equal(md('Root.md is here'), '[[Root|Root]] is here');
  assert.equal(md('(Projects/Plan.md), "Projects/Plan.md"; **Projects/Plan.md**'), '([[Projects/Plan|Projects/Plan]]), "[[Projects/Plan|Projects/Plan]]"; **[[Projects/Plan|Projects/Plan]]**');
});

test('prose: the label is the shortest unique one', () => {
  assert.equal(md('see Projects/Plan.md', ['Projects/Plan.md']), 'see [[Projects/Plan|Plan]]');
  assert.equal(md('see Projects/Plan.md'), 'see [[Projects/Plan|Projects/Plan]]');
});

test('prose: the longest start that names a note wins', () => {
  assert.equal(md('the file Projects/Plan.md', [...VAULT, 'the file Projects/Plan.md']), '[[the file Projects/Plan|the file Projects/Plan]]');
});

test('prose: a token without .md that is exactly an existing note converts; with spaces, or no slash, it stays', () => {
  assert.equal(md('see Projects/Plan for details', ['Projects/Plan.md']), 'see [[Projects/Plan|Plan]] for details');
  assert.equal(md('see Projects/My Plan for details'), 'see Projects/My Plan for details');
  assert.equal(md('see Plan and Root'), 'see Plan and Root');
  assert.equal(md('(Projects/Plan), Projects/Plan.', ['Projects/Plan.md']), '([[Projects/Plan|Plan]]), [[Projects/Plan|Plan]].');
  assert.equal(md('see Projects/Nothing here'), 'see Projects/Nothing here');
});

test('prose: heading and block subpaths, cut at whitespace, trailing punctuation trimmed', () => {
  const one = ['Projects/Plan.md'];
  assert.equal(md('see Projects/Plan.md#Goals now', one), 'see [[Projects/Plan#Goals|Plan > Goals]] now');
  assert.equal(md('see Projects/Plan.md#^step1.', one), 'see [[Projects/Plan#^step1|Plan > ^step1]].');
  assert.equal(md('(Projects/Plan.md#Goals)', one), '([[Projects/Plan#Goals|Plan > Goals]])');
  assert.equal(md('Projects/Plan.md#My Goals', one), '[[Projects/Plan#My|Plan > My]] Goals');
  assert.equal(md('see Projects/Plan#Goals now', one), 'see [[Projects/Plan#Goals|Plan > Goals]] now');
});

test('code spans: only a path converts, with or without .md, and with a subpath', () => {
  const one = ['Projects/Plan.md', 'Archive/Plan.md'];
  assert.equal(md('see `Projects/Plan.md` and `Archive/Plan`', one), 'see [[Projects/Plan|Projects/Plan]] and [[Archive/Plan|Archive/Plan]]');
  assert.equal(md('see `Projects/Plan.md#Goals`', ['Projects/Plan.md']), 'see [[Projects/Plan#Goals|Plan > Goals]]');
  assert.equal(md('``Projects/Plan.md``', ['Projects/Plan.md']), '[[Projects/Plan|Plan]]');
  assert.equal(md('`cat Projects/Plan.md`', one), '`cat Projects/Plan.md`');
  assert.equal(md('`Plan` and `Root` and `Projects/Plan.md.bak`', one), '`Plan` and `Root` and `Projects/Plan.md.bak`');
  assert.equal(md('`Projects/Plan.md` `https://x/Projects/Plan.md`', one), '[[Projects/Plan|Projects/Plan]] `https://x/Projects/Plan.md`');
});

test('prose: Plan.md.bak, Plan.mdx and non-.md files are not paths of notes', () => {
  const files = [...VAULT, 'Projects/data.csv', 'Projects/Plan.md.bak'];
  for (const text of ['Projects/Plan.md.bak', 'Projects/Plan.mdx', 'Projects/data.csv', '`Projects/data.csv`', 'Projects/Plan.md.bak.']) {
    assert.equal(md(text, files), text, text);
  }
});

test('case: one note matches without case; two or more leave the text', () => {
  assert.equal(md('see projects/plan.md', ['Projects/Plan.md']), 'see [[Projects/Plan|Plan]]');
  assert.equal(md('see NOTES/PLAN.md and `notes/plan`', ['Notes/plan.md', 'notes/Plan.md']), 'see NOTES/PLAN.md and `notes/plan`');
});

test('a table: a cell holding a path escapes the bar so the columns stay', () => {
  const table = '| File | Note |\n| --- | --- |\n| a | Projects/Plan.md |\n| b | `Projects/Plan.md` |';
  assert.equal(
    md(table, ['Projects/Plan.md']),
    '| File | Note |\n| --- | --- |\n| a | [[Projects/Plan\\|Plan]] |\n| b | [[Projects/Plan\\|Plan]] |',
  );
  // A bar outside a table stays a bar.
  assert.equal(md('a | Projects/Plan.md', ['Projects/Plan.md']), 'a | [[Projects/Plan|Plan]]');
});

test('the counts: converted paths and labelled links', () => {
  const out = link('Projects/Plan.md, `Projects/Plan.md`, [[Projects/Plan]] and [Projects/Plan.md](Projects/Plan.md)', ['Projects/Plan.md']);
  assert.equal(out.converted, 2);
  assert.equal(out.labelled, 2);
});

// ── 2.3 Missing notes ─────────────────────────────────────────────────────────

test('missing: a prose .md path without spaces and a code span with spaces become unresolved links, without .md', () => {
  assert.equal(md('see Ideas/New.md and `Ideas/Other idea.md`', ['Ideas/Other.md']), 'see [[Ideas/New|New]] and [[Ideas/Other idea|Other idea]]');
  assert.equal(md('write **Ideas/New.md**.', []), 'write **[[Ideas/New|New]]**.');
  const lookup = lookupOf([]);
  assert.equal(notePathSegments('see Ideas/New.md', lookup).find((s) => s.kind === 'note').exists, false);
});

test('missing: a name without a folder is an unresolved link at the vault root, never with .md', () => {
  assert.equal(md('see README.md and `AGENTS.md`', []), 'see [[README|README]] and [[AGENTS|AGENTS]]');
});

test('missing: with spaces in prose, without .md, outside the vault, or with another file name part it stays', () => {
  for (const text of ['see Ideas/Other idea.md', 'see Ideas/Missing', 'see `Ideas/Missing`', 'see /etc/hosts.md', 'see ../x/Out.md', 'my_notes.mdown']) {
    assert.equal(md(text, []), text, text);
  }
});

test('missing: an existing note wins over a missing token', () => {
  assert.equal(md('see Projects/Plan.md', ['Plan.md', 'Projects/Plan.md']), 'see [[Projects/Plan|Projects/Plan]]');
});

test('missing: a name with an underscore is one token, the part before it is not cut off', () => {
  assert.equal(md('see my_new_note.md', []), 'see [[my_new_note|my_new_note]]');
});

// ── 2.4 Absolute paths and streaming ──────────────────────────────────────────

test('absolute: inside the vault folder on POSIX and Windows, outside and ~ stay', () => {
  const one = ['Projects/Plan.md'];
  assert.equal(md('see `/Users/me/Vault/Projects/Plan.md`', one, { basePath: '/Users/me/Vault' }), 'see [[Projects/Plan|Plan]]');
  assert.equal(md('see /Users/me/Vault/Projects/Plan.md now', one, { basePath: '/Users/me/Vault' }), 'see [[Projects/Plan|Plan]] now');
  assert.equal(md('see /Users/me/Vault/Projects/Plan now', one, { basePath: '/Users/me/Vault' }), 'see [[Projects/Plan|Plan]] now');
  assert.equal(md('see c:\\users\\me\\vault\\Projects\\Plan.md', one, { basePath: 'C:\\Users\\me\\Vault', platform: 'win32' }), 'see [[Projects/Plan|Plan]]');
  assert.equal(md('see `C:\\Users\\me\\Vault\\Projects\\Plan.md`', one, { basePath: 'C:\\Users\\me\\Vault', platform: 'win32' }), 'see [[Projects/Plan|Plan]]');
  // POSIX compares exactly.
  assert.equal(md('see /users/me/vault/Projects/Plan.md', one, { basePath: '/Users/me/Vault' }), 'see /users/me/vault/Projects/Plan.md');
  assert.equal(md('see `/etc/hosts.md` and ~/Vault/Projects/Plan.md', one, { basePath: '/Users/me/Vault' }), 'see `/etc/hosts.md` and ~/Vault/Projects/Plan.md');
});

test('streaming: what may still grow at the very end is not converted', () => {
  const one = ['Projects/Plan.md'];
  for (const text of ['see Projects/Plan.md', 'see Projects/Plan', 'see Projects/Plan.md#Goals', 'see Projects/Plan.md.', 'see `Projects/Plan.md', 'see [[Projects/Plan.md']) {
    assert.equal(md(text, one, {}, { open: true }), text, text);
  }
  // Once the next character is there, the end is known.
  assert.equal(md('see Projects/Plan.md ', one, {}, { open: true }), 'see [[Projects/Plan|Plan]] ');
  assert.equal(md('see Projects/Plan.md,', one, {}, { open: true }), 'see [[Projects/Plan|Plan]],');
  assert.equal(md('see Projects/Plan.md now', one, {}, { open: true }), 'see [[Projects/Plan|Plan]] now');
  assert.equal(md('see Projects/Plan.md.bak is old', one, {}, { open: true }), 'see Projects/Plan.md.bak is old');
  // The final text converts it.
  assert.equal(md('see Projects/Plan.md', one), 'see [[Projects/Plan|Plan]]');
});

test('streaming: a half-written code span or [[ later in the open block is not converted half-way', () => {
  const one = ['Projects/Plan.md'];
  assert.equal(md('see `Projects/Plan.md and more', one, {}, { open: true }), 'see `Projects/Plan.md and more');
  assert.equal(md('see [[Projects/Plan.md and more', one, {}, { open: true }), 'see [[Projects/Plan.md and more');
  // A closed block with an unmatched backtick is plain text.
  assert.equal(md('it`s Projects/Plan.md now', one), 'it`s [[Projects/Plan|Plan]] now');
});

test('streaming: chunk boundaries do not change the end state', () => {
  const text = 'see Projects/Plan.md#Goals and `Projects/Plan.md`, then Projects/Plan.md.bak, ok Projects/Plan.';
  const one = ['Projects/Plan.md'];
  const final = md(text, one);
  for (let i = 1; i <= text.length; i++) md(text.slice(0, i), one, {}, { open: true });
  assert.equal(md(text, one, {}, { open: false }), final);
});

// ── 2.5 The agent's links and Markdown links ──────────────────────────────────

test('wikilinks: an unlabelled link to an existing note gets its full folder and shortest label', () => {
  assert.equal(
    md('[[Tools/File Formats/Pipapo]] and [[Archive/Plan]]', ['Tools/File Formats/Pipapo.md', 'Archive/Plan.md', 'Projects/Plan.md']),
    '[[Tools/File Formats/Pipapo|Pipapo]] and [[Archive/Plan|Archive/Plan]]',
  );
  assert.equal(md('[[Plan]]', ['Projects/Plan.md']), '[[Projects/Plan|Plan]]');
  assert.equal(md('[[Tools/File Formats/Pipapo#Goals]] [[Projects/Plan#^id]]', ['Tools/File Formats/Pipapo.md', 'Projects/Plan.md']), '[[Tools/File Formats/Pipapo#Goals|Pipapo > Goals]] [[Projects/Plan#^id|Plan > ^id]]');
});

test('wikilinks: labelled links, embeds, missing notes and non-notes stay', () => {
  for (const text of ['[[Projects/Plan|the plan]]', '![[Projects/Plan]]', '[[Ideas]]', '[[Projects/Plan|]]', '[[logo.png]]', '[[#Heading]]']) {
    assert.equal(md(text, ['Projects/Plan.md', 'logo.png']), text, text);
  }
});

test('wikilinks: in a table the rewritten bar is escaped; a link with its own label keeps its escape', () => {
  const table = '| a | b |\n| - | - |\n| [[Tools/File Formats/Pipapo]] | [[Tools/File Formats/Pipapo\\|the doc]] |';
  assert.equal(
    md(table, ['Tools/File Formats/Pipapo.md']),
    '| a | b |\n| - | - |\n| [[Tools/File Formats/Pipapo\\|Pipapo]] | [[Tools/File Formats/Pipapo\\|the doc]] |',
  );
});

test('Markdown links: labelled with their own path they become a note link; another label or an external target stays', () => {
  const one = ['Projects/Plan.md'];
  assert.equal(md('[Projects/Plan.md](Projects/Plan.md)', one), '[[Projects/Plan|Plan]]');
  assert.equal(md('[Projects/Plan](Projects/Plan.md)', one), '[[Projects/Plan|Plan]]');
  assert.equal(md('[`Projects/Plan.md`](Projects/Plan.md)', one), '[[Projects/Plan|Plan]]');
  assert.equal(md('[Projects/My Plan.md](Projects/My%20Plan.md)', ['Projects/My Plan.md']), '[[Projects/My Plan|My Plan]]');
  assert.equal(md('[Projects/My Plan.md](<Projects/My Plan.md>)', ['Projects/My Plan.md']), '[[Projects/My Plan|My Plan]]');
  assert.equal(md('[Projects/Plan.md#Goals](Projects/Plan.md#Goals)', one), '[[Projects/Plan#Goals|Plan > Goals]]');
  assert.equal(md('[/Users/me/V/Projects/Plan.md](Projects/Plan.md)', one, { basePath: '/Users/me/V' }), '[[Projects/Plan|Plan]]');
  for (const text of ['[the plan](Projects/Plan.md)', '[Projects/Plan.md](https://example.com/Plan.md)', '[Projects/Plan.md](Projects/Missing.md)', '[Projects/Plan.md](Projects/Plan.md "title")', '[Archive/Plan.md](Projects/Plan.md)']) {
    assert.equal(md(text, [...one, 'Archive/Plan.md']), text, text);
  }
});

test('Markdown links: in a table row the rewritten link escapes the bar', () => {
  assert.equal(md('| a |\n| - |\n| [Projects/Plan.md](Projects/Plan.md) |', ['Projects/Plan.md']), '| a |\n| - |\n| [[Projects/Plan\\|Plan]] |');
});

test('segments: plain text gives text and notes; labels, code spans and missing notes', () => {
  const lookup = lookupOf(['Projects/Plan.md']);
  const segs = notePathSegments('read Projects/Plan.md first; do `Projects/Plan.md` or [[Plan|the plan]], [[Plan]], Ideas/New.md', lookup);
  assert.deepEqual(segs.map((s) => (s.kind === 'text' ? s.text : `${s.identity.label}|${s.identity.link}|${s.exists}`)), [
    'read ', 'Plan|Projects/Plan|true', ' first; do ', 'Plan|Projects/Plan|true', ' or ', 'the plan|Projects/Plan|true', ', ', 'Plan|Projects/Plan|true', ', ', 'New|Ideas/New|false',
  ]);
  assert.deepEqual(notePathSegments('nothing here', lookup), [{ kind: 'text', text: 'nothing here' }]);
  assert.deepEqual(notePathSegments('', lookup), []);
  assert.deepEqual(notePathSegments('```\nProjects/Plan.md\n```', lookup), [{ kind: 'text', text: '```\nProjects/Plan.md\n```' }]);
  assert.equal(segs.find((s) => s.kind === 'note').path, 'Projects/Plan.md');
});

test('segments: text joined back to the input without the converted parts', () => {
  const lookup = lookupOf(['Projects/Plan.md']);
  const text = 'a  Projects/Plan.md\n  b (Projects/Plan.md#Goals)';
  const joined = notePathSegments(text, lookup).map((s) => (s.kind === 'text' ? s.text : '§')).join('');
  assert.equal(joined, 'a  §\n  b (§)');
});

test('a lookup that throws throws out of the converter', () => {
  const lookup = { notePath: () => { throw new Error('gone'); }, resolveLink: () => null, identity: () => ({ link: 'x', label: 'x' }) };
  assert.throws(() => linkNotePaths('see Projects/Plan.md', lookup), /gone/);
});

// ── Compact table cells (note-link-table-cells, W1 of note-link-replies) ──────

const TABLE_HEAD = '| a | b |\n| - | - |\n';
const cell = (row, paths = ['Projects/Plan.md']) => md(TABLE_HEAD + row, paths).slice(TABLE_HEAD.length);

test('a table: a path in a compact cell, without spaces next to the bars, converts', () => {
  assert.equal(cell('|Projects/Plan.md|'), '|[[Projects/Plan\\|Plan]]|');
  assert.equal(cell('|Projects/Plan.md|x|'), '|[[Projects/Plan\\|Plan]]|x|');
  assert.equal(cell('|x|Projects/Plan.md|'), '|x|[[Projects/Plan\\|Plan]]|');
  assert.equal(cell('|see Projects/Plan.md|'), '|see [[Projects/Plan\\|Plan]]|');
  assert.equal(cell('|Projects/Plan.md is it|'), '|[[Projects/Plan\\|Plan]] is it|');
});

test('a table: compact cells with a subpath, no .md, a missing note and an absolute path', () => {
  assert.equal(cell('|Projects/Plan.md#Goals|'), '|[[Projects/Plan#Goals\\|Plan > Goals]]|');
  assert.equal(cell('|Projects/Plan|'), '|[[Projects/Plan\\|Plan]]|');
  assert.equal(cell('|Projects/Missing.md|'), '|[[Projects/Missing\\|Missing]]|');
  assert.equal(
    md(TABLE_HEAD + '|/vault/Projects/Plan.md|', ['Projects/Plan.md'], { basePath: '/vault' }).slice(TABLE_HEAD.length),
    '|[[Projects/Plan\\|Plan]]|',
  );
});

test('an escaped bar in a cell stays as written', () => {
  assert.equal(cell('|a\\|Projects/Plan.md|'), '|a\\|Projects/Plan.md|');
});
