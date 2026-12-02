// Ports for the CLI environment and discovery (runtime-connection; design.md
// of cli-environment-and-discovery, Decision 1). Implemented in
// src/adapters/node/ (login shell, registry, files) and src/adapters/obsidian/
// (secret storage).

import type { Environment } from '../runtime/environment';

export type EnvironmentSourceKind = 'login-shell' | 'windows-registry' | 'process';

/** What one environment lookup gave: the variables, or why it failed. */
export type EnvironmentResolution =
  | { ok: true; source: EnvironmentSourceKind; env: Environment; durationMs: number; shell?: string }
  | { ok: false; source: EnvironmentSourceKind; reason: string; durationMs: number; shell?: string };

/** Reads the environment for one CLI start (login shell on macOS and Linux, registry Path on Windows). */
export interface EnvironmentSource {
  resolve(): Promise<EnvironmentResolution>;
}

export type FileCheck = 'found' | 'missing' | 'not-executable';

export interface FileProbe {
  /** A regular file, executable on POSIX. */
  checkExecutable(path: string): Promise<FileCheck>;
  /** The path with symlinks resolved; null when it can't be read. */
  realpath(path: string): Promise<string | null>;
  /** The file's text; null when it can't be read. */
  readText(path: string): Promise<string | null>;
  exists(path: string): Promise<boolean>;
  /** The entries of a folder; an empty list when it can't be read. */
  listDir(path: string): Promise<{ name: string; mtimeMs: number; isDirectory: boolean }[]>;
  /** True on a Linux with musl libc. */
  isMusl(): boolean;
}

/** Secrets kept outside the plugin's data file (Obsidian's secret storage). */
export interface SecretStore {
  /** False when this Obsidian has no secret storage (before 1.11.4). */
  readonly available: boolean;
  get(id: string): string | null;
  set(id: string, value: string): void;
  /** Called after set() for `id`; the returned function stops listening. */
  onChange(id: string, listener: (value: string | null) => void): () => void;
}
