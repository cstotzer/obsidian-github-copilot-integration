// Port: where the plugin's settings and other persisted data are stored.
// Implemented by adapters/obsidian (Plugin.loadData / saveData).

export interface SettingsStorage {
  /** The stored data as it is (any JSON value), or null when nothing has been stored. Rejects when it cannot be read. */
  load(): Promise<unknown>;
  /** Replaces the stored data. */
  save(data: Record<string, unknown>): Promise<void>;
}
