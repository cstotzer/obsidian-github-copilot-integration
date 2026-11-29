// The SecretStore port on Obsidian's secret storage (app.secretStorage, since
// Obsidian 1.11.4). Holds "Environment variables" outside data.json
// (runtime-connection; design.md of cli-environment-and-discovery, Decision 6).

import type { App } from 'obsidian';
import type { SecretStore } from '../../core/ports/environment';

type SecretStorageLike = Pick<NonNullable<App['secretStorage']>, 'getSecret' | 'setSecret'>;

export class ObsidianSecretStore implements SecretStore {
  private readonly storage: SecretStorageLike | null;
  private readonly listeners = new Map<string, Set<(value: string | null) => void>>();

  constructor(app: { secretStorage?: SecretStorageLike }) {
    const storage = app.secretStorage;
    this.storage = storage && typeof storage.getSecret === 'function' && typeof storage.setSecret === 'function' ? storage : null;
  }

  get available(): boolean {
    return this.storage !== null;
  }

  get(id: string): string | null {
    return this.storage?.getSecret(id) ?? null;
  }

  set(id: string, value: string): void {
    if (!this.storage) return;
    this.storage.setSecret(id, value);
    for (const listener of this.listeners.get(id) ?? []) listener(value);
  }

  onChange(id: string, listener: (value: string | null) => void): () => void {
    const set = this.listeners.get(id) ?? new Set();
    set.add(listener);
    this.listeners.set(id, set);
    return () => {
      set.delete(listener);
    };
  }
}
