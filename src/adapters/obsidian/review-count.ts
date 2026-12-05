// The count of open reviews in Obsidian's per-vault local storage (turn-review,
// Decision 10): synchronous, so a quit cannot cut it off, and scoped to the
// vault. Only the number is stored.

import type { App } from 'obsidian';
import type { ReviewCountStore } from '../../core/ports/review-count';

/** The local storage key. */
export const REVIEW_COUNT_KEY = 'copilot-agents-open-reviews';

export class ObsidianReviewCount implements ReviewCountStore {
  constructor(private readonly app: App) {}

  read(): number {
    const stored: unknown = this.app.loadLocalStorage(REVIEW_COUNT_KEY);
    const count = typeof stored === 'number' ? stored : typeof stored === 'string' ? Number(stored) : 0;
    return Number.isInteger(count) && count > 0 ? count : 0;
  }

  write(count: number): void {
    this.app.saveLocalStorage(REVIEW_COUNT_KEY, count > 0 ? count : null);
  }
}
