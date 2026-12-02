// File checks for CLI discovery (runtime-connection; design.md of
// cli-environment-and-discovery, Decisions 7 and 8): executable files, symlink
// targets (the npm loader), .npmrc, /.flatpak-info and musl.

import { constants, promises as fsp, readdirSync } from 'fs';
import type { FileCheck, FileProbe } from '../../core/ports/environment';

type ProcessReport = { header?: { glibcVersionRuntime?: string } } | undefined;

/** musl when the process report has no glibc version; without a report, /lib/ld-musl-* decides. */
export function isMuslFrom(input: { platform: string; report: ProcessReport; libEntries: readonly string[] }): boolean {
  if (input.platform !== 'linux') return false;
  if (input.report?.header) return input.report.header.glibcVersionRuntime === undefined;
  return input.libEntries.some((entry) => entry.startsWith('ld-musl-'));
}

export class NodeFileProbe implements FileProbe {
  private readonly platform: string;

  constructor(options: { platform?: string } = {}) {
    this.platform = options.platform ?? process.platform;
  }

  async checkExecutable(path: string): Promise<FileCheck> {
    try {
      const stat = await fsp.stat(path);
      if (!stat.isFile()) return 'missing';
    } catch {
      return 'missing';
    }
    if (this.platform === 'win32') return 'found';
    try {
      await fsp.access(path, constants.X_OK);
      return 'found';
    } catch {
      return 'not-executable';
    }
  }

  async realpath(path: string): Promise<string | null> {
    try {
      return await fsp.realpath(path);
    } catch {
      return null;
    }
  }

  async readText(path: string): Promise<string | null> {
    try {
      return await fsp.readFile(path, 'utf8');
    } catch {
      return null;
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await fsp.access(path);
      return true;
    } catch {
      return false;
    }
  }

  async listDir(path: string): Promise<{ name: string; mtimeMs: number; isDirectory: boolean }[]> {
    let names: string[];
    try {
      names = await fsp.readdir(path);
    } catch {
      return [];
    }
    const entries: { name: string; mtimeMs: number; isDirectory: boolean }[] = [];
    for (const name of names) {
      try {
        const stat = await fsp.stat(`${path}${this.platform === 'win32' ? '\\' : '/'}${name}`);
        entries.push({ name, mtimeMs: stat.mtimeMs, isDirectory: stat.isDirectory() });
      } catch {
        // gone between readdir and stat
      }
    }
    return entries;
  }

  isMusl(): boolean {
    if (this.platform !== 'linux') return false;
    let report: ProcessReport;
    try {
      report = (process.report?.getReport() as ProcessReport) ?? undefined;
    } catch {
      report = undefined;
    }
    let libEntries: string[] = [];
    if (!report?.header) {
      try { libEntries = readdirSync('/lib'); } catch { libEntries = []; }
    }
    return isMuslFrom({ platform: this.platform, report, libEntries });
  }
}
