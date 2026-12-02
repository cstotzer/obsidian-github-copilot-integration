// SettingsStorage on Obsidian's plugin data file (data.json). The meaning of
// the data is core's business.
//
// Loading reads the file itself instead of calling Plugin.loadData(): for a
// data.json that is not valid JSON, loadData() only logs an error and returns
// undefined, which looks like "nothing saved", and the next save would replace
// the file (found in plugin-settings-store, check 6.5). Reading it here lets an
// unreadable file reject, so the store keeps the session read-only (ADR 0013).
// Saving stays on Plugin.saveData().

import type { Plugin } from 'obsidian';
import type { SettingsStorage } from '../../core/ports/settings-storage';

type PluginWithData = Pick<Plugin, 'loadData' | 'saveData' | 'app' | 'manifest'>;

export class ObsidianSettingsStorage implements SettingsStorage {
  constructor(private readonly plugin: PluginWithData) {}

  async load(): Promise<unknown> {
    const dir = this.plugin.manifest?.dir;
    const adapter = this.plugin.app?.vault?.adapter;
    // Without a plugin folder there is no file to read; Obsidian's own loader decides.
    if (!dir || !adapter) return this.plugin.loadData();

    const path = `${dir}/data.json`;
    if (!(await adapter.exists(path))) return null;
    const text = await adapter.read(path);
    if (text.trim() === '') return null;
    return JSON.parse(text) as unknown; // invalid JSON rejects: the store reports it as unreadable
  }

  save(data: Record<string, unknown>): Promise<void> {
    return this.plugin.saveData(data);
  }

  /** Copies data.json's exact text to `<plugin folder>/<name>`; an existing backup is kept (conversation-store, Decision 7). */
  async backup(name: string): Promise<void> {
    const dir = this.plugin.manifest?.dir;
    const adapter = this.plugin.app?.vault?.adapter;
    if (!dir || !adapter) throw new Error('No plugin folder to back up the plugin data in');
    const target = `${dir}/${name}`;
    if (await adapter.exists(target)) return;
    const source = `${dir}/data.json`;
    if (!(await adapter.exists(source))) throw new Error('No plugin data file to back up');
    await adapter.write(target, await adapter.read(source));
  }

  /** Removes `<plugin folder>/<name>`; false when there is none (conversation-delete, Decision 7). */
  async removeBackup(name: string): Promise<boolean> {
    const dir = this.plugin.manifest?.dir;
    const adapter = this.plugin.app?.vault?.adapter;
    if (!dir || !adapter) return false;
    const target = `${dir}/${name}`;
    if (!(await adapter.exists(target))) return false;
    await adapter.remove(target);
    return true;
  }
}
