// Processes the plugin started, and the OS process table (runtime-connection
// "A CLI left behind by an earlier instance is ended"; design.md of
// runtime-crash-recovery, Decisions 1 and 6; ADR 0018).

/** One CLI process the plugin started, as recorded in the PID file. */
export interface PidRecord {
  pid: number;
  /** When the plugin saw the spawn, ISO 8601. */
  startedAt: string;
  /** Basename of the spawned file: `copilot`, `copilot.exe`, `cmd.exe` for a shim, `node` for a loader. */
  image: string;
  cliPath: string;
  vaultId: string;
}

/** The plugin's PID file, outside the vault. `read()` gives null when the file can't be read. */
export interface PidFile {
  read(): Promise<PidRecord[] | null>;
  add(record: PidRecord): Promise<void>;
  remove(pid: number): Promise<void>;
}

/** A running process as the OS reports it. `startedAt` null: the start time could not be read. */
export interface ProcessInfo {
  image: string;
  startedAt: string | null;
}

export interface ProcessTable {
  lookup(pid: number): Promise<ProcessInfo | 'gone'>;
  /** Ends the process: on Windows with its tree, on macOS and Linux the one process. */
  endTree(pid: number): Promise<void>;
}
