const esbuild = require('esbuild');
const fs = require('fs');
const { quoteCmdLine } = require('./build-patches/windows-cmd-line.cjs');

const production = process.argv.includes('--production');

// Source patches applied to bundled dependencies. Each patch must match its file
// at least once and every patch must be applied during the build — otherwise the
// build fails, so an SDK update can't silently drop a fix.
const SOURCE_PATCHES = [
  {
    name: 'jsonrpc: ignore XDG_RUNTIME_DIR',
    file: /node_modules\/vscode-jsonrpc\/lib\/node\/main\.js$/,
    find: /process\.env\[['"]XDG_RUNTIME_DIR['"]\]|process\.env\.XDG_RUNTIME_DIR/g,
    replace: 'undefined',
  },
  {
    // The plugin always passes an explicit env; never fall back to the full
    // Obsidian process environment.
    name: 'sdk: no process.env fallback for CLI env',
    file: /node_modules\/@microsoft\/copilot-sdk\/dist\/client\.js$/,
    find: 'const effectiveEnv = spawnedConnection?.env ?? process.env;',
    replace: 'const effectiveEnv = spawnedConnection?.env ?? {};',
  },
  {
    // On Windows, .cmd/.bat shims can't be spawned directly (no shell:true in SDK).
    // Redirect through cmd.exe /c so npm-installed wrappers work.
    name: 'sdk: spawn Windows .cmd/.bat shims via cmd.exe',
    file: /node_modules\/@microsoft\/copilot-sdk\/dist\/client\.js$/,
    find: 'this.cliProcess = spawn(this.resolvedCliPath, args, {',
    // cmd.exe /d /e:on /v:off /s /c "<line>" with verbatim arguments and the quoting of
    // build-patches/windows-cmd-line.cjs (ported from cross-spawn 7.1.1; design.md of
    // cli-environment-and-discovery, Decision 9), so arguments with spaces arrive intact.
    replace:
      'const _isWinCmd = process.platform === "win32" && /[.](cmd|bat)$/i.test(this.resolvedCliPath);\n' +
      `        const _quoteCmdLine = ${quoteCmdLine.toString()};\n` +
      '        const _spawnCmd = _isWinCmd ? (process.env.ComSpec || "C:\\\\Windows\\\\System32\\\\cmd.exe") : this.resolvedCliPath;\n' +
      '        const _spawnArgs = _isWinCmd ? ["/d", "/e:on", "/v:off", "/s", "/c", _quoteCmdLine(this.resolvedCliPath, args)] : args;\n' +
      '        this.cliProcess = spawn(_spawnCmd, _spawnArgs, { windowsVerbatimArguments: _isWinCmd,',
  },
];

// The CLI version the pinned SDK was built for: the minimum CLI version
// (runtime-health-checks, design.md Decision 5). The SDK's exports map does not
// expose dist/cliVersion.js, so it is read here and passed as a define.
// The build fails when the constant is not found, like a source patch.
function sdkCliVersion(text = fs.readFileSync(`${__dirname}/node_modules/@microsoft/copilot-sdk/dist/cliVersion.js`, 'utf8')) {
  const match = /COPILOT_CLI_VERSION = "([^"]+)"/.exec(text);
  if (!match) throw new Error('COPILOT_CLI_VERSION not found in the SDK (dist/cliVersion.js); re-check it after the SDK update');
  return match[1];
}

const patchDependencies = {
  name: 'patch-dependencies',
  setup(build) {
    const applied = new Set();

    build.onStart(() => applied.clear());

    // esbuild matches the filter against the native path: backslashes on Windows.
    build.onLoad({ filter: /node_modules[\\/](@microsoft[\\/]copilot-sdk|vscode-jsonrpc)[\\/].*\.js$/ }, async (args) => {
      const filePath = args.path.replace(/\\/g, '/');
      const patches = SOURCE_PATCHES.filter((patch) => patch.file.test(filePath));
      if (patches.length === 0) return undefined;

      let contents = await fs.promises.readFile(args.path, 'utf8');
      for (const patch of patches) {
        const matches = typeof patch.find === 'string'
          ? contents.split(patch.find).length - 1
          : (contents.match(patch.find) || []).length;
        if (matches === 0) {
          throw new Error(`Source patch "${patch.name}" found no match in ${filePath}`);
        }
        contents = typeof patch.find === 'string'
          ? contents.split(patch.find).join(patch.replace)
          : contents.replace(patch.find, patch.replace);
        applied.add(patch.name);
      }
      return { contents, loader: 'js' };
    });

    build.onEnd((result) => {
      if (result.errors.length > 0) return;
      const missing = SOURCE_PATCHES.filter((patch) => !applied.has(patch.name));
      if (missing.length > 0) {
        return {
          errors: missing.map((patch) => ({
            text: `Source patch "${patch.name}" was never applied (target file not bundled?)`,
          })),
        };
      }
    });
  },
};

/**
 * Packages Obsidian provides at runtime: not bundled, so the plugin shares
 * Obsidian's one instance of each. style-mod is not listed: it is bundled when
 * something imports it (vault-write-tools design.md, Decision 10; the merge
 * view went in change-highlights).
 */
const EXTERNALS = [
  'obsidian',
  'electron',
  '@codemirror/state',
  '@codemirror/view',
  // history, keymaps and commands of the chat input (codemirror-input Decision 2)
  '@codemirror/commands',
  // the chat input's note picker and auto-pairing (note-link-input)
  '@codemirror/autocomplete',
  '@codemirror/language',
  '@lezer/common',
  '@lezer/highlight',
  // Native FFI module, only loaded by the SDK's experimental in-process
  // transport. The plugin uses stdio/TCP, so it is never required at runtime.
  'koffi',
];

/** The esbuild options of the plugin bundle; tests build with them in memory. */
function buildOptions(isProduction = production) {
  return {
    entryPoints: ['src/main.ts'],
    bundle: true,
    external: EXTERNALS,
    format: 'cjs',
    target: 'es2018',
    // Licence notices of bundled code that carries no /*! comment for esbuild
    // to keep (diagnostics-logging, design.md "Licence notice").
    banner: {
      js: '/*! rotating-file-stream — MIT License — Copyright (c) 2015 Daniele Ricci — https://github.com/iccicci/rotating-file-stream/blob/master/LICENSE */\n'
        + '/*! Windows command-line quoting from cross-spawn 7.1.1 — MIT License — Copyright (c) 2018 Made With MOXY Lda — https://github.com/moxystudio/node-cross-spawn/blob/master/LICENSE */',
    },
    platform: 'node',
    define: { __COPILOT_SDK_CLI_VERSION__: JSON.stringify(sdkCliVersion()) },
    outfile: 'dist/main.js',
    sourcemap: isProduction ? false : 'inline',
    minify: isProduction,
    plugins: [patchDependencies],
    logLevel: 'info',
  };
}

async function build() {
  try {
    await esbuild.build(buildOptions());
    console.log('✓ Build complete');
  } catch (error) {
    console.error('Build failed:', error);
    process.exit(1);
  }
}

// Run only as a script; tests require this file for SOURCE_PATCHES.
if (require.main === module) build();

module.exports = { SOURCE_PATCHES, sdkCliVersion, EXTERNALS, buildOptions };
