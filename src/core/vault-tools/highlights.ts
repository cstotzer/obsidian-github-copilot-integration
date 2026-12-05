// The lines of a note the agent added or changed, found again in the note as
// the user has it now (vault-tools; design.md of change-highlights, Decision 1).
// Pure, by line, on `node-diff3` through the helpers of `three-way.ts`.

import { diffIndices } from 'node-diff3';
import { hunksOf, lines, mapBoundary } from './three-way';

export interface Highlights {
  /** 0-based lines of `current` the agent added or changed, ascending, no duplicates. */
  lines: number[];
  /** 0-based lines of `current` above which the agent removed lines; `current`'s line count for a removal at the end. */
  removals: number[];
}

export const NO_HIGHLIGHTS: Highlights = { lines: [], removals: [] };

const sortedUnique = (values: Iterable<number>): number[] => [...new Set(values)].sort((a, b) => a - b);

/**
 * Marks the lines of `current` that each part of an open review added or
 * changed, part by part: a user edit between two writes lies in the later
 * part's `before`, so it never counts as the agent's. A part without a
 * `before` (the agent created the note) marks nothing.
 */
export function highlightLines(parts: readonly { before: string | null; after: string }[], current: string): Highlights {
  const currentLines = lines(current);
  const marked = new Set<number>();
  const removals = new Set<number>();
  for (const part of parts) {
    if (part.before === null) continue;
    const afterLines = lines(part.after);
    const user = hunksOf(afterLines, currentLines);
    for (const agent of diffIndices(lines(part.before), afterLines)) {
      const start = agent.buffer2[0];
      const length = agent.buffer2[1];
      if (length === 0) {
        removals.add(mapBoundary(user, start, true));
        continue;
      }
      markSpan(user, start, length, marked);
    }
  }
  return {
    lines: sortedUnique([...marked].filter((n) => n >= 0 && n < currentLines.length)),
    removals: sortedUnique([...removals].map((n) => Math.max(0, Math.min(n, currentLines.length)))),
  };
}

/** Marks the lines of `current` that lie in the agent's span `[start, start + length)` of the part's `after`. */
function markSpan(user: ReturnType<typeof hunksOf>, start: number, length: number, marked: Set<number>): void {
  const end = start + length;
  for (let i = start; i < end; i++) {
    if (user.some((h) => h.start <= i && i < h.start + h.length)) continue; // The user replaced or removed this line.
    marked.add(mapBoundary(user, i, true));
  }
  // Lines the user put in place of agent lines keep the bar, one for one; the rest are the user's own additions.
  for (const h of user) {
    if (h.length === 0) continue;
    const overlap = Math.min(end, h.start + h.length) - Math.max(start, h.start);
    if (overlap <= 0) continue;
    const otherStart = mapBoundary(user, h.start, true);
    const first = Math.min(Math.max(0, start - h.start), h.otherLength);
    const count = Math.min(overlap, h.otherLength - first);
    for (let k = 0; k < count; k++) marked.add(otherStart + first + k);
  }
}
