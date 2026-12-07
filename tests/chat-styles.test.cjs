// The chat's layout in styles.css (chat-transcript-layout, design.md Decision 5):
// the parts that would regress silently. The look itself is checked by hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

/** The CSS from the section header containing `title` to the next section header (or the end). */
function section(title) {
  const start = css.indexOf(`/* ── ${title}`);
  assert.ok(start >= 0, `section "${title}" not found`);
  const next = css.indexOf('/* ── ', start + 1);
  return next < 0 ? css.slice(start) : css.slice(start, next);
}

const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** Each rule as { selector, body }, with @media blocks flattened into their inner rules. */
function rules(text) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(withoutComments(text).replace(/@media[^{]*\{/g, ''))) !== null) {
    out.push({ selector: m[1].trim(), body: m[2] });
  }
  return out;
}

const chat = () => section('Chat View') + section('Chat transcript');

test('chat styles: the chat sections hold no colour literal', () => {
  const text = withoutComments(chat());
  assert.doesNotMatch(text, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(text, /\brgba?\(/);
  assert.doesNotMatch(text, /\bhsla?\(/);
});

test('chat styles: a message is no bubble (no max-width: 85%, no align-self: flex-end)', () => {
  for (const { selector, body } of rules(css)) {
    if (!selector.includes('.copilot-message')) continue;
    assert.doesNotMatch(body, /max-width:\s*85%/, selector);
    assert.doesNotMatch(body, /align-self:\s*flex-end/, selector);
  }
});

test('chat styles: the rule widening a reply with blocks is gone', () => {
  assert.ok(!css.includes('.copilot-message.assistant:has('));
});

test('chat styles: reduced motion turns off the message entry animation', () => {
  const media = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?\})\s*\}/g;
  let found = false;
  let m;
  while ((m = media.exec(css)) !== null) {
    for (const { selector, body } of rules(m[1])) {
      if (selector.split(',').some((s) => s.trim() === '.copilot-message') && /animation:\s*none/.test(body)) found = true;
    }
  }
  assert.ok(found, 'no reduced-motion block sets animation: none on .copilot-message');
});

test('chat styles: Copy and Insert show on hover and on focus-within', () => {
  const revealed = rules(css)
    .filter(({ body }) => /opacity:\s*1\b/.test(body))
    .flatMap(({ selector }) => selector.split(',').map((s) => s.trim()))
    .filter((s) => s.endsWith('.copilot-message-actions'));
  assert.ok(revealed.some((s) => s.includes(':hover')), 'no :hover reveal');
  assert.ok(revealed.some((s) => s.includes(':focus-within')), 'no :focus-within reveal');
});

test('chat styles: the user\'s time is always shown (no rule hides a message time)', () => {
  for (const { selector, body } of rules(css)) {
    if (selector.split(',').some((s) => s.trim().endsWith('.copilot-message-time'))) {
      assert.doesNotMatch(body, /opacity:\s*0\b/, selector);
    }
  }
});

test('chat styles: the reply\'s time ends where the user\'s time ends (footer padded like the user block)', () => {
  const userBlock = rules(css).find(({ selector }) => selector === '.copilot-message.user');
  assert.match(userBlock.body, /padding:\s*var\(--size-4-2\)\s+var\(--size-4-3\)/);
  const replyFooter = rules(css).find(({ selector }) => selector === '.copilot-message.assistant .copilot-message-footer');
  assert.ok(replyFooter, 'no rule for the reply footer');
  assert.match(replyFooter.body, /padding-right:\s*var\(--size-4-3\)/);
});

// message-edit (task 5.1): no user message offers Edit while a turn runs, by a class on the messages container.
test('chat styles: Edit is hidden while a turn runs (copilot-turn-running on the container), with no per-message state', () => {
  const hidden = rules(css).filter(({ selector }) => selector.split(',').some((s) => /\.copilot-turn-running\s+\.copilot-message-edit\b/.test(s)));
  assert.ok(hidden.length > 0, 'no rule hides .copilot-message-edit under .copilot-turn-running');
  assert.ok(hidden.some(({ body }) => /display:\s*none/.test(body)));
});

// message-regenerate (task 4.1): no reply offers Regenerate while a turn runs, by the same class.
test('chat styles: Regenerate is hidden while a turn runs (copilot-turn-running on the container)', () => {
  const hidden = rules(css).filter(({ selector }) => selector.split(',').some((s) => /\.copilot-turn-running\s+\.copilot-message-regenerate\b/.test(s)));
  assert.ok(hidden.length > 0, 'no rule hides .copilot-message-regenerate under .copilot-turn-running');
  assert.ok(hidden.some(({ body }) => /display:\s*none/.test(body)));
});

// fix/transcript-selectable: Obsidian sets user-select: none on the workspace; the transcript lifts it so text can be selected and copied.
test('chat styles: the transcript re-enables text selection (user-select: text)', () => {
  const rule = rules(css).find(({ selector }) => selector === '.copilot-chat-messages');
  assert.ok(rule, 'no .copilot-chat-messages rule');
  assert.match(rule.body, /user-select:\s*text/);
});

test('chat styles: the dividers are calm (subtle-dividers): straight lines, a muted and a warning tone, no wave, green or red', () => {
  const dividerRules = rules(css).filter(({ selector }) => selector.includes('.copilot-transcript-divider'));
  assert.ok(dividerRules.length > 0, 'no divider rules');
  for (const { selector, body } of dividerRules) {
    assert.doesNotMatch(body, /mask-image/, selector);
    assert.doesNotMatch(body, /--color-green|--text-success|--color-red|--text-error/, selector);
  }
  const bodyOf = (re) => dividerRules.filter(({ selector }) => re.test(selector)).map(({ body }) => body).join('\n');
  assert.match(bodyOf(/\.copilot-transcript-divider-line$/), /border-top:/, 'the line draws a border-top');
  assert.match(bodyOf(/\.is-resumed$/), /--background-modifier-border/, 'resumed uses the border colour');
  assert.match(bodyOf(/\.is-not-resumed$/), /--color-orange|--text-warning/, 'not-resumed uses the warning tone');
  assert.ok(!css.includes('copilot-transcript-divider-wave'), 'no wave class is left');
});

test('chat styles: a divider is upright, only the "Resumed" label is italic (subtle-dividers, design.md Decision 1)', () => {
  const all = rules(css);
  const bodyOf = (sel) => all.filter(({ selector }) => selector === sel).map(({ body }) => body).join('\n');
  // .copilot-transcript-notice is italic; the divider must not inherit that.
  assert.match(bodyOf('.copilot-transcript-entry.copilot-transcript-divider'), /font-style:\s*normal/);
  assert.match(bodyOf('.copilot-transcript-divider.is-resumed .copilot-transcript-divider-label'), /font-style:\s*italic/);
});

// message-regenerate (task 5.1, design.md Decision 10): the "earlier turns" label is orange at full strength.
test('chat styles: the "earlier turns" divider label takes --copilot-divider-label (orange, then warning, then muted), no literal, no red; "Resumed" stays muted', () => {
  const all = rules(css);
  const bodyOf = (sel) => all.filter(({ selector }) => selector === sel).map(({ body }) => body).join('\n');
  const notResumed = bodyOf('.copilot-transcript-divider.is-not-resumed');
  const decl = notResumed.match(/--copilot-divider-label:\s*([^;]+);/);
  assert.ok(decl, 'no --copilot-divider-label on the not-resumed divider');
  assert.match(decl[1], /--color-orange/);
  assert.match(decl[1], /--text-warning/);
  assert.doesNotMatch(decl[1], /color-mix|#[0-9a-f]{3,8}\b|rgb|hsl|red|green/i);
  const label = bodyOf('.copilot-transcript-divider.is-not-resumed .copilot-transcript-divider-label');
  assert.match(label, /color:\s*var\(--copilot-divider-label\)/);
  assert.doesNotMatch(bodyOf('.copilot-transcript-divider.is-resumed .copilot-transcript-divider-label'), /color:/, '"Resumed" keeps the muted colour of the divider');
});

test('chat styles: the Changed notes block is hidden when empty and lays its rows out in a line (turn-review, design.md Decision 8)', () => {
  const all = rules(css);
  const rule = (selector) => all.find((r) => r.selector.split(',').some((s) => s.trim() === selector));
  assert.match(rule('.copilot-changed-notes.is-hidden')?.body ?? '', /display:\s*none/);
  assert.match(rule('.copilot-changed-notes-row')?.body ?? '', /display:\s*flex/);
  assert.match(rule('.copilot-changed-notes-actions')?.body ?? '', /display:\s*flex/);
  const block = all.filter((r) => r.selector.includes('copilot-changed-notes')).map((r) => r.body).join('\n');
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
});

// slash-menu verify 6.5: the command block's header is a quiet row, not Obsidian's filled button.
test('chat styles: the command block header resets the button with two classes, so it beats button:not(.clickable-icon)', () => {
  const all = rules(css);
  const rule = all.find(({ selector }) => selector.split(',').map((s) => s.trim()).includes('.copilot-transcript-command .copilot-command-block-header'));
  assert.ok(rule, 'no two-class rule for the command block header');
  assert.match(rule.body, /background:\s*none/);
  assert.match(rule.body, /border:\s*none/);
  assert.match(rule.body, /box-shadow:\s*none/);
});
