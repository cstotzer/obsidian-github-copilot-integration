// The Windows environment for the CLI: Obsidian's process environment with
// `Path` rebuilt from the registry at each start (runtime-connection; ADR 0017;
// design.md of cli-environment-and-discovery, Decision 4). `reg.exe` runs
// without a shell, so the quoting bug of the old PowerShell lookup can't recur.

import { execFile as nodeExecFile } from 'child_process';
import { promisify } from 'util';
import type { Log } from '../../core/diagnostics/logger';
import type { EnvironmentResolution, EnvironmentSource } from '../../core/ports/environment';
import { envGet, pathEntries, pathKey, type Environment } from '../../core/runtime/environment';

export const HKCU = 'HKCU\\Environment';
export const HKLM = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment';
const REG_TIMEOUT_MS = 10_000;
const VALUE_LINE = /^\s+Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/i;

type ExecFile = (file: string, args: string[], options: { windowsHide: boolean; timeout: number }) => Promise<{ stdout: string; stderr: string }>;

export interface WindowsRegistryEnvironmentOptions {
  log: Log;
  processEnv?: Environment;
  execFile?: ExecFile;
  now?: () => number;
}

function processEnvironment(): Environment {
  const env: Environment = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  return env;
}

const norm = (entry: string) => entry.replace(/\\+$/, '').toLowerCase();

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class WindowsRegistryEnvironment implements EnvironmentSource {
  constructor(private readonly options: WindowsRegistryEnvironmentOptions) {}

  async resolve(): Promise<EnvironmentResolution> {
    const o = this.options;
    const processEnv = o.processEnv ?? processEnvironment();
    const now = o.now ?? (() => Date.now());
    const began = now();
    const execFile = o.execFile ?? (promisify(nodeExecFile) as unknown as ExecFile);
    const reg = `${envGet(processEnv, 'SystemRoot', 'win32') ?? 'C:\\Windows'}\\System32\\reg.exe`;

    const read = async (hive: string): Promise<{ ok: true; value: string } | { ok: false; error: string }> => {
      try {
        const { stdout } = await execFile(reg, ['query', hive, '/v', 'Path'], { windowsHide: true, timeout: REG_TIMEOUT_MS });
        for (const line of stdout.split(/\r?\n/)) {
          const match = line.match(VALUE_LINE);
          if (match) return { ok: true, value: match[1] };
        }
        return { ok: true, value: '' };
      } catch (error) {
        // Exit code 1: the key or value does not exist; that counts as empty.
        if ((error as { code?: unknown }).code === 1) return { ok: true, value: '' };
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    };

    const [machine, user] = [await read(HKLM), await read(HKCU)];
    if (!machine.ok && !user.ok) {
      return { ok: false, source: 'windows-registry', reason: `the registry Path could not be read: ${machine.error}`, durationMs: now() - began };
    }
    for (const [name, result] of [['machine', machine], ['user', user]] as const) {
      if (!result.ok) o.log.warn(`Registry Path could not be read (${name}): ${result.error}`);
    }

    const ownEntries = pathEntries(processEnv, 'win32');
    const expand = (entry: string) => entry.replace(/%([^%;]+)%/g, (whole, name: string) => envGet(processEnv, name, 'win32') ?? whole);
    const decode = (entry: string): string | null => {
      if (!entry.includes('\uFFFD')) return entry;
      // reg.exe prints in the OEM code page: a non-ASCII entry can come back garbled.
      const pattern = new RegExp(`^${entry.split(/\uFFFD+/).map(escapeRegExp).join('.+?')}$`, 'i');
      const match = ownEntries.find((own) => pattern.test(own));
      if (match) return match;
      o.log.warn('Dropped a registry Path entry that could not be decoded');
      return null;
    };

    const merged: string[] = [];
    const add = (entry: string | null) => {
      if (entry === null || entry.trim() === '') return;
      if (!merged.some((m) => norm(m) === norm(entry))) merged.push(entry);
    };
    for (const result of [machine, user]) {
      if (!result.ok) continue;
      for (const raw of result.value.split(';')) add(decode(expand(raw)));
    }
    for (const own of ownEntries) add(own);

    return {
      ok: true,
      source: 'windows-registry',
      env: { ...processEnv, [pathKey(processEnv, 'win32')]: merged.join(';') },
      durationMs: now() - began,
    };
  }
}
