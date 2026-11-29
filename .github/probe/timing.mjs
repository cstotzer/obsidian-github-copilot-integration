// Times the registry PATH lookup: the exact PowerShell command from
// getCopilotCliPath() in src/main.ts (run through child_process.exec like the
// plugin, so cmd.exe → Windows PowerShell 5.1), and `reg query` on the User and
// Machine Environment keys. Five runs each; median and maximum.
import { exec } from 'node:child_process';
import { firstLine, saveSection, summaryTable } from './lib.mjs';

const RUNS = 5;

// Copied from getCopilotCliPath() in src/main.ts (release/1.5, d86a725).
const psCmd = [
  '$u=[System.Environment]::GetEnvironmentVariable("Path","User")',
  '$m=[System.Environment]::GetEnvironmentVariable("Path","Machine")',
  '$env:PATH="$u;$m"',
  '(Get-Command copilot -ErrorAction SilentlyContinue).Source',
].join(';');

// Not the plugin's command: the same script with single quotes inside, so the
// outer "..." survives cmd.exe. Timed to show what a working lookup costs.
const psCmdSingle = psCmd.replace(/"/g, "'");

const commands = [
  { label: 'PowerShell 5.1 lookup (plugin)', cmd: `powershell -NoProfile -NonInteractive -Command "${psCmd}"`, timeout: 8000 },
  { label: 'PowerShell 5.1 lookup, single-quoted variant (not the plugin)', cmd: `powershell -NoProfile -NonInteractive -Command "${psCmdSingle}"`, timeout: 8000 },
  { label: 'reg query HKCU\\Environment', cmd: 'reg query HKCU\\Environment /v Path', timeout: 8000 },
  { label: 'reg query HKLM Session Manager\\Environment', cmd: 'reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment" /v Path', timeout: 8000 },
];

const once = (cmd, timeout) => new Promise((resolve) => {
  const t0 = process.hrtime.bigint();
  exec(cmd, { timeout }, (err, stdout, stderr) => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    resolve({ ms: Math.round(ms), exitCode: err ? (err.code ?? null) : 0, killed: err?.killed ?? false, stdout: firstLine(stdout), stderr: (stderr || '').trim().slice(0, 2000) });
  });
});

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const results = [];
for (const c of commands) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await once(c.cmd, c.timeout));
  const ms = runs.map((r) => r.ms);
  results.push({ label: c.label, command: c.cmd, runs, medianMs: median(ms), maxMs: Math.max(...ms), minMs: Math.min(...ms) });
}

saveSection('timing', { runs: RUNS, results });
summaryTable(
  'Registry PATH lookup timing',
  results.map((r) => ({ command: r.label, 'runs (ms)': r.runs.map((x) => x.ms).join(', '), median: r.medianMs, max: r.maxMs, exit: r.runs.map((x) => x.exitCode).join(', '), 'first result': r.runs[0].stdout || r.runs[0].stderr, 'timed out': r.runs.filter((x) => x.killed).length })),
  null,
  `${RUNS} runs each through child_process.exec (cmd.exe). The plugin's lookup has an 8000 ms timeout.`,
);
