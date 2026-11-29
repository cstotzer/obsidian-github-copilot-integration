// Settings section of runtime-connection: the CLI path override and the CLI
// environment (cli-environment-and-discovery, Decision 6). Stored at the top
// level of data.json. "Environment variables" is not here: it lives in
// Obsidian's secret storage (SecretStore, id CLI_ENVIRONMENT_SECRET_ID).

import { readBoolean, readString, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

export interface RuntimeSettings {
  /** "Use custom CLI path"; default off. */
  cliPathOverride: boolean;
  /** "Path to Copilot executable"; default empty. Used when the override is on and it is not blank. */
  cliPath: string;
  /** "Use login shell environment" (macOS and Linux); default on. */
  useLoginShellEnvironment: boolean;
  /** "Extra PATH entries": one folder per line, put first on PATH; default empty. */
  extraPathEntries: string;
}

/** The secret-storage id of "Environment variables" (KEY=value lines). */
export const CLI_ENVIRONMENT_SECRET_ID = 'copilot-agents-cli-environment';

export const runtimeSection: SettingsSection<RuntimeSettings> = {
  keys: ['cliPathOverride', 'cliPath', 'useLoginShellEnvironment', 'extraPathEntries'],
  read: (data) => ({
    cliPathOverride: readBoolean(data.cliPathOverride, false),
    cliPath: readString(data.cliPath, ''),
    useLoginShellEnvironment: readBoolean(data.useLoginShellEnvironment, true),
    extraPathEntries: readString(data.extraPathEntries, ''),
  }),
  write: (value) => ({
    cliPathOverride: value.cliPathOverride,
    cliPath: value.cliPath,
    useLoginShellEnvironment: value.useLoginShellEnvironment,
    extraPathEntries: value.extraPathEntries,
  }),
};

export const runtimeTabSection: TabSectionInfo = { id: 'runtime-connection', heading: 'Copilot CLI', order: 100 };
