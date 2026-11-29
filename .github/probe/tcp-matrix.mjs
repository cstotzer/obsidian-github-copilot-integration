// Bundles tcp-start.mjs with esbuild and the plugin's .cmd spawn patch, then
// runs it for path × env. Run from the repo root after `npm ci`.
//
// Patch source: build.js does not export SOURCE_PATCHES and this probe changes
// no existing file, so the one patch that matters here ("sdk: spawn Windows
// .cmd/.bat shims via cmd.exe") is DUPLICATED below. checkPatchInSync() fails
// the probe if build.js no longer contains the same find and replace text.
// The other SDK patch ("no process.env fallback") is a no-op here: every row
// passes an explicit env. The jsonrpc XDG_RUNTIME_DIR patch does not apply to TCP.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { firstLine, probeOut, saveLog, saveSection, summaryTable } from './lib.mjs';

const require = createRequire(join(process.cwd(), 'package.json'));
const esbuild = require('esbuild');

const CMD_PATCH = {
  name: 'sdk: spawn Windows .cmd/.bat shims via cmd.exe',
  file: /node_modules\/@microsoft\/copilot-sdk\/dist\/client\.js$/,
  find: 'this.cliProcess = spawn(this.resolvedCliPath, args, {',
  replaceLines: [
    'const _isWinCmd = process.platform === "win32" && /[.](cmd|bat)$/i.test(this.resolvedCliPath);',
    '        const _spawnCmd = _isWinCmd ? (process.env.ComSpec || "cmd.exe") : this.resolvedCliPath;',
    '        const _spawnArgs = _isWinCmd ? ["/c", this.resolvedCliPath, ...args] : args;',
    '        this.cliProcess = spawn(_spawnCmd, _spawnArgs, {',
  ],
};

function checkPatchInSync() {
  const buildJs = readFileSync('build.js', 'utf8');
  const missing = [CMD_PATCH.name, CMD_PATCH.find, ...CMD_PATCH.replaceLines.map((l) => l.trim())].filter((s) => !buildJs.includes(s));
  if (missing.length) throw new Error(`Duplicated patch is out of step with build.js; missing: ${missing.join(' | ')}`);
}

function patchPlugin(applied) {
  return {
    name: 'probe-cmd-patch',
    setup(build) {
      build.onLoad({ filter: /node_modules[\\/]@microsoft[\\/]copilot-sdk[\\/]dist[\\/]client\.js$/ }, (args) => {
        const filePath = args.path.replace(/\\/g, '/');
        if (!CMD_PATCH.file.test(filePath)) return undefined;
        const src = readFileSync(args.path, 'utf8');
        const n = src.split(CMD_PATCH.find).length - 1;
        if (n === 0) throw new Error(`Patch "${CMD_PATCH.name}" found no match in ${filePath}`);
        applied.count = n;
        return { contents: src.split(CMD_PATCH.find).join(CMD_PATCH.replaceLines.join('\n')), loader: 'js' };
      });
    },
  };
}

async function bundle(outfile, patched) {
  const applied = { count: 0 };
  await esbuild.build({
    entryPoints: ['.github/probe/tcp-start.mjs'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2018',
    external: ['koffi'],
    outfile,
    plugins: patched ? [patchPlugin(applied)] : [],
    logLevel: 'warning',
  });
  if (patched && applied.count === 0) throw new Error('Patch was never applied');
  return applied.count;
}

function runRow(bundlePath, cliPath, envName) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [bundlePath, cliPath, envName], { cwd: process.env.RUNNER_TEMP || process.cwd() });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const line = stdout.split(/\r?\n/).find((l) => l.startsWith('PROBE_RESULT '));
      let result = null;
      try { result = line ? JSON.parse(line.slice('PROBE_RESULT '.length)) : null; } catch { /* malformed */ }
      resolve({ exitCode: code, wallMs: Date.now() - started, result, stdout, stderr });
    });
  });
}

checkPatchInSync();
const patchedBundle = join(probeOut, 'tcp-start.patched.cjs');
const plainBundle = join(probeOut, 'tcp-start.unpatched.cjs');
const patchMatches = await bundle(patchedBundle, true);
await bundle(plainBundle, false);

const parensShim = 'C:\\probe\\Program Files (x86)\\copilot\\copilot.cmd';
const paths = [
  { label: 'npm native copilot.exe', path: process.env.NPM_COPILOT_EXE },
  { label: 'WinGet entry point', path: process.env.WINGET_COPILOT },
  { label: '.cmd shim, parentheses folder', path: parensShim },
];
const rows = [];
for (const p of paths) {
  for (const envName of ['plugin-current', 'full']) rows.push({ ...p, envName, bundle: 'patched' });
}
// Control row: the same .cmd shim with the unpatched SDK (what an SDK update without the patch would do).
rows.push({ label: '.cmd shim, parentheses folder', path: parensShim, envName: 'plugin-current', bundle: 'unpatched' });

const results = [];
for (const row of rows) {
  if (!row.path) {
    results.push({ ...row, skipped: 'path not found by an earlier step' });
    continue;
  }
  const r = await runRow(row.bundle === 'patched' ? patchedBundle : plainBundle, row.path, row.envName);
  saveLog(`tcp-${results.length}-${row.envName}-${row.bundle}`, `${row.label}: ${row.path}\nexit ${r.exitCode}\n--- stdout ---\n${r.stdout}\n--- stderr ---\n${r.stderr}`);
  results.push({ ...row, ...r });
}

saveSection('tcp', { sdk: '2.0.4', patchMatches, patchSource: 'duplicated in tcp-matrix.mjs, checked against build.js', firewallPrompt: 'untested: hosted runners show no Windows Defender Firewall prompt', results });

const excerpt = (s) => (s || '').trim().split(/\r?\n/).slice(-6).join('\n');
summaryTable(
  'TCP transport (RuntimeConnection.forSpawnedTcp, mode coding-agent)',
  results.map((r) => ({
    path: `${r.label}: ${r.path ?? ''}`,
    env: r.envName,
    sdk: r.bundle,
    'start ms': r.result?.startMs ?? '',
    'auth status / error': r.skipped || (r.result ? (r.result.error ? `ERROR: ${r.result.error}` : JSON.stringify(r.result.authStatus)) : `no result (exit ${r.exitCode})`),
    'CLI stderr (last lines)': excerpt(r.result?.stderr || r.stderr),
  })),
  null,
  `SDK 2.0.4 bundled with esbuild; "patched" applies the plugin's .cmd patch (${patchMatches} match). env "plugin-current" = copy of getCopilotCliEnvironment() (src/main.ts), "full" = runner process.env. Firewall prompt: untested (none on hosted runners).`,
);
