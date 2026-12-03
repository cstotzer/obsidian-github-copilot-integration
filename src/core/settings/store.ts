// The settings store: one in-memory copy of the stored data, shared by every
// reader, with typed change events per section (ADR 0012) and versioned,
// serialised writes (ADR 0013).

import { Emitter } from '../events/emitter';
import type { SettingsStorage } from '../ports/settings-storage';
import { isRecord, type SettingsSection } from './section';
import { SETTINGS_VERSION, migrate, readVersion } from './migrations';

/** Why the session is read-only: nothing is written until the plugin loads again. */
export type SettingsIssue =
  | { kind: 'newer-version'; found: number; supported: number }
  | { kind: 'unreadable'; reason: string };

export type SettingsChanged<V, K extends keyof V> = {
  section: K;
  value: V[K];
  /** The section's top-level fields that differ from the last save or load. */
  changed: readonly (keyof V[K] & string)[];
};

export type SectionList<V> = { readonly [K in keyof V]: SettingsSection<V[K] & object> };

/** What loading the storage gave: its data, or the error it rejected with. */
export type LoadResult = { data: unknown } | { error: unknown };

export interface SettingsStoreOptions {
  /** Gets the error of a change listener that throws. Default: console.error. */
  onListenerError?: (error: unknown) => void;
  /**
   * The version to migrate the loaded data to and to write; default
   * SETTINGS_VERSION. openStores() passes 4 while the conversations are not
   * moved yet, so they survive every save (conversation-store, Decision 7);
   * commitMove() then raises it.
   */
  writeVersion?: number;
}

/** How commitMove() ended: written at the current version, held at the old one, or nothing written (read-only). */
export type CommitResult = 'committed' | 'held' | 'read-only';

/** Reading and saving some of the store's sections; what a UI section needs (ADR 0014). */
export interface SettingsAccess<V> {
  get<K extends keyof V>(id: K): V[K];
  save<K extends keyof V>(id: K): Promise<void>;
  /** Why the session is read-only (saves are not written), or null. */
  readonly issue: SettingsIssue | null;
}

type Snapshot = Record<string, string | undefined>;
type ChangeEvents<V> = { [K in keyof V]: SettingsChanged<V, K> };
type IssueEvents = { issue: SettingsIssue };

function snapshot(value: object): Snapshot {
  const result: Snapshot = {};
  for (const [key, field] of Object.entries(value)) result[key] = JSON.stringify(field);
  return result;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SettingsStore<V extends { [K in keyof V]: object }> {
  private readonly values = {} as V;
  private readonly snapshots = {} as Record<keyof V, Snapshot>;
  private readonly changes: Emitter<ChangeEvents<V>>;
  private readonly issues: Emitter<IssueEvents>;
  private writes: Promise<void> = Promise.resolve();
  private currentIssue: SettingsIssue | null = null;
  /** The version the live values have the shape of: the loaded data was migrated to it. */
  private readonly shapeVersion: number;
  /** The version saves write. */
  private writeVersion: number;

  /** Loads the storage and builds every section from it. Writes nothing. */
  static async open<V extends { [K in keyof V]: object }>(
    storage: SettingsStorage,
    sections: SectionList<V>,
    options: SettingsStoreOptions = {},
  ): Promise<SettingsStore<V>> {
    let loaded: LoadResult;
    try {
      loaded = { data: await storage.load() };
    } catch (error) {
      loaded = { error };
    }
    return new SettingsStore(storage, sections, loaded, options);
  }

  constructor(
    private readonly storage: SettingsStorage,
    private readonly sections: SectionList<V>,
    loaded: LoadResult,
    options: SettingsStoreOptions = {},
  ) {
    // eslint-disable-next-line no-console -- fallback when no logger is passed (tests); main.ts passes the logger
    const onListenerError = options.onListenerError ?? ((error: unknown) => console.error('Settings listener failed:', error));
    this.changes = new Emitter(onListenerError);
    this.issues = new Emitter(onListenerError);
    this.shapeVersion = options.writeVersion ?? SETTINGS_VERSION;
    this.writeVersion = this.shapeVersion;

    let data: Record<string, unknown> = {};
    if ('error' in loaded) {
      this.currentIssue = { kind: 'unreadable', reason: reasonOf(loaded.error) };
    } else if (isRecord(loaded.data)) {
      const version = readVersion(loaded.data);
      if (version > SETTINGS_VERSION) {
        this.currentIssue = { kind: 'newer-version', found: version, supported: SETTINGS_VERSION };
        data = loaded.data;
      } else {
        data = migrate(loaded.data, version, this.shapeVersion);
      }
    }
    for (const id of Object.keys(sections) as (keyof V)[]) {
      this.values[id] = sections[id].read(data) as V[keyof V];
      this.snapshots[id] = snapshot(this.values[id]);
    }
  }

  /** Why the session is read-only, or null when saves are written. */
  get issue(): SettingsIssue | null {
    return this.currentIssue;
  }

  /** The one live value of a section. Change it in place, then call save(). */
  get<K extends keyof V>(id: K): V[K] {
    return this.values[id];
  }

  /**
   * Saves a section after its value was changed in place. Listeners are told
   * about changed fields at once; the write follows, after earlier writes.
   * Rejects only for this caller when the write itself fails. When the fresh
   * read finds a newer version or an unreadable file, nothing is written, the
   * session becomes read-only and the save resolves.
   */
  save<K extends keyof V>(id: K): Promise<void> {
    const value = this.values[id];
    const before = this.snapshots[id];
    const after = snapshot(value);
    this.snapshots[id] = after;
    const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => before[key] !== after[key]) as (keyof V[K] & string)[];
    if (changed.length > 0) {
      this.changes.emit(id, { section: id, value, changed } as ChangeEvents<V>[K]);
    }
    return this.enqueue(() => this.write(id));
  }

  /** Changes a section with `change` and saves it. */
  update<K extends keyof V>(id: K, change: (value: V[K]) => void): Promise<void> {
    change(this.values[id]);
    return this.save(id);
  }

  /** Listens to changes of one section; the returned function stops listening. */
  subscribe<K extends keyof V>(id: K, listener: (event: SettingsChanged<V, K>) => void): () => void {
    return this.changes.subscribe(id, listener as (event: ChangeEvents<V>[K]) => void);
  }

  /** Listens for a session becoming read-only after loading (a write found a newer version or an unreadable file). */
  onIssue(listener: (issue: SettingsIssue) => void): () => void {
    return this.issues.subscribe('issue', listener);
  }

  /**
   * Finishes the conversation move (conversation-store, design.md Decision 7,
   * step 6): after the writes queued before it, reads the file again and, when
   * every conversation it still holds was moved or kept (`handled`: id → the
   * `updated` the move saw), writes it at the current version, which drops them.
   * From then on saves write the current version. A conversation the move did
   * not see, or a newer copy, holds the commit: nothing is written and the next
   * load moves it. An unreadable file or a newer version makes the session
   * read-only (ADR 0013).
   */
  commitMove(handled: ReadonlyMap<string, number>): Promise<CommitResult> {
    let result: CommitResult = 'read-only';
    return this.enqueue(async () => {
      if (this.currentIssue) return;
      const fresh = await this.loadFresh();
      if (!fresh) return;
      const old = migrate(fresh.base, fresh.version, Math.max(fresh.version, 4));
      const chat = old.chatSettings;
      const threads = isRecord(chat) && Array.isArray(chat.threads) ? chat.threads : [];
      const unseen = threads.some((thread) => {
        if (!isRecord(thread) || typeof thread.id !== 'string') return false;
        const seen = handled.get(thread.id);
        return seen === undefined || (typeof thread.updated === 'number' && thread.updated > seen);
      });
      if (unseen) {
        result = 'held';
        return;
      }
      await this.storage.save({ ...migrate(old, readVersion(old)), settingsVersion: SETTINGS_VERSION });
      this.writeVersion = SETTINGS_VERSION;
      result = 'committed';
    }).then(() => result);
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.writes.then(job);
    this.writes = run.catch(() => { /* the caller gets the error; later writes still run */ });
    return run;
  }

  /** The stored data read again, or null when it is unreadable or newer (the session is then read-only). */
  private async loadFresh(): Promise<{ base: Record<string, unknown>; version: number } | null> {
    let stored: unknown;
    try {
      stored = await this.storage.load();
    } catch (error) {
      // The file became unreadable since the load: never write over it.
      this.becomeReadOnly({ kind: 'unreadable', reason: reasonOf(error) });
      return null;
    }
    const base = isRecord(stored) ? stored : {};
    const version = readVersion(base);
    if (version > SETTINGS_VERSION) {
      this.becomeReadOnly({ kind: 'newer-version', found: version, supported: SETTINGS_VERSION });
      return null;
    }
    return { base, version };
  }

  /** Reads the storage again and writes this section's keys on top of it (ADR 0013). */
  private async write<K extends keyof V>(id: K): Promise<void> {
    if (this.currentIssue) return;
    const fresh = await this.loadFresh();
    if (!fresh) return;
    // The section's keys go on top of the fresh data in the shape the live values have; the
    // result is then migrated to the version saves write (after commitMove, 4 → 5).
    const patch = this.sections[id].write(this.values[id]);
    // A file a newer instance already moved (version 5 while this one holds at 4) is written at 4
    // again: the next load then moves once more, which keeps the newer folder copies (Decision 7).
    const shaped = { ...migrate(fresh.base, fresh.version, this.shapeVersion), ...patch, settingsVersion: this.shapeVersion };
    await this.storage.save(migrate(shaped, this.shapeVersion, this.writeVersion));
  }

  private becomeReadOnly(issue: SettingsIssue): void {
    this.currentIssue = issue;
    this.issues.emit('issue', issue);
  }
}
