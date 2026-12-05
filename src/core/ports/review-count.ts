// The count of open reviews, kept across a restart (turn-review, Decision 10).
// Only the number: no paths, no note text. Implemented on Obsidian's per-vault
// local storage by src/adapters/obsidian/review-count.ts.

export interface ReviewCountStore {
  /** The count stored by the last run; 0 when there is none. */
  read(): number;
  write(count: number): void;
}
