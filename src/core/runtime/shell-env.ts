// Reading the login shell's environment, the pure part (runtime-connection;
// design.md of cli-environment-and-discovery, Decision 3). Modelled on VS
// Code's shellEnv.ts: one interactive login shell run that prints `env`
// between two random markers. src/adapters/node/login-shell-env.ts spawns it.

import type { Environment } from './environment';

export const SHELL_ENV_TIMEOUT_MS = 10_000;

/** stdout beyond this is an error: no environment is that large. */
export const SHELL_ENV_MAX_OUTPUT = 4 * 1024 * 1024;

const UNSUPPORTED = new Set(['pwsh', 'nu', 'xonsh']);

export type ShellInvocation =
  | { unsupported?: false; name: string; file: string; args: string[] }
  | { unsupported: true; name: string; reason: string };

function shellName(shellPath: string): string {
  const base = shellPath.split(/[\\/]/).pop() ?? shellPath;
  return base.replace(/\.exe$/i, '');
}

/** `$SHELL` when it is an absolute path; otherwise /bin/zsh on macOS and /bin/bash elsewhere. */
export function defaultShell(shell: string | undefined, platform: string): string {
  if (shell && shell.startsWith('/')) return shell;
  return platform === 'darwin' ? '/bin/zsh' : '/bin/bash';
}

/** The command the shell runs: the environment between two markers, NUL-separated when `env -0` works. */
export function shellCommand(marker: string): string {
  return `printf '%s' '${marker}'; env -0 || env; printf '%s' '${marker}'`;
}

/** File and arguments for `shellPath`: `-ic` for tcsh and csh, `-i -l -c` for the others. */
export function shellInvocation(shellPath: string, marker: string): ShellInvocation {
  const name = shellName(shellPath);
  if (UNSUPPORTED.has(name)) return { unsupported: true, name, reason: `shell ${name} is not supported` };
  const command = shellCommand(marker);
  const args = name === 'tcsh' || name === 'csh' ? ['-ic', command] : ['-i', '-l', '-c', command];
  return { name, file: shellPath, args };
}

/** A new marker per run; `randomHex` returns 16 hex digits. */
export function newMarker(randomHex: () => string): string {
  const hex = randomHex();
  if (!/^[0-9a-f]{16}$/.test(hex)) throw new Error('marker needs 16 hex digits');
  return `__COPILOT_AGENTS_ENV_${hex}__`;
}

export type ShellParse = { ok: true; env: Environment } | { ok: false; reason: string };

const NAME_LINE = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** The environment between the first and the last marker. The shell's exit code doesn't matter. */
export function parseShellOutput(stdout: string, marker: string): ShellParse {
  const first = stdout.indexOf(marker);
  const last = stdout.lastIndexOf(marker);
  if (first < 0 || last === first) return { ok: false, reason: 'the shell printed no environment' };
  const body = stdout.slice(first + marker.length, last);
  const env: Environment = {};
  if (body.includes('\0')) {
    for (const item of body.split('\0')) {
      const eq = item.indexOf('=');
      if (eq > 0) env[item.slice(0, eq)] = item.slice(eq + 1);
    }
    return { ok: true, env };
  }
  // Plain `env` (e.g. busybox): a line without NAME= continues the previous value. Best effort.
  let previous: string | null = null;
  for (const line of body.split('\n')) {
    if (NAME_LINE.test(line)) {
      const eq = line.indexOf('=');
      previous = line.slice(0, eq);
      env[previous] = line.slice(eq + 1);
    } else if (previous !== null && line !== '') {
      env[previous] += `\n${line}`;
    }
  }
  return { ok: true, env };
}
