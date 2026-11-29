// Sign-in texts in core (runtime-connection "The Copilot CLI section shows who
// is signed in"; design.md of runtime-health-checks, Decision 1).
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSource } = require('./helpers/load-source.cjs');

const { describeAuthKind, ENVIRONMENT_TOKEN_NOTE } = loadSource('core/runtime/auth.ts');

test('a text per kind; other kinds by their name; null as unknown', () => {
  assert.equal(describeAuthKind('environment-token'), 'a token from the environment');
  assert.equal(describeAuthKind('copilot-login'), 'copilot login');
  assert.equal(describeAuthKind('github-cli'), 'the GitHub CLI');
  assert.equal(describeAuthKind('api-key'), 'api-key');
  assert.equal(describeAuthKind(null), 'an unknown method');
});

test('the environment-token note names GH_TOKEN and GITHUB_TOKEN', () => {
  assert.equal(ENVIRONMENT_TOKEN_NOTE, 'GH_TOKEN or GITHUB_TOKEN from the environment is used instead of copilot login.');
});
