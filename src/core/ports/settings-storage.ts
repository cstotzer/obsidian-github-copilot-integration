// Port: where the plugin's settings and other persisted data are stored.
// Implemented by adapters/obsidian (Plugin.loadData / saveData).

export interface SettingsStorage {
  /** The stored data as it is (any JSON value), or null when nothing has been stored. Rejects when it cannot be read. */
  load(): Promise<unknown>;
  /** Replaces the stored data. */
  save(data: Record<string, unknown>): Promise<void>;
  /**
   * Copies the stored data's exact text beside it as `name` (conversation-store,
   * design.md Decision 7). An existing backup of that name is kept: the first
   * one is the true state before the change. Rejects when the copy fails.
   */
  backup(name: string): Promise<void>;
  /**
   * Removes the backup `name` (conversation-delete, design.md Decision 7).
   * Resolves true when a file was removed, false when there was none.
   */
  removeBackup(name: string): Promise<boolean>;
}
