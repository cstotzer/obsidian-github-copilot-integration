// Settings of diagnostics-logging (FR-14): the log level and the log-file path.
// Stored at the top level as `logLevel` and `logFilePath`. New keys with
// defaults, so no migration (ADR 0013).

import { readString, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';
import { DEFAULT_LOG_LEVEL, isLogLevel, type LogLevel } from './levels';

export interface DiagnosticsSettings {
  /** "Log level": error, warn, info or debug; default info. */
  logLevel: LogLevel;
  /** "Log-file path": an absolute file path, or empty for the default location; default empty. */
  logFilePath: string;
}

export const diagnosticsSection: SettingsSection<DiagnosticsSettings> = {
  keys: ['logLevel', 'logFilePath'],
  read: (data) => ({
    logLevel: isLogLevel(data.logLevel) ? data.logLevel : DEFAULT_LOG_LEVEL,
    logFilePath: readString(data.logFilePath, ''),
  }),
  write: (value) => ({ logLevel: value.logLevel, logFilePath: value.logFilePath }),
};

export const diagnosticsTabSection: TabSectionInfo = { id: 'diagnostics-logging', heading: 'Diagnostics', order: 900 };
