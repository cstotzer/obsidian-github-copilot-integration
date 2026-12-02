// The lock of runtime-connection (design.md of runtime-manager, Decision 4):
// start, stop and Reconnect run one after the other. A promise chain; a task
// that fails does not block the next one, and its error goes to its caller only.

import type { Log } from '../diagnostics/logger';

export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private running: string | null = null;
  private waiting = 0;

  constructor(private readonly log: Log, private readonly now: () => number = () => Date.now()) {}

  /** True while a task runs or waits. */
  get busy(): boolean {
    return this.running !== null || this.waiting > 0;
  }

  /** Runs `task` after every earlier task has settled. */
  run<T>(label: string, task: () => Promise<T>): Promise<T> {
    const queuedAt = this.now();
    const blockedBy = this.busy ? this.running ?? 'a queued task' : null;
    if (blockedBy) this.log.debug(`Waiting for ${blockedBy} before ${label}`);
    this.waiting++;
    const result = this.tail.then(async () => {
      this.waiting--;
      this.running = label;
      if (blockedBy) this.log.debug(`${label} started after ${this.now() - queuedAt} ms`);
      try {
        return await task();
      } finally {
        this.running = null;
      }
    });
    this.tail = result.catch(() => undefined);
    return result;
  }
}
