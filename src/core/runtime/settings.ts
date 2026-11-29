// Settings section of runtime-connection: the CLI path override.
// Stored at the top level as `cliPathOverride` and `cliPath`.

import { readBoolean, readString, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

export interface RuntimeSettings {
  /** "Use custom CLI path"; default off. */
  cliPathOverride: boolean;
  /** "Path to Copilot executable"; default empty. Used when the override is on and it is not blank. */
  cliPath: string;
}

export const runtimeSection: SettingsSection<RuntimeSettings> = {
  keys: ['cliPathOverride', 'cliPath'],
  read: (data) => ({
    cliPathOverride: readBoolean(data.cliPathOverride, false),
    cliPath: readString(data.cliPath, ''),
  }),
  write: (value) => ({ cliPathOverride: value.cliPathOverride, cliPath: value.cliPath }),
};

export const runtimeTabSection: TabSectionInfo = { id: 'runtime-connection', heading: 'Copilot CLI', order: 100 };
