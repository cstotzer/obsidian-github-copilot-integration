// The three-way revert of one agent write (vault-tools; design.md of
// turn-review, Decision 1). Pure, by line, on `node-diff3`. Lines are split on
// "\n" only and joined with "\n", so a "\r" stays on its line and a note's line
// endings and missing final newline round-trip unchanged.

import { diffIndices } from 'node-diff3';

/** What a revert did: the text, and how many of the write's changes it took back or kept. */
export interface RevertResult {
  text: string;
  /** Changes of the agent's write that went back to the text before it. */
  reverted: number;
  /** Changes that stayed because the user edited the same lines. */
  kept: number;
}

export interface Hunk {
  /** Offset and length in the origin (the agent's `after`). */
  start: number;
  length: number;
  /** The other buffer's lines for that span. */
  content: string[];
  otherLength: number;
}

export const lines = (text: string): string[] => text.split('\n');

export function hunksOf(origin: string[], other: string[]): Hunk[] {
  return diffIndices(origin, other).map((h) => ({
    start: h.buffer1[0],
    length: h.buffer1[1],
    content: h.buffer2Content,
    otherLength: h.buffer2[1],
  }));
}

/**
 * Where a boundary of the origin lies in the user's text. A boundary at the
 * start of an agent change sits after lines the user inserted exactly there;
 * one at its end sits before them, so those lines stay outside the change.
 */
export function mapBoundary(user: readonly Hunk[], at: number, start: boolean): number {
  let delta = 0;
  for (const h of user) {
    const end = h.start + h.length;
    if (end <= at && (start || !(h.length === 0 && h.start === at))) delta += h.otherLength - h.length;
  }
  return at + delta;
}

/** Whether the user's change and the agent's change touch the same lines, or cannot be told apart. */
function collides(agent: Hunk, user: Hunk): boolean {
  const agentEnd = agent.start + agent.length;
  const userEnd = user.start + user.length;
  if (agent.length > 0) return user.start < agentEnd && agent.start < userEnd;
  // An agent deletion sits between two lines: lines the user inserted there come in an unknown order.
  if (user.length === 0) return user.start === agent.start;
  return user.start < agent.start && agent.start < userEnd;
}

const sameLines = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((line, i) => line === y[i]);

/**
 * Takes back one agent write (`before` → `after`) from the note's `current`
 * text. A change only the agent made goes back to `before`; lines the user
 * changed stay; a line the user only added or removed next to an agent change
 * does not keep that change. A change on lines the user also changed counts as
 * kept, unless the user already restored exactly what `before` had.
 */
export function revertWrite(current: string, write: { before: string; after: string }): RevertResult {
  const origin = lines(write.after);
  const target = [...lines(current)];
  const agent = hunksOf(origin, lines(write.before));
  const user = hunksOf(origin, lines(current));
  let reverted = 0;
  let kept = 0;
  const apply: { at: number; remove: number; insert: string[] }[] = [];
  for (const h of agent) {
    const hits = user.filter((u) => collides(h, u));
    if (hits.length === 0) {
      const at = mapBoundary(user, h.start, true);
      apply.push({ at, remove: h.length === 0 ? 0 : mapBoundary(user, h.start + h.length, false) - at, insert: h.content });
      reverted++;
    } else if (hits.length === 1 && hits[0].start === h.start && hits[0].length === h.length && sameLines(hits[0].content, h.content)) {
      reverted++; // The user already put the old lines back.
    } else {
      kept++;
    }
  }
  for (const a of apply.reverse()) target.splice(a.at, a.remove, ...a.insert);
  return { text: target.join('\n'), reverted, kept };
}

/** How many changes (hunks) a write made. */
export function changeCount(before: string | null, after: string): number {
  if (before === null) return 1;
  return diffIndices(lines(before), lines(after)).length;
}

/**
 * The 0-based line in `current` of the first place where `agent` differs from
 * `origin`, found again in the user's text after `agent`; null when they do
 * not differ.
 */
export function firstChangeLine(origin: string, agent: string, current: string): number | null {
  const first = diffIndices(lines(origin), lines(agent))[0];
  if (!first) return null;
  const currentLines = lines(current);
  const user = hunksOf(lines(agent), currentLines);
  const at = mapBoundary(user, first.buffer2[0], true);
  return Math.max(0, Math.min(at, currentLines.length - 1));
}
