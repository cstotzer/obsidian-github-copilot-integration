// The conversation store (conversation-store, design.md Decisions 1, 4, 5, 6
// and 8; ADR 0025): the one in-memory copy of the conversations, loaded from
// one file per conversation, and a serialised write queue that writes only the
// conversation that changed and the list.

import { ownMessages, type ChatThread, type ConversationData } from '../chat/types';
import type { Log } from '../diagnostics/logger';
import type { ConversationStorage } from '../ports/conversation-storage';
import { TITLE_NAME_MAX, byRecency, summarize, type ConversationSummary } from './titles';
import { isFileId, parseConversation, parseIndex, serializeConversation, serializeIndex, type IndexContent, type PendingSession, type SkipReason } from './format';

/** What loading found that the user should be told about (main.ts shows one notice each). */
export interface ConversationLoadReport {
  /** Conversation files that could not be read; they are kept as they are. */
  skipped: number;
  /** Conversations saved by a newer version; shown, never written. */
  newer: number;
}

export interface ConversationOpenOptions {
  /**
   * The conversations of data.json when the move did not finish (Decision 7):
   * shown together with the folder's; for the same id the newer `updated`
   * wins, the folder's copy on a tie.
   */
  legacy?: ConversationData;
  /** The current id to use when it names a loaded conversation (the legacy current id after a move). */
  preferCurrent?: string | null;
}

/** What open() found, for the move: which legacy conversations it took and which files it skipped. */
export interface ConversationOpenDetails {
  /** Ids of conversation files that were skipped (not shown, never written). */
  skippedIds: ReadonlySet<string>;
}

type IndexReadState = 'ok' | 'missing' | 'unreadable' | 'not-json' | 'invalid';

/** One job waiting in the queue: write a conversation file (`text` taken when asked for), remove one, or write the list. */
interface Job {
  key: string;
  id: string | null;
  text: string;
  /** Removes the conversation's file instead of writing it (conversation-delete, design.md Decision 2). */
  remove?: boolean;
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).length;

export class ConversationStore {
  /** The live value: writers change it in place, then call save(). */
  readonly data: ConversationData;
  /** Conversations that are never written: saved by a newer version, or with an id that cannot be a file name. */
  private readonly readOnly: Set<string>;
  private indexWritable: boolean;
  private readonly pending: Job[] = [];
  private draining: Promise<void> | null = null;
  /** Copilot sessions of deleted conversations still to be deleted, saved in the list (ADR 0027). */
  private sessionsToDelete: PendingSession[];

  private constructor(
    private readonly storage: ConversationStorage,
    private readonly log: Log,
    data: ConversationData,
    readOnly: Set<string>,
    indexWritable: boolean,
    sessionsToDelete: PendingSession[] = [],
  ) {
    this.data = data;
    this.readOnly = readOnly;
    this.indexWritable = indexWritable;
    this.sessionsToDelete = sessionsToDelete;
  }

  /**
   * Loads every conversation file and the list (Decision 6). A file that cannot
   * be read is skipped and kept; a missing or bad list is rebuilt and written;
   * a current id that names no loaded conversation is replaced by the most
   * recently updated one. Never rejects.
   */
  static async open(storage: ConversationStorage, log: Log, options: ConversationOpenOptions = {}): Promise<{ store: ConversationStore; report: ConversationLoadReport; details: ConversationOpenDetails }> {
    const started = Date.now();
    let fileIds: string[];
    try {
      fileIds = await storage.listConversations();
    } catch (error) {
      log.error('Could not list the saved conversations', error);
      fileIds = [];
    }

    const loaded = new Map<string, ChatThread>();
    const readOnly = new Set<string>();
    const skippedIds = new Set<string>();
    let skipped = 0;
    let newer = 0;
    const results = await Promise.all(fileIds.map(async (id) => {
      try {
        const text = await storage.readConversation(id);
        return { id, text };
      } catch {
        return { id, text: undefined };
      }
    }));
    for (const { id, text } of results) {
      if (text === null) continue; // gone since it was listed
      const skip = (reason: SkipReason, bytes?: number) => {
        skipped++;
        skippedIds.add(id);
        log.warn('Conversation skipped', { id, reason, ...(bytes !== undefined ? { bytes } : {}) });
      };
      if (text === undefined) {
        skip('unreadable');
        continue;
      }
      const parsed = parseConversation(id, text);
      if ('skip' in parsed) {
        skip(parsed.skip, parsed.bytes);
        continue;
      }
      loaded.set(id, parsed.thread);
      if (parsed.newer) {
        newer++;
        readOnly.add(id);
      }
    }

    for (const thread of options.legacy?.threads ?? []) {
      // A broken file of the same id is never overwritten: its legacy copy stays in data.json.
      if (skippedIds.has(thread.id)) continue;
      const folder = loaded.get(thread.id);
      if (folder && folder.updated >= thread.updated) continue;
      loaded.set(thread.id, thread);
      readOnly.delete(thread.id);
      if (!isFileId(thread.id)) readOnly.add(thread.id);
    }

    // The list: the order and the current id; the files are the truth for which conversations exist.
    let indexText: string | null = null;
    let state: IndexReadState = 'missing';
    let index: IndexContent = { currentId: null, ids: [] };
    let indexWritable = true;
    try {
      indexText = await storage.readIndex();
      if (indexText !== null) {
        const parsed = parseIndex(indexText);
        if ('invalid' in parsed) {
          state = parsed.invalid;
        } else {
          state = 'ok';
          index = parsed.index;
          indexWritable = !parsed.newer;
        }
      }
    } catch {
      state = 'unreadable';
    }

    const byCreation = (a: ChatThread, b: ChatThread) => a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    const listed = state === 'ok' ? index.ids.filter((id) => loaded.has(id)) : [];
    const listedSet = new Set(listed);
    const rest = [...loaded.values()].filter((thread) => !listedSet.has(thread.id)).sort(byCreation);
    const threads = [...listed.map((id) => loaded.get(id) as ChatThread), ...rest];
    const dropped = state === 'ok' && indexWritable ? index.ids.filter((id) => !loaded.has(id)) : [];
    const added = state === 'ok' && indexWritable ? rest.map((thread) => thread.id) : [];

    const wanted = [options.preferCurrent, index.currentId, options.legacy?.currentThreadId].filter((id): id is string => typeof id === 'string');
    let currentThreadId = wanted.find((id) => loaded.has(id)) ?? null;
    if (currentThreadId === null && threads.length > 0) {
      currentThreadId = mostRecent(threads).id;
      if (wanted.length > 0) {
        log.warn('Current conversation not found; using the most recently updated', { missing: wanted[0], current: currentThreadId });
      }
    }

    // Empty conversations other than the current one are removed (conversation-delete, Decision 6); not while the move runs.
    const sessionsToDelete = [...(index.sessionsToDelete ?? [])];
    let emptiesRemoved = 0;
    if (!options.legacy) {
      for (const empty of threads.filter((t) => ownMessages(t).length === 0 && t.id !== currentThreadId && !readOnly.has(t.id))) {
        threads.splice(threads.indexOf(empty), 1);
        for (const id of empty.sessionIds ?? []) if (!sessionsToDelete.some((p) => p.id === id)) sessionsToDelete.push({ id, attempts: 0 });
        try {
          await storage.removeConversation(empty.id);
        } catch (error) {
          log.warn('Could not remove an empty conversation', { id: empty.id }, error);
        }
        emptiesRemoved++;
      }
      if (emptiesRemoved > 0) log.debug('Empty conversations removed', { count: emptiesRemoved });
    }

    const store = new ConversationStore(storage, log, { threads, currentThreadId }, readOnly, indexWritable, sessionsToDelete);
    const rebuilt = state !== 'ok' && (threads.length > 0 || indexText !== null);
    // A folder without files and without a list is new (first save, or the move), not lost.
    if (rebuilt && (fileIds.length > 0 || indexText !== null || state === 'unreadable')) {
      log.warn('Conversation list missing or unreadable; rebuilt', { reason: state });
    }
    if (rebuilt || dropped.length > 0 || added.length > 0) {
      log.debug('Conversation list rebuilt', { conversations: threads.length, dropped, added, current: currentThreadId });
    }
    // With legacy conversations the move writes the list once they are in the folder (Decision 7).
    if (!options.legacy && (rebuilt || dropped.length > 0 || added.length > 0 || emptiesRemoved > 0 || (state === 'ok' && currentThreadId !== index.currentId))) {
      // Derived data: writing it on load is safe (Decision 6).
      store.saveIndex().catch((error: unknown) => log.error('Could not save the conversation list', error));
    }

    log.info('Conversations loaded', { conversations: threads.length, skipped, newer, durationMs: Date.now() - started });
    return { store, report: { skipped, newer }, details: { skippedIds } };
  }

  /**
   * Writes conversation `id` (its text as it is now) and the list, after the
   * writes before them. Rejects only for this caller when a write fails. A
   * conversation saved by a newer version is never written; the list still is.
   */
  save(id: string): Promise<void> {
    const thread = this.data.threads.find((t) => t.id === id);
    const writes: Promise<void>[] = [];
    if (thread && !this.readOnly.has(id)) {
      writes.push(this.enqueue(`conversation:${id}`, id, serializeConversation(thread)));
    }
    writes.push(this.saveIndex());
    return Promise.all(writes).then(() => undefined);
  }

  /** Writes only the list, e.g. for a new current id. Its text is taken when the write starts. */
  saveIndex(): Promise<void> {
    if (!this.indexWritable) return Promise.resolve();
    return this.enqueue('index', null, '');
  }

  /** Records a Copilot session of conversation `threadId` (Decision 8) and saves the conversation. */
  recordSession(threadId: string, sessionId: string): Promise<void> {
    const thread = this.data.threads.find((t) => t.id === threadId);
    if (!thread) return Promise.resolve();
    const sessionIds = (thread.sessionIds ??= []);
    if (sessionIds.includes(sessionId)) return Promise.resolve();
    sessionIds.push(sessionId);
    // The new session after an edit that reset Copilot's memory has started (message-edit, Decision 6).
    delete thread.newSessionNext;
    this.log.debug('Session recorded', { conversation: threadId, session: sessionId, sessions: sessionIds.length });
    return this.save(threadId);
  }

  /**
   * Deletes conversation `id` (conversation-delete, design.md Decision 2): it
   * leaves the in-memory list at once, its file is removed after any write of
   * it already queued (a waiting write is dropped), its Copilot sessions join
   * the sessions still to delete, and the list is written. The caller sets the
   * current id first. Resolves false for an unknown id; rejects when the file
   * or the list cannot be written.
   */
  async delete(id: string): Promise<boolean> {
    const index = this.data.threads.findIndex((t) => t.id === id);
    if (index === -1) return false;
    const [thread] = this.data.threads.splice(index, 1);
    const sessions = thread.sessionIds ?? [];
    for (const session of sessions) {
      if (!this.sessionsToDelete.some((p) => p.id === session)) this.sessionsToDelete.push({ id: session, attempts: 0 });
    }
    this.readOnly.delete(id);
    if (this.data.currentThreadId === id) this.data.currentThreadId = null;
    this.log.info('Conversation deleted', { id, sessions: sessions.length });
    await Promise.all([this.enqueue(`conversation:${id}`, id, '', true), this.saveIndex()]);
    return true;
  }

  /** False for a conversation the store never writes (saved by a newer version, or an id that cannot be a file name) and for an unknown id. */
  isWritable(id: string): boolean {
    return !this.readOnly.has(id) && this.data.threads.some((t) => t.id === id);
  }

  /**
   * Deletes several conversations at once (conversation-retention, design.md
   * Decision 4): all leave the in-memory list now, their sessions join the
   * sessions still to delete (once each), each file is removed, then the list
   * is written once, last. Unknown and read-only ids are left alone. Logs
   * debug per conversation (the caller logs the run). Resolves with the counts
   * when the writes are done; rejects when one fails.
   */
  async deleteMany(ids: readonly string[]): Promise<{ deleted: number; sessions: number }> {
    const removed: string[] = [];
    let sessionCount = 0;
    for (const id of new Set(ids)) {
      if (!this.isWritable(id)) continue;
      const [thread] = this.data.threads.splice(this.data.threads.findIndex((t) => t.id === id), 1);
      const sessions = thread.sessionIds ?? [];
      for (const session of sessions) {
        if (!this.sessionsToDelete.some((p) => p.id === session)) {
          this.sessionsToDelete.push({ id: session, attempts: 0 });
          sessionCount++;
        }
      }
      if (this.data.currentThreadId === id) this.data.currentThreadId = null;
      this.log.debug('Conversation deleted', { id, sessions: sessions.length, reason: 'retention' });
      removed.push(id);
    }
    if (removed.length === 0) return { deleted: 0, sessions: 0 };
    await Promise.all([...removed.map((id) => this.enqueue(`conversation:${id}`, id, '', true)), this.saveIndex()]);
    return { deleted: removed.length, sessions: sessionCount };
  }

  /** The Copilot sessions still to delete, in the order they were added (ADR 0027). */
  pendingSessions(): readonly PendingSession[] {
    return this.sessionsToDelete.map((p) => ({ ...p }));
  }

  /** Session `id` was deleted, or the CLI no longer has it: it leaves the list (saved with the next list write). */
  sessionDeleted(id: string): void {
    this.sessionsToDelete = this.sessionsToDelete.filter((p) => p.id !== id);
  }

  /** A delete of session `id` failed: counts the attempt and returns the count; at `limit` the id leaves the list. */
  sessionDeleteFailed(id: string, limit: number): number {
    const entry = this.sessionsToDelete.find((p) => p.id === id);
    if (!entry) return 0;
    entry.attempts++;
    if (entry.attempts >= limit) this.sessionDeleted(id);
    return entry.attempts;
  }

  /**
   * The conversations the history lists (conversation-list, Decisions 4 and 5):
   * those with messages, most recent activity first. Shaped like the index's
   * entries, so a later on-demand load can serve it from index.json alone.
   */
  summaries(): ConversationSummary[] {
    return this.data.threads.filter((thread) => ownMessages(thread).length > 0).map(summarize).sort(byRecency);
  }

  /**
   * Gives conversation `id` the name `name` (trimmed, at most 200 characters);
   * an empty name removes it, so the derived title shows again (Decision 7).
   * Renaming is not activity: `updated` stays. Resolves false, writing
   * nothing, for an unknown conversation or one saved by a newer version.
   * Rejects when the save fails.
   */
  async rename(id: string, name: string): Promise<boolean> {
    const thread = this.data.threads.find((t) => t.id === id);
    if (!thread || this.readOnly.has(id)) return false;
    const title = name.trim().slice(0, TITLE_NAME_MAX);
    if (title) thread.title = title;
    else delete thread.title;
    // The name is user text: only whether one was set is logged.
    this.log.info('Renamed conversation', { id, named: title !== '' });
    await this.save(id);
    return true;
  }

  /** Resolves when every queued write has run (tests, unload). */
  whenIdle(): Promise<void> {
    return this.draining ?? Promise.resolve();
  }

  /** Queues a write or removal; a waiting job of the same file takes the newer text or becomes the removal instead (coalescing). */
  private enqueue(key: string, id: string | null, text: string, remove = false): Promise<void> {
    const waiting = this.pending.find((job) => job.key === key);
    if (waiting) {
      waiting.text = text;
      waiting.remove = remove;
      return waiting.promise;
    }
    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
    this.pending.push({ key, id, text, remove, promise, resolve, reject });
    this.draining ??= this.drain();
    return promise;
  }

  private async drain(): Promise<void> {
    // Let the caller's other saves of this tick join the queue first.
    await Promise.resolve();
    for (let job = this.pending.shift(); job; job = this.pending.shift()) {
      try {
        await this.run(job);
        job.resolve();
      } catch (error) {
        job.reject(error);
      }
    }
    this.draining = null;
  }

  private async run(job: Job): Promise<void> {
    const started = Date.now();
    if (job.id !== null && job.remove) {
      await this.storage.removeConversation(job.id);
      this.log.debug('Conversation file removed', { id: job.id, durationMs: Date.now() - started });
    } else if (job.id === null) {
      const text = serializeIndex(this.data, this.sessionsToDelete);
      await this.storage.writeIndex(text);
      this.log.debug('Conversation list written', { conversations: this.data.threads.length, bytes: byteLength(text), durationMs: Date.now() - started });
    } else {
      await this.storage.writeConversation(job.id, job.text);
      this.log.debug('Conversation written', { id: job.id, bytes: byteLength(job.text), durationMs: Date.now() - started });
    }
  }
}

/** The most recently updated conversation, then the most recently created, then the last in list order. */
function mostRecent(threads: readonly ChatThread[]): ChatThread {
  return threads.reduce((best, thread) =>
    thread.updated > best.updated || (thread.updated === best.updated && thread.created >= best.created) ? thread : best);
}
