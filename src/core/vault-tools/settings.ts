// Settings of vault-tools (design.md of vault-read-tools, Decision 7). Two new
// top-level keys with defaults: no migration and no new settings version
// (ADR 0013, Consequences).

import { readBoolean, readList, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

export interface VaultToolsSettings {
  /** "Vault tools in chat"; default on. */
  vaultToolsEnabled: boolean;
  /** "Allowed folders": vault folders as typed (trimmed, no empty entries); empty means the whole vault. */
  vaultToolsFolders: string[];
}

const isString = (value: unknown): value is string => typeof value === 'string';

/** The entries of the "Allowed folders" text: one per line, trimmed, empty lines dropped. */
export function folderEntries(lines: readonly string[]): string[] {
  return lines.map((line) => line.trim()).filter((line) => line !== '');
}

export const vaultToolsSection: SettingsSection<VaultToolsSettings> = {
  keys: ['vaultToolsEnabled', 'vaultToolsFolders'],
  read: (data) => ({
    vaultToolsEnabled: readBoolean(data.vaultToolsEnabled, true),
    // Entries are validated by the scope, not here: an invalid entry stays stored and visible.
    vaultToolsFolders: folderEntries(readList(data.vaultToolsFolders, isString, () => [])),
  }),
  write: (value) => ({ vaultToolsEnabled: value.vaultToolsEnabled, vaultToolsFolders: [...value.vaultToolsFolders] }),
};

export const vaultToolsTabSection: TabSectionInfo = { id: 'vault-tools', heading: 'Vault tools', order: 250 };
