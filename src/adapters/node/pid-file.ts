// The PID file of the CLIs the plugin started (runtime-connection "A CLI left
// behind by an earlier instance is ended"; design.md of runtime-crash-recovery,
// Decision 6; ADR 0018). Next to the default log file, outside the vault, one per
// vault. Each write is a temp file plus a rename; calls run one after the other.

import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import type { Log } from '../../core/diagnostics/logger';
import type { PidFile, PidRecord } from '../../core/ports/processes';

/** `<default log file without .log>.cli-pids.json`, in the same folder. */
export function pidFilePath(defaultLogFilePath: string): string {
  return defaultLogFilePath.replace(/\.log$/i, '') + '.cli-pids.json';
}

export interface PidFileFs {
  readFile(file: string, encoding: 'utf8'): Promise<string>;
  writeFile(file: string, data: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  mkdir(dir: string, options: { recursive: true }): Promise<unknown>;
}

const FORMAT_VERSION = 1;

function isRecord(value: unknown): value is PidRecord {
  const r = value as Partial<PidRecord> | null;
  return typeof r === 'object' && r !== null
    && Number.isInteger(r.pid) && typeof r.startedAt === 'string' && typeof r.image === 'string'
    && typeof r.cliPath === 'string' && typeof r.vaultId === 'string';
}

export class JsonPidFile implements PidFile {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly fs: PidFileFs;

  constructor(
    private readonly file: string,
    private readonly log: Log,
    fsOps?: PidFileFs,
  ) {
    this.fs = fsOps ?? (fsp as unknown as PidFileFs);
  }

  read(): Promise<PidRecord[] | null> {
    return this.serial(async () => {
      const entries = await this.load();
      if (entries) this.log.debug(`Copilot CLI PID file: read ${entries.length} entries`);
      return entries;
    });
  }

  add(record: PidRecord): Promise<void> {
    return this.serial(async () => {
      const entries = (await this.load()) ?? [];
      await this.save([...entries.filter((e) => e.pid !== record.pid), record]);
      this.log.debug(`Copilot CLI PID file: added pid ${record.pid}`);
    });
  }

  remove(pid: number): Promise<void> {
    return this.serial(async () => {
      const entries = (await this.load()) ?? [];
      await this.save(entries.filter((e) => e.pid !== pid));
      this.log.debug(`Copilot CLI PID file: removed pid ${pid}`);
    });
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** The entries; [] when the file doesn't exist; null (and a warn) when it can't be read. */
  private async load(): Promise<PidRecord[] | null> {
    let text: string;
    try {
      text = await this.fs.readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') return [];
      this.log.warn('Copilot CLI PID file could not be read', error);
      return null;
    }
    try {
      const data = JSON.parse(text) as { version?: unknown; entries?: unknown };
      if (data.version !== FORMAT_VERSION || !Array.isArray(data.entries) || !data.entries.every(isRecord)) {
        throw new Error(`unexpected content in ${path.basename(this.file)}`);
      }
      return data.entries;
    } catch (error) {
      this.log.warn('Copilot CLI PID file could not be read', error);
      return null;
    }
  }

  private async save(entries: PidRecord[]): Promise<void> {
    const temp = `${this.file}.tmp-${process.pid}-${Date.now()}`;
    try {
      await this.fs.mkdir(path.dirname(this.file), { recursive: true });
      await this.fs.writeFile(temp, JSON.stringify({ version: FORMAT_VERSION, entries }, null, 2));
      await this.fs.rename(temp, this.file);
    } catch (error) {
      this.log.warn('Copilot CLI PID file could not be written', error);
    }
  }
}
