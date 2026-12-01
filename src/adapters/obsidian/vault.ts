// The VaultPort on Obsidian's API (vault-tools; design.md of vault-read-tools,
// Decision 2): app.vault, app.metadataCache, normalizePath,
// prepareSimpleSearch and getAllTags. It sees only what Obsidian indexes, so
// dot folders (and the config folder) are invisible here too.

import { TFile, TFolder, getAllTags, normalizePath, prepareSimpleSearch, type App } from 'obsidian';
import type { PreparedSearch, VaultEntryType, VaultPort } from '../../core/ports/vault';

const isNote = (file: TFile) => file.extension.toLowerCase() === 'md';

export class ObsidianVault implements VaultPort {
  constructor(private readonly app: Pick<App, 'vault' | 'metadataCache'>) {}

  /** Read when used, so the port can exist before the vault is ready. */
  get configDir(): string {
    return this.app.vault.configDir;
  }

  normalize(path: string): string {
    return normalizePath(path);
  }

  stat(path: string): { type: VaultEntryType } | null {
    const entry = path === '' ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(path);
    if (entry instanceof TFolder) return { type: 'folder' };
    if (entry instanceof TFile) return { type: isNote(entry) ? 'note' : 'file' };
    return null;
  }

  async readNote(path: string): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || !isNote(file)) throw new Error(`Not a note: ${path}`);
    return this.app.vault.cachedRead(file);
  }

  listFolder(path: string): { folders: string[]; notes: string[] } | null {
    const folder = path === '' ? this.app.vault.getRoot() : this.app.vault.getAbstractFileByPath(path);
    if (!(folder instanceof TFolder)) return null;
    const folders: string[] = [];
    const notes: string[] = [];
    for (const child of folder.children) {
      if (child instanceof TFolder) folders.push(child.path);
      else if (child instanceof TFile && isNote(child)) notes.push(child.path);
    }
    return { folders, notes };
  }

  notes(): string[] {
    return this.app.vault.getMarkdownFiles().map((file) => file.path);
  }

  tagsOf(path: string): string[] {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return [];
    const cache = this.app.metadataCache.getFileCache(file);
    return cache ? (getAllTags(cache) ?? []) : [];
  }

  prepareSearch(query: string): PreparedSearch {
    const search = prepareSimpleSearch(query);
    return (text) => {
      const result = search(text);
      return result ? { score: result.score, matches: result.matches.map(([from, to]) => [from, to] as [number, number]) } : null;
    };
  }
}
