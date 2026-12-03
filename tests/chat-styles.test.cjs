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

// fix/transcript-selectable: Obsidian sets user-select: none on the workspace; the transcript lifts it so text can be selected and copied.
test('chat styles: the transcript re-enables text selection (user-select: text)', () => {
  const rule = rules(css).find(({ selector }) => selector === '.copilot-chat-messages');
  assert.ok(rule, 'no .copilot-chat-messages rule');
  assert.match(rule.body, /user-select:\s*text/);
});
