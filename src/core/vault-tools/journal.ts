// The undo journal (vault-tools; design.md of vault-undo, Decisions 2 and 6):
// one entry per applied agent write, in memory for this plugin instance, so a
// reload or restart empties it. An undo changes the vault only while the note
// still holds exactly the text the agent wrote; it does not check the scope or
// "Agents can change notes". Log lines name paths, never note text.

import type { Log } from '../diagnostics/logger';
import { Emitter } from '../events/emitter';
import type { VaultPort } from '../ports/vault';
import type { WriteToolName } from './plan';

/** How many applied writes the journal keeps; the oldest is dropped beyond. */
export const UNDO_JOURNAL_CAP = 100;

export interface UndoEntry {
  /** The write's tool call id. */
  readonly id: string;
  readonly tool: WriteToolName;
  readonly path: string;
  /** null: the agent created the note. */
  readonly before: string | null;
  readonly after: string;
  readonly at: number;
  readonly state: 'applied' | 'undone';
}

/** What started an undo; only logged (vault-undo design.md, Decision 2). */
export type UndoTrigger = 'button' | 'command';

export type UndoRefusal = 'note-changed' | 'note-missing' | 'already-undone' | 'unknown-entry';

export type UndoOutcome =
  | { type: 'undone'; entry: UndoEntry; how: 'restored' | 'trashed' }
  /** `entry` is null only for `unknown-entry`. */
  | { type: 'refused'; id: string; entry: UndoEntry | null; reason: UndoRefusal }
  | { type: 'failed'; entry: UndoEntry; error: unknown };

export interface UndoJournalOptions {
  port: VaultPort;
  /** The `vault-tools` log. */
  log: Log;
  now?: () => number;
  cap?: number;
  /** Called once per applied undo with the undone entry; never for a refused or failed one (Decision 7). */
  onUndone?: (entry: UndoEntry) => void;
}

interface JournalEvents {
  /** The id of the entry that was recorded or undone (or tried). */
  changed: string;
}

const REFUSAL_TEXT: Record<UndoRefusal, string> = {
  'note-changed': 'note changed',
  'note-missing': 'note missing',
  'already-undone': 'already undone',
  'unknown-entry': 'unknown entry',
};

/** A part of an undo notice: text, or a note (a vault path) the UI shows as a link (note-link-display, Decision 6). */
export type NoticePart = string | { note: string };

/** The notice for an undo's outcome, in parts; null outcome: nothing to undo (vault-undo design.md, Decision 4). */
export function undoNoticeParts(outcome: UndoOutcome | null): NoticePart[] {
  if (!outcome) return ['No agent edit to undo in this Obsidian session.'];
  switch (outcome.type) {
    case 'undone':
      return outcome.how === 'trashed'
        ? ['Moved ', { note: outcome.entry.path }, ' to the trash.']
        : ["Undid the agent's edit of ", { note: outcome.entry.path }, '.'];
    case 'failed':
      return ['Could not undo the edit of ', { note: outcome.entry.path }, '. See the log.'];
    case 'refused': {
      const note: NoticePart = outcome.entry ? { note: outcome.entry.path } : 'The note';
      switch (outcome.reason) {
        case 'note-changed': return [note, " changed since the agent's edit; not undone."];
        case 'note-missing': return [note, ' no longer exists; not undone.'];
        case 'already-undone': return ['This edit is already undone.'];
        case 'unknown-entry': return ['This edit can no longer be undone in this Obsidian session.'];
      }
    }
  }
}

export class UndoJournal {
  /** Oldest first. */
  private entries: UndoEntry[] = [];
  /** Undos in progress by id: a second click while one runs gets the same outcome. */
  private readonly running = new Map<string, Promise<UndoOutcome>>();
  private readonly events: Emitter<JournalEvents>;
  private readonly now: () => number;
  private readonly cap: number;

  constructor(private readonly options: UndoJournalOptions) {
    this.now = options.now ?? (() => Date.now());
    this.cap = options.cap ?? UNDO_JOURNAL_CAP;
    this.events = new Emitter<JournalEvents>((error) => options.log.error('An undo listener failed', error));
  }

  get size(): number {
    return this.entries.length;
  }

  /** Records an applied write; beyond the cap the oldest entry is dropped. */
  record(write: { id: string; tool: WriteToolName; path: string; before: string | null; after: string }): UndoEntry {
    const entry: UndoEntry = { ...write, at: this.now(), state: 'applied' };
    this.entries = this.entries.filter((e) => e.id !== write.id);
    this.entries.push(entry);
    let dropped: UndoEntry | undefined;
    if (this.entries.length > this.cap) dropped = this.entries.shift();
    this.options.log.debug(`Journal: recorded ${entry.tool} ${entry.path}; ${this.entries.length} entries${dropped ? ', dropped oldest' : ''}`);
    if (dropped) this.events.emit('changed', dropped.id);
    this.events.emit('changed', entry.id);
    return entry;
  }

  /** The entry of a write's tool call, if the journal still has it. */
  entryFor(id: string): UndoEntry | undefined {
    return this.entries.find((e) => e.id === id);
  }

  /** Calls `listener` with the id of each entry that was recorded, dropped or undone (or tried). */
  subscribe(listener: (id: string) => void): () => void {
    return this.events.subscribe('changed', listener);
  }

  /** Undoes one write; see UndoOutcome. Never rejects. */
  undo(id: string, trigger: UndoTrigger): Promise<UndoOutcome> {
    const running = this.running.get(id);
    if (running) return running;
    const promise = this.run(id, trigger).finally(() => this.running.delete(id));
    this.running.set(id, promise);
    return promise;
  }

  /** Undoes the newest write not undone yet, also when that undo is refused; null when there is none. */
  async undoLast(trigger: UndoTrigger): Promise<UndoOutcome | null> {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i].state === 'applied') return this.undo(this.entries[i].id, trigger);
    }
    return null;
  }

  private async run(id: string, trigger: UndoTrigger): Promise<UndoOutcome> {
    const log = this.options.log;
    const entry = this.entryFor(id);
    if (!entry) {
      log.info(`Undo refused by ${trigger} (${REFUSAL_TEXT['unknown-entry']}): ${id}`);
      return { type: 'refused', id, entry: null, reason: 'unknown-entry' };
    }
    if (entry.state === 'undone') return this.refuse(entry, 'already-undone', trigger);

    let result: 'written' | 'trashed' | 'changed' | 'missing';
    try {
      result = entry.before === null
        ? await this.options.port.trashIfUnchanged(entry.path, entry.after)
        : await this.options.port.replaceIfUnchanged(entry.path, entry.after, entry.before);
    } catch (error) {
      log.error(`Undo of ${entry.path} by ${trigger} failed`, error);
      this.events.emit('changed', id);
      return { type: 'failed', entry, error };
    }
    if (result === 'changed') return this.refuse(entry, 'note-changed', trigger);
    if (result === 'missing') return this.refuse(entry, 'note-missing', trigger);

    const undone: UndoEntry = { ...entry, state: 'undone' };
    // The entry may have been dropped while the vault call ran; then it stays dropped.
    const at = this.entries.findIndex((e) => e.id === id);
    if (at !== -1) this.entries[at] = undone;
    const how = result === 'trashed' ? 'trashed' : 'restored';
    log.info(`Undo applied by ${trigger}: ${entry.path} (${how === 'trashed' ? 'moved to trash' : 'restored'})`);
    this.events.emit('changed', id);
    try {
      this.options.onUndone?.(undone);
    } catch (error) {
      log.error('An undo listener failed', error);
    }
    return { type: 'undone', entry: undone, how };
  }

  private refuse(entry: UndoEntry, reason: UndoRefusal, trigger: UndoTrigger): UndoOutcome {
    this.options.log.info(`Undo refused by ${trigger} (${REFUSAL_TEXT[reason]}): ${entry.path}`);
    this.events.emit('changed', entry.id);
    return { type: 'refused', id: entry.id, entry, reason };
  }
}
