// The bundle's externals (vault-write-tools design.md, Decision 10): the
// CodeMirror and Lezer packages Obsidian provides stay out of the bundle, so
// the diff runs on Obsidian's own instances; @codemirror/merge and style-mod
// are bundled. Builds the release bundle in memory with build.js's options.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const esbuild = require('esbuild');
const { EXTERNALS, buildOptions } = require('../build.js');

const ROOT = path.join(__dirname, '..');

test('externals: Obsidian, Electron, the CodeMirror and Lezer packages Obsidian provides, and koffi', () => {
  assert.deepEqual([...EXTERNALS].sort(), [
    '@codemirror/autocomplete', '@codemirror/commands', '@codemirror/language', '@codemirror/state', '@codemirror/view', '@lezer/common', '@lezer/highlight', 'electron', 'koffi', 'obsidian',
  ]);
  assert.ok(!EXTERNALS.includes('@codemirror/merge'), 'merge is bundled');
  assert.ok(!EXTERNALS.includes('style-mod'), 'style-mod is bundled');
});

test('the release bundle holds the merge view but no copy of @codemirror/language', async () => {
  const options = buildOptions(false);
  const result = await esbuild.build({ ...options, absWorkingDir: ROOT, write: false, sourcemap: false, logLevel: 'silent' });
  const js = result.outputFiles.find((f) => f.path.endsWith('main.js')).text;
  assert.match(js, /unifiedMergeView/, 'the merge view is bundled');
  assert.ok(!/class LanguageSupport\b/.test(js), '@codemirror/language is not bundled');
  assert.ok(!/class HighlightStyle\b/.test(js), '@codemirror/language (HighlightStyle) is not bundled');
  assert.match(js, /require\("@codemirror\/language"\)/, '@codemirror/language is loaded from Obsidian');
  // style-mod is bundled, not required; esbuild keeps only what merge uses of it.
  assert.ok(js.includes('// node_modules/style-mod/'), 'style-mod is bundled');
  assert.ok(!/require\("style-mod"\)/.test(js), 'style-mod is not external');
});

test('the release bundle loads @codemirror/commands from Obsidian and holds no copy of it', async () => {
  const options = buildOptions(false);
  const result = await esbuild.build({ ...options, absWorkingDir: ROOT, write: false, sourcemap: false, logLevel: 'silent' });
  const js = result.outputFiles.find((f) => f.path.endsWith('main.js')).text;
  assert.match(js, /require\("@codemirror\/commands"\)/, '@codemirror/commands is loaded from Obsidian');
  assert.ok(!js.includes('// node_modules/@codemirror/commands/'), '@codemirror/commands is not bundled');
});

test('the release bundle loads @codemirror/autocomplete from Obsidian and holds no copy of it', async () => {
  const options = buildOptions(false);
  const result = await esbuild.build({ ...options, absWorkingDir: ROOT, write: false, sourcemap: false, logLevel: 'silent' });
  const js = result.outputFiles.find((f) => f.path.endsWith('main.js')).text;
  assert.match(js, /require\("@codemirror\/autocomplete"\)/, '@codemirror/autocomplete is loaded from Obsidian');
  assert.ok(!js.includes('// node_modules/@codemirror/autocomplete/'), '@codemirror/autocomplete is not bundled');
});
