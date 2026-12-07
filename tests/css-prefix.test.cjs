// The plugin's CSS names start with `kinetic-` (ADR 0040): no `copilot-` in styles.css, and none in
// src/ except the non-CSS tokens on the allow list below.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');

// `copilot-` followed by a letter, digit, `$` or `{`, and not inside a longer word: not preceded by a
// letter, digit or `_`, nor by a `-` that itself follows one. So `--copilot-x` counts, while
// `install-copilot-cli` does not.
const TOKEN = /(?<![A-Za-z0-9_])(?<![A-Za-z0-9_]-)copilot-(?=[A-Za-z0-9${])[A-Za-z0-9_-]*/g;

// Non-CSS tokens that stay. Each entry is keyed to its context and matches a whole token, so a class
// that merely looks like one (`copilot-cli-path-input`, `cls: 'copilot-session'`) still fails.
const MODULE_NAMES = ['copilot-runtime', 'copilot-session', 'copilot-sdk', 'copilot-cli', 'copilot-login'];
const ALLOWED = [
  // Import and file paths, `@microsoft/copilot-sdk`, the Homebrew folders `/Cellar/copilot-cli/`.
  (token, before) => MODULE_NAMES.includes(token) && before.endsWith('/'),
  // The CLI's auth kind value.
  (token, before, after) => token === 'copilot-login' && before.endsWith("'") && after.startsWith("'"),
  // The CLI's Homebrew formula in the upgrade hint.
  (token, before) => token === 'copilot-cli' && before.endsWith('brew upgrade '),
  // The CLI's npm package folders.
  (token, before, after) => token === 'copilot-' && after.startsWith('${os}-${arch}'),
];

/** The `copilot-` CSS names in a source text, as `{ line, token }`. */
function findSourceHits(text) {
  return [...text.matchAll(TOKEN)]
    .filter((match) => {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      return !ALLOWED.some((allows) => allows(match[0], before, after));
    })
    .map((match) => ({ line: text.slice(0, match.index).split('\n').length, token: match[0] }));
}

function sourceFiles(folder) {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(file);
    return entry.name.endsWith('.ts') ? [file] : [];
  });
}

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('styles.css has no copilot- name', () => {
  const hits = read('styles.css')
    .split('\n')
    .flatMap((line, index) => (line.match(/copilot-[A-Za-z0-9_-]*/g) ?? []).map((token) => `styles.css:${index + 1}: ${token}`));
  assert.equal(hits.length, 0, `${hits.length} copilot- name(s), use kinetic- (ADR 0040):\n${hits.join('\n')}`);
});

test('src/ has no copilot- CSS name', () => {
  const hits = sourceFiles('src').flatMap((file) =>
    findSourceHits(read(file)).map(({ line, token }) => `${file}:${line}: ${token}`),
  );
  assert.equal(hits.length, 0, `${hits.length} copilot- name(s), use kinetic- (ADR 0040):\n${hits.join('\n')}`);
});

test('the source scan flags CSS names in any form', () => {
  const samples = [
    "createDiv({ cls: 'copilot-x' })",
    'el.addClass("copilot-x")',
    '`copilot-x${y}`',
    "setCssProps({ '--copilot-x': '0' })",
    "el.querySelector('.copilot-x')",
    "el.addClass('copilot-cli-path-input')",
    "createDiv({ cls: 'copilot-session' })",
  ];
  for (const sample of samples) {
    assert.equal(findSourceHits(sample).length, 1, sample);
  }
});

test('the source scan lets the non-CSS tokens through', () => {
  const samples = [
    "import type { CopilotSession } from '../core/ports/copilot-session';",
    "import { CopilotClient } from '@microsoft/copilot-sdk';",
    'const folder = `copilot-${os}-${arch}`;',
    "const kind = 'copilot-login';",
    "const hint = 'brew upgrade copilot-cli';",
    "const url = 'https://docs.github.com/en/copilot/how-tos/install-copilot-cli';",
  ];
  for (const sample of samples) {
    assert.deepEqual(findSourceHits(sample), [], sample);
  }
});
