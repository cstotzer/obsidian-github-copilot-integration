// The OS process table for the leftover sweep (runtime-connection "A CLI left
// behind by an earlier instance is ended"; design.md of runtime-crash-recovery,
// Decision 6; ADR 0018). Every command runs through execFile with an argument
// array and a 5 s timeout: no shell parses it.

import { execFile as nodeExecFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Log } from '../../core/diagnostics/logger';
import type { ProcessInfo, ProcessTable } from '../../core/ports/processes';

export const PROCESS_LOOKUP_TIMEOUT_MS = 5000;
/** POSIX: how long a process gets after SIGTERM before SIGKILL. */
export const KILL_GRACE_MS = 2000;
/** POSIX: how often endTree() checks whether the process is gone. */
export const KILL_POLL_MS = 100;

type ExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; windowsHide?: boolean; env?: Record<string, string | undefined> },
) => Promise<{ stdout: string; stderr?: string }>;

interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
}

export interface ProcessTableOptions {
  platform: string;
  log: Log;
  execFile?: ExecFile;
  /** `process.kill`; signal 0 tests whether the process still runs. */
  kill?: (pid: number, signal: string | number) => unknown;
  timers?: Timers;
}

/** `ps -o lstart=` is fixed width: "Sun Nov 29 22:28:59 2026" (with LC_ALL=C). */
const PS_LINE = /^(\w{3} \w{3} [ \d]\d \d\d:\d\d:\d\d \d{4})\s+(.+)$/;

function toIso(text: string): string | null {
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export class NodeProcessTable implements ProcessTable {
  private readonly execFile: ExecFile;
  private readonly kill: (pid: number, signal: string | number) => unknown;
  private readonly timers: Timers;

  constructor(private readonly options: ProcessTableOptions) {
    this.execFile = options.execFile ?? (promisify(nodeExecFile) as unknown as ExecFile);
    this.kill = options.kill ?? ((pid, signal) => process.kill(pid, signal));
    this.timers = options.timers ?? { setTimeout: (callback, ms) => setTimeout(callback, ms) };
  }

  lookup(pid: number): Promise<ProcessInfo | 'gone'> {
    return this.options.platform === 'win32' ? this.lookupWindows(pid) : this.lookupPosix(pid);
  }

  async endTree(pid: number): Promise<void> {
    if (this.options.platform === 'win32') {
      // /T: the whole tree, so a .cmd shim's copilot.exe and the CLI's MCP servers go too.
      await this.execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: PROCESS_LOOKUP_TIMEOUT_MS, windowsHide: true });
      return;
    }
    // One process, not a group: the SDK does not spawn the CLI detached (Decision 6).
    try {
      this.kill(pid, 'SIGTERM');
    } catch {
      return;
    }
    // Checked every KILL_POLL_MS, so a process that ends at once does not hold up the start.
    for (let waited = 0; waited < KILL_GRACE_MS; waited += KILL_POLL_MS) {
      await new Promise<void>((resolve) => this.timers.setTimeout(resolve, KILL_POLL_MS));
      if (!this.isRunning(pid)) return;
    }
    try {
      this.kill(pid, 'SIGKILL');
    } catch {
      // It ended between the check and the kill.
    }
  }

  /** Signal 0: true while the process exists. */
  private isRunning(pid: number): boolean {
    try {
      this.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  private async lookupPosix(pid: number): Promise<ProcessInfo | 'gone'> {
    let stdout: string;
    try {
      // LC_ALL=C: an English, fixed-width lstart; -ww: the full comm (macOS: the full path).
      ({ stdout } = await this.execFile('ps', ['-ww', '-o', 'lstart=,comm=', '-p', String(pid)], {
        timeout: PROCESS_LOOKUP_TIMEOUT_MS,
        env: { ...process.env, LC_ALL: 'C' },
      }));
    } catch (error) {
      // ps exits 1 when no process has that id.
      if ((error as { code?: unknown }).code === 1) return 'gone';
      throw error;
    }
    const line = stdout.split(/\r?\n/).find((l) => l.trim() !== '')?.trim();
    if (!line) return 'gone';
    const match = PS_LINE.exec(line);
    if (match) return { image: match[2].trim(), startedAt: toIso(match[1]) };
    return { image: line.split(/\s+/).pop() ?? line, startedAt: null };
  }

  private async lookupWindows(pid: number): Promise<ProcessInfo | 'gone'> {
    const { stdout } = await this.execFile('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      timeout: PROCESS_LOOKUP_TIMEOUT_MS,
      windowsHide: true,
    });
    const first = stdout.split(/\r?\n/).find((l) => l.startsWith('"'));
    if (!first) return 'gone'; // "INFO: No tasks are running which match the specified criteria."
    const image = /^"([^"]*)"/.exec(first)?.[1] ?? '';
    // tasklist has no start time; PowerShell gives it (Decision 6). Unreadable → null → keep.
    let startedAt: string | null = null;
    try {
      const { stdout: time } = await this.execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`],
        { timeout: PROCESS_LOOKUP_TIMEOUT_MS, windowsHide: true },
      );
      startedAt = toIso(time.trim());
    } catch (error) {
      this.options.log.debug(`Could not read the start time of pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { image, startedAt };
  }
}
