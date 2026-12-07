// Conversation retention (conversation-retention, design.md): the setting
// "Delete conversations after", the pure rule that says which conversations
// are due, and the run that deletes them through the store.

import { ownMessages, type ChatThread } from '../chat/types';
import type { Log } from '../diagnostics/logger';
import type { SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

/** Days without a reply after which a conversation is deleted; 0 is Never. */
export const RETENTION_CHOICES: readonly number[] = [0, 30, 90, 180, 365];
export const DEFAULT_RETENTION_DAYS = 90;

export interface ConversationRetentionSettings {
  /** "Delete conversations after": days; 0 = Never. */
  conversationRetentionDays: number;
}

/** Stored at the top level as `conversationRetentionDays`; anything not allowed reads as the default (Decision 2). */
export const conversationRetentionSection: SettingsSection<ConversationRetentionSettings> = {
  keys: ['conversationRetentionDays'],
  read: (data) => {
    const value = data.conversationRetentionDays;
    return { conversationRetentionDays: typeof value === 'number' && RETENTION_CHOICES.includes(value) ? value : DEFAULT_RETENTION_DAYS };
  },
  write: (value) => ({ conversationRetentionDays: value.conversationRetentionDays }),
};

export const conversationRetentionTabSection: TabSectionInfo = { id: 'conversation-history', heading: 'Conversations', order: 225 };

const DAY_MS = 86_400_000;

/** The later of the conversation's `updated` and its newest message (Decision 5). */
export function lastActivity(thread: Pick<ChatThread, 'updated' | 'messages'>): number {
  let latest = thread.updated;
  for (const message of ownMessages(thread)) if (message.timestamp > latest) latest = message.timestamp;
  return latest;
}

export interface DueOptions {
  now: number;
  /** The limit in days; 0 (Never) gives none. */
  days: number;
  protectedIds: ReadonlySet<string>;
  isWritable(id: string): boolean;
}

/** The ids of the conversations whose last activity is strictly older than the limit (Decisions 5 and 6). */
export function dueConversations(threads: readonly ChatThread[], options: DueOptions): string[] {
  if (options.days <= 0) return [];
  const limit = options.days * DAY_MS;
  return threads
    .filter((thread) => !options.protectedIds.has(thread.id) && options.isWritable(thread.id) && options.now - lastActivity(thread) > limit)
    .map((thread) => thread.id);
}

/** The part of the conversation store the run uses. */
export interface RetentionStore {
  readonly data: { readonly threads: readonly ChatThread[] };
  isWritable(id: string): boolean;
  deleteMany(ids: readonly string[]): Promise<{ deleted: number; sessions: number }>;
}

export interface ConversationRetentionDeps {
  store: RetentionStore;
  now(): number;
  limitDays(): number;
  protectedIds(): ReadonlySet<string>;
  /** Called with the due ids before the store deletes them (the views close their sessions). */
  beforeDelete(ids: readonly string[]): Promise<void>;
  /** Called once after a run that deleted something (deletes the Copilot sessions). */
  afterDelete(): Promise<void> | void;
  log: Log;
}

export class ConversationRetention {
  constructor(private readonly deps: ConversationRetentionDeps) {}

  private due(days: number): string[] {
    const { store } = this.deps;
    return dueConversations(store.data.threads, { now: this.deps.now(), days, protectedIds: this.deps.protectedIds(), isWritable: (id) => store.isWritable(id) });
  }

  /** How many conversations a limit of `days` would delete now (the dialog's count). */
  dueCount(days: number): number {
    return this.due(days).length;
  }

  /**
   * Deletes the conversations due under the current limit. Resolves once they
   * left the list and their sessions are queued; the file writes go on in the
   * store's queue. "Old conversations deleted" is logged when those writes
   * have settled, with the sessions that were newly queued; a failure is
   * logged as an error. Never rejects (Decision 8).
   */
  async run(trigger: 'load' | 'setting'): Promise<void> {
    const { store, log } = this.deps;
    const days = this.deps.limitDays();
    let count = 0;
    try {
      const ids = this.due(days);
      count = ids.length;
      if (count === 0) return;
      await this.deps.beforeDelete(ids);
      // deleteMany splices the list and queues the sessions at once; its writes go on in the store's queue.
      store.deleteMany(ids).then(
        ({ deleted, sessions }) => log.info('Old conversations deleted', { count: deleted, days, sessions, trigger }),
        (error: unknown) => log.error('Could not delete old conversations', { count, days }, error),
      );
      await this.deps.afterDelete();
    } catch (error) {
      log.error('Could not delete old conversations', { count, days }, error);
    }
  }
}
