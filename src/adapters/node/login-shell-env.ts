// The login shell's environment on macOS and Linux (runtime-connection; ADR
// 0017; design.md of cli-environment-and-discovery, Decision 3). One
// interactive login shell run per CLI start, as its own process group, killed
// with the group after 10 s. Obsidian's own process.env is never changed.

import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'child_process';
import { randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { homedir } from 'os';
import type { Log } from '../../core/diagnostics/logger';
import type { EnvironmentResolution, EnvironmentSource } from '../../core/ports/environment';
import { GUARD_VARIABLES, RESOLVING_MARKER, isDenied, type Environment } from '../../core/runtime/environment';
import {
  SHELL_ENV_MAX_OUTPUT,
  SHELL_ENV_TIMEOUT_MS,
  defaultShell,
  newMarker,
  parseShellOutput,
  shellInvocation,
} from '../../core/runtime/shell-env';

/** The part of a spawned child the adapter uses. */
interface ShellChild {
  readonly pid?: number;
  readonly stdout: NodeJS.EventEmitter | null;
  readonly stderr: NodeJS.EventEmitter | null;
  on(event: 'close', listener: (code: number | null, signal: string | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface LoginShellEnvironmentOptions {
  log: Log;
  platform?: string;
  processEnv?: Environment;
  home?: string;
  spawn?: (file: string, args: string[], options: SpawnOptions) => ShellChild;
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  timers?: { setTimeout(callback: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
  now?: () => number;
  randomHex?: () => string;
  fileExists?: (file: string) => boolean;
}

const STDERR_DETAIL = 200;

function processEnvironment(): Environment {
  const env: Environment = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  return env;
}

export class LoginShellEnvironment implements EnvironmentSource {
  constructor(readonly options: LoginShellEnvironmentOptions) {}

  resolve(): Promise<EnvironmentResolution> {
    const o = this.options;
    const platform = o.platform ?? process.platform;
    const processEnv = o.processEnv ?? processEnvironment();
    const exists = o.fileExists ?? existsSync;
    const now = o.now ?? (() => Date.now());
    const began = now();

    let shellPath = defaultShell(processEnv.SHELL, platform);
    if (!exists(shellPath)) shellPath = defaultShell(undefined, platform);
    const marker = newMarker(o.randomHex ?? (() => randomBytes(8).toString('hex')));
    const invocation = shellInvocation(shellPath, marker);
    const fail = (reason: string, stderr = ''): EnvironmentResolution => {
      const detail = stderr.trim().slice(0, STDERR_DETAIL);
      const text = `Login shell environment failed (${reason}); using Obsidian's environment with the known install folders`;
      if (detail) o.log.warn(text, detail);
      else o.log.warn(text);
      return { ok: false, source: 'login-shell', shell: invocation.name, reason, durationMs: now() - began };
    };
    if (invocation.unsupported) return Promise.resolve(fail(invocation.reason));

    // The shell gets Obsidian's environment without its Electron and Node
    // controls, plus the guards and the marker.
    const env: Environment = {};
    for (const [key, value] of Object.entries(processEnv)) {
      if (!isDenied(key, platform) || key === RESOLVING_MARKER) env[key] = value;
    }
    Object.assign(env, GUARD_VARIABLES);

    o.log.debug(`Resolving login shell environment: ${invocation.file} ${invocation.args.slice(0, -1).join(' ')}`);
    const spawn = o.spawn ?? ((file: string, args: string[], options: SpawnOptions) => nodeSpawn(file, args, options) as ChildProcess);
    const kill = o.kill ?? ((pid: number, signal: NodeJS.Signals) => { process.kill(pid, signal); });
    const timers = o.timers ?? {
      setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
      clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };

    return new Promise((resolve) => {
      let child: ShellChild;
      try {
        child = spawn(invocation.file, invocation.args, {
          cwd: o.home ?? homedir(),
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          // Its own process group: the kill on timeout also reaches what the rc files started.
          detached: true,
        });
      } catch (error) {
        resolve(fail(`the login shell could not be started: ${error instanceof Error ? error.message : String(error)}`));
        return;
      }

      let settled = false;
      const chunks: Buffer[] = [];
      let size = 0;
      let stderr = '';
      const killGroup = () => {
        const pid = child.pid;
        if (pid === undefined) return;
        try {
          kill(-pid, 'SIGKILL');
        } catch {
          try { kill(pid, 'SIGKILL'); } catch { /* already gone */ }
        }
      };
      const finish = (result: () => EnvironmentResolution) => {
        if (settled) return;
        settled = true;
        timers.clearTimeout(timer);
        resolve(result());
      };
      const timer = timers.setTimeout(() => {
        killGroup();
        finish(() => fail(`the login shell took longer than ${SHELL_ENV_TIMEOUT_MS / 1000} s`, stderr));
      }, SHELL_ENV_TIMEOUT_MS);

      child.stdout?.on('data', (data: Buffer) => {
        size += data.length;
        if (size > SHELL_ENV_MAX_OUTPUT) {
          killGroup();
          finish(() => fail('the login shell printed more than 4 MB'));
          return;
        }
        chunks.push(data);
      });
      child.stderr?.on('data', (data: Buffer) => {
        if (stderr.length < STDERR_DETAIL) stderr += data.toString();
      });
      child.on('error', (error: Error) => {
        finish(() => fail(`the login shell could not be started: ${error.message}`));
      });
      child.on('close', () => {
        finish(() => {
          // The exit code is ignored: rc files often make the shell exit non-zero.
          const parsed = parseShellOutput(Buffer.concat(chunks).toString('utf8'), marker);
          if (!parsed.ok) return fail(parsed.reason, stderr);
          return { ok: true, source: 'login-shell', shell: invocation.name, env: parsed.env, durationMs: now() - began };
        });
      });
    });
  }
}
