// Spawns `<shim> --version` from the two prefix folders (spaces, parentheses)
// in six ways and records exit code, first stdout line, error code and message.
// argv-echo.cmd, in the same folder, shows whether arguments arrive intact.
//
//   (a) spawn(path, args) directly — EINVAL expected since Node's CVE-2024-27980 fix
//   (b) the plugin's build patch: spawn(ComSpec || 'cmd.exe', ['/c', path, ...args])
//   (c) spawn('"path"', args, { shell: true })
//   (d) cmd.exe /d /s /c "\"path\" args" with windowsVerbatimArguments: true
//   (e) cross-spawn 7.0.6 (installed in $PROBE_DEPS only, not in package.json)
//   (f) the native copilot.exe from that prefix, spawned directly
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { firstLine, saveSection, summaryTable } from './lib.mjs';

const FOLDERS = ['C:\\probe\\dir with spaces', 'C:\\probe\\Program Files (x86)\\copilot'];
const SPACE_ARGS = ['--log-dir', 'C:\\probe\\log dir'];
const TIMEOUT_MS = 60_000;

let crossSpawn;
let crossSpawnError = null;
try {
  crossSpawn = createRequire(join(process.env.PROBE_DEPS || '.', 'package.json'))('cross-spawn');
} catch (err) {
  crossSpawnError = err;
}

const quote = (a) => (/[\s"&()<>^|]/.test(a) ? `"${a}"` : a);

const methods = {
  a: (p, args) => spawn(p, args),
  // Same as build.js "sdk: spawn Windows .cmd/.bat shims via cmd.exe".
  b: (p, args) => spawn(process.env.ComSpec || 'cmd.exe', ['/c', p, ...args]),
  c: (p, args) => spawn(`"${p}"`, args, { shell: true }),
  d: (p, args) => spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[`"${p}"`, ...args.map(quote)].join(' ')}"`], { windowsVerbatimArguments: true }),
  e: (p, args) => {
    if (!crossSpawn) throw Object.assign(new Error(`cross-spawn not installed: ${crossSpawnError?.message}`), { code: 'PROBE_NO_CROSS_SPAWN' });
    return crossSpawn(p, args);
  },
  f: (p, args) => spawn(p, args),
};

function run(method, path, args) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    try {
      child = methods[method](path, args);
    } catch (err) {
      resolve({ exitCode: null, stdout: '', stderr: '', errorCode: err.code ?? null, errorMessage: err.message, thrownSync: true, ms: Date.now() - started });
      return;
    }
    let stdout = '';
    let stderr = '';
    let error = null;
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', (err) => (error = err));
    const timer = setTimeout(() => { child.kill(); error ??= { code: 'PROBE_TIMEOUT', message: `no exit after ${TIMEOUT_MS} ms` }; }, TIMEOUT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout, stderr, errorCode: error?.code ?? null, errorMessage: error?.message ?? null, thrownSync: false, ms: Date.now() - started });
    });
  });
}

function nativeExe(folder) {
  const nested = join(folder, 'node_modules', '@github', 'copilot', 'node_modules', '@github', 'copilot-win32-x64', 'copilot.exe');
  const hoisted = join(folder, 'node_modules', '@github', 'copilot-win32-x64', 'copilot.exe');
  return existsSync(nested) ? nested : hoisted;
}

const results = [];
for (const folder of FOLDERS) {
  const shim = join(folder, 'copilot.cmd');
  const echo = join(folder, 'argv-echo.cmd');
  const exe = nativeExe(folder);
  for (const m of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const target = m === 'f' ? exe : shim;
    const variants = [['--version']];
    if (['b', 'd', 'e', 'f'].includes(m)) variants.push(['--version', ...SPACE_ARGS]);
    for (const args of variants) {
      const r = await run(m, target, args);
      const row = { folder, case: m, target, args, ...r, firstStdout: firstLine(r.stdout), argvEcho: null, argvIntact: null };
      // Same method against argv-echo.cmd: which arguments the shim actually receives.
      if (m !== 'f') {
        const e = await run(m, echo, args);
        let received = null;
        try { received = JSON.parse(firstLine(e.stdout)); } catch { /* not JSON */ }
        row.argvEcho = { exitCode: e.exitCode, stdout: firstLine(e.stdout), stderr: firstLine(e.stderr), errorCode: e.errorCode, received };
        row.argvIntact = received ? JSON.stringify(received) === JSON.stringify(args) : false;
      }
      results.push(row);
    }
  }
}

saveSection('spawn', { node: process.version, comspec: process.env.ComSpec, crossSpawn: '7.0.6', results });
summaryTable(
  'Spawn matrix (.cmd shim and native exe in paths with spaces and parentheses)',
  results.map((r) => ({
    folder: r.folder,
    case: r.case,
    args: r.args.join(' '),
    exit: r.exitCode,
    'first stdout': r.firstStdout,
    error: r.errorCode ? `${r.errorCode}: ${r.errorMessage}` : '',
    'stderr (first line)': firstLine(r.stderr),
    'argv intact': r.argvIntact,
    'argv received': r.argvEcho ? (r.argvEcho.received ? JSON.stringify(r.argvEcho.received) : `${r.argvEcho.exitCode} ${r.argvEcho.errorCode ?? ''} ${r.argvEcho.stderr || r.argvEcho.stdout}`) : '',
  })),
  null,
  `Node ${process.version}. Cases: (a) spawn direct, (b) plugin patch \`cmd.exe /c path args\`, (c) shell:true with quoted path, (d) \`cmd.exe /d /s /c "\\"path\\" args"\` verbatim, (e) cross-spawn 7.0.6, (f) native copilot.exe. "argv intact" runs the same method against argv-echo.cmd in the same folder.`,
);
