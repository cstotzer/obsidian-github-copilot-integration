// Log levels of diagnostics-logging (FR-14) and their mapping to the Copilot
// CLI's own levels (ADR 0008).

export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

/** From most to least severe. */
export const LOG_LEVELS: readonly LogLevel[] = ['error', 'warn', 'info', 'debug'];

export const DEFAULT_LOG_LEVEL: LogLevel = 'info';

const RANK: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 };

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && (LOG_LEVELS as readonly string[]).includes(value);
}

/** True when a message at `level` passes the threshold `threshold`. */
export function isEnabled(level: LogLevel, threshold: LogLevel): boolean {
  return RANK[level] <= RANK[threshold];
}

/** The Copilot CLI's level for a plugin level: warn is called `warning` there. */
export type CliLogLevel = 'error' | 'warning' | 'info' | 'debug';

export function cliLogLevel(level: LogLevel): CliLogLevel {
  return level === 'warn' ? 'warning' : level;
}
