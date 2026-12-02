// ConversationStorage on Obsidian's DataAdapter, in `<plugin folder>/conversations/`
// (conversation-store, design.md Decisions 2 and 4; ADR 0025). Obsidian Sync
// never copies this folder (probe 1), so conversations stay on this device.
//
// DataAdapter.write truncates and writes (not atomic), and rename refuses an
// existing target (probe 2). Each file is therefore replaced through a
// temporary file: write T.tmp, remove T, rename T.tmp to T. Reading settles a
// cut-off replace first: T.tmp alone is whole and becomes T; with both, T is
// kept and T.tmp removed. A crash loses at most the save that was running.

import type { DataAdapter } from 'obsidian';
import type { Log } from '../../core/diagnostics/logger';
import type { ConversationStorage } from '../../core/ports/conversation-storage';

type Adapter = Pick<DataAdapter, 'exists' | 'read' | 'write' | 'mkdir' | 'list' | 'rename' | 'remove'>;

export interface ObsidianConversationStorageOptions {
  /** The wait before the one retry of remove and rename (Windows locks a just-written file briefly). Default 50 ms. */
  retryDelayMs?: number;
}

const INDEX = 'index.json';
const TMP = '.tmp';

export class ObsidianConversationStorage implements ConversationStorage {
  private readonly folder: string;
  private readonly retryDelayMs: number;

  constructor(
    private readonly adapter: Adapter,
    /** The plugin folder (`manifest.dir`), vault-relative with '/'. */
    pluginDir: string,
    private readonly log: Log,
    options: ObsidianConversationStorageOptions = {},
  ) {
    this.folder = `${pluginDir.replace(/\/+$/, '')}/conversations`;
    this.retryDelayMs = options.retryDelayMs ?? 50;
  }

  async readIndex(): Promise<string | null> {
    return this.readFile(INDEX);
  }

  async listConversations(): Promise<string[]> {
    if (!(await this.adapter.exists(this.folder))) return [];
    const { files } = await this.adapter.list(this.folder);
    const names = files.map((file) => file.slice(file.lastIndexOf('/') + 1));
    const present = new Set(names);
    for (const name of names) {
      if (name.endsWith(TMP)) await this.settle(name.slice(0, -TMP.length), present);
    }
    return [...present]
      .filter((name) => name.endsWith('.json') && name !== INDEX)
      .map((name) => name.slice(0, -'.json'.length));
  }

  async readConversation(id: string): Promise<string | null> {
    return this.readFile(`${id}.json`);
  }

  async writeConversation(id: string, text: string): Promise<void> {
    await this.replace(`${id}.json`, text);
  }

  async writeIndex(text: string): Promise<void> {
    await this.replace(INDEX, text);
  }

  async removeConversation(id: string): Promise<void> {
    const path = this.path(`${id}.json`);
    if (await this.adapter.exists(path)) await this.retry(() => this.adapter.remove(path));
  }

  private path(name: string): string {
    return `${this.folder}/${name}`;
  }

  private async readFile(name: string): Promise<string | null> {
    if (!(await this.adapter.exists(this.folder))) return null;
    await this.settle(name);
    const path = this.path(name);
    return (await this.adapter.exists(path)) ? this.adapter.read(path) : null;
  }

  /** Finishes or drops a cut-off replace of `name`; `present` (file names) is kept up to date when given. */
  private async settle(name: string, present?: Set<string>): Promise<void> {
    const target = this.path(name);
    const tmp = target + TMP;
    if (!(await this.adapter.exists(tmp))) return;
    if (await this.adapter.exists(target)) {
      await this.retry(() => this.adapter.remove(tmp));
      this.log.warn('Interrupted conversation write resolved', { file: target, kept: 'old' });
    } else {
      await this.retry(() => this.adapter.rename(tmp, target));
      present?.add(name);
      this.log.warn('Interrupted conversation write resolved', { file: target, kept: 'new' });
    }
    present?.delete(name + TMP);
  }

  private async replace(name: string, text: string): Promise<void> {
    if (!(await this.adapter.exists(this.folder))) await this.adapter.mkdir(this.folder);
    const target = this.path(name);
    const tmp = target + TMP;
    await this.adapter.write(tmp, text);
    if (await this.adapter.exists(target)) await this.retry(() => this.adapter.remove(target));
    await this.retry(() => this.adapter.rename(tmp, target));
  }

  private async retry(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      await action();
    }
  }
}

/**
 * Conversations for this session only: used when the plugin has no folder
 * (never on desktop; design.md Decision 2). main.ts logs one error then.
 */
export class InMemoryConversationStorage implements ConversationStorage {
  private readonly files = new Map<string, string>();
  private index: string | null = null;

  async readIndex(): Promise<string | null> {
    return this.index;
  }

  async listConversations(): Promise<string[]> {
    return [...this.files.keys()];
  }

  async readConversation(id: string): Promise<string | null> {
    return this.files.get(id) ?? null;
  }

  async writeConversation(id: string, text: string): Promise<void> {
    this.files.set(id, text);
  }

  async writeIndex(text: string): Promise<void> {
    this.index = text;
  }

  async removeConversation(id: string): Promise<void> {
    this.files.delete(id);
  }
}
