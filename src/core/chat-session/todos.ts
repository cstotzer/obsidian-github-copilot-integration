// The agent's todo list for one session (chat-transcript design.md Decision 8).
// Reads go through the CopilotSession port (an experimental SDK call), one at
// a time with at most one queued, because the CLI reports several changes
// within a millisecond. The first failure turns the list off for the session:
// it is hidden, logged at warn, and a new session tries again.

import type { Log } from '../diagnostics/logger';
import type { CopilotSession, TodoItem } from '../ports/copilot-session';

export class TodoTracker {
  private inFlight: Promise<void> | null = null;
  private queued = false;
  private disabled = false;
  private items: TodoItem[] = [];

  constructor(
    private readonly session: Pick<CopilotSession, 'readTodos'>,
    private readonly log: Log,
    /** Called with the new list, or null when the list is unavailable for this session. */
    private readonly onChange: (items: TodoItem[] | null) => void,
    private readonly now: () => number = Date.now,
  ) {}

  /** The last list read; empty before the first read and once unavailable. */
  get current(): TodoItem[] {
    return this.disabled ? [] : this.items;
  }

  get available(): boolean {
    return !this.disabled;
  }

  /** The agent changed its list: read it (coalesced). Resolves when the reads it started are done. */
  changed(): Promise<void> {
    if (this.disabled) return Promise.resolve();
    if (this.inFlight) {
      this.queued = true;
      return this.inFlight;
    }
    this.inFlight = this.read().finally(() => {
      this.inFlight = null;
      if (this.queued && !this.disabled) {
        this.queued = false;
        void this.changed();
      }
    });
    return this.inFlight;
  }

  /** Waits for a running and a queued read (tests, turn end). */
  async settled(): Promise<void> {
    while (this.inFlight) await this.inFlight;
  }

  private async read(): Promise<void> {
    const started = this.now();
    try {
      const items = await this.session.readTodos();
      if (this.disabled) return;
      this.items = items;
      this.log.debug('Todos read', { rows: items.length, ms: this.now() - started });
      this.onChange(items);
    } catch (error) {
      this.disabled = true;
      this.queued = false;
      this.items = [];
      this.log.warn('Todo list unavailable for this session', error);
      this.onChange(null);
    }
  }
}
