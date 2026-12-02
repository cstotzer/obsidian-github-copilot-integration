// Deletes the Copilot sessions of deleted conversations (conversation-delete,
// design.md Decisions 1 and 3; ADR 0027). The store keeps the ids still to
// delete in the conversation list; a run deletes them one at a time through
// the runtime manager whenever Copilot is ready, and saves the list once.

import type { Log } from '../diagnostics/logger';
import { isRuntimeNotRunning } from '../runtime/state';
import type { PendingSession } from './format';

/** The part of the conversation store a run uses. */
export interface PendingSessionList {
  pendingSessions(): readonly PendingSession[];
  sessionDeleted(id: string): void;
  sessionDeleteFailed(id: string, limit: number): number;
  saveIndex(): Promise<void>;
}

/** The part of the runtime manager a run uses. */
export interface SessionDeleter {
  deleteSession(sessionId: string): Promise<'deleted' | 'gone'>;
}

/** Failed attempts after which a session id is given up (ADR 0027). */
export const MAX_DELETE_ATTEMPTS = 3;

export class SessionCleanup {
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly list: PendingSessionList,
    private readonly runtime: () => SessionDeleter | null,
    private readonly log: Log,
  ) {}

  /**
   * Deletes the sessions still to delete. A run asked for while one runs runs
   * again after it. Never rejects; resolves when the runs asked for so far end.
   */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.once();
      } while (this.again);
      this.running = null;
    })();
    return this.running;
  }

  private async once(): Promise<void> {
    const runtime = this.runtime();
    const pending = this.list.pendingSessions();
    if (!runtime || pending.length === 0) return;
    let deleted = 0;
    let gone = 0;
    let changed = false;
    for (const { id } of pending) {
      try {
        const result = await runtime.deleteSession(id);
        if (result === 'gone') gone++;
        else deleted++;
        this.list.sessionDeleted(id);
        changed = true;
      } catch (error) {
        // Not running, signed out or stopping: no attempt counts; the next start runs again.
        if (isRuntimeNotRunning(error)) break;
        const attempt = this.list.sessionDeleteFailed(id, MAX_DELETE_ATTEMPTS);
        changed = true;
        if (attempt >= MAX_DELETE_ATTEMPTS) this.log.warn('Gave up deleting a Copilot session', { session: id, attempts: attempt }, error);
        else this.log.warn('Copilot session could not be deleted', { session: id, attempt }, error);
      }
    }
    if (!changed) return;
    if (deleted + gone > 0) {
      this.log.info('Copilot sessions deleted', { deleted, gone, waiting: this.list.pendingSessions().length });
    }
    try {
      await this.list.saveIndex();
    } catch (error) {
      this.log.error('Could not save the conversation list', error);
    }
  }
}
