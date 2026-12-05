// The review set (vault-tools; design.md of turn-review, Decisions 2 to 6): one
// open review per note and conversation, built from the journal's applied
// writes and spanning turns. Accept closes a review; Decline takes the agent's
// parts back by three-way merge inside one vault transform, keeping the user's
// edits (a created note goes to the trash while the user did not edit it).
// In memory only; only the count of open reviews is kept for the next start.
// Log lines name paths, never note text.

import type { Log } from '../diagnostics/logger';
import { Emitter } from '../events/emitter';
import type { ReviewCountStore } from '../ports/review-count';
import type { VaultPort } from '../ports/vault';
import type { UndoEntry } from './journal';
import type { WriteToolName } from './plan';
import { highlightLines, NO_HIGHLIGHTS, type Highlights } from './highlights';
import { changeCount, firstChangeLine, revertWrite } from './three-way';

/** How many tool call → conversation bindings are kept; the oldest is dropped beyond. */
export const REVIEW_BINDINGS_CAP = 1_000;
/** How many recorded writes wait for their binding; the oldest is dropped beyond. */
export const REVIEW_UNBOUND_CAP = 20;

/** What started an accept or a decline; only logged. */
export type ReviewTrigger = 'button' | 'all' | 'command' | 'switch' | 'new-conversation' | 'delete';

export interface ReviewPart {
  readonly toolCallId: string;
  /** The turn's key: the `user-turn` event id, or `local-<n>` before it. */
  readonly turn: string;
  readonly tool: WriteToolName;
  readonly before: string | null;
  readonly after: string;
  readonly at: number;
  /** How many changes (hunks) the write made. */
  readonly changes: number;
}

export interface Review {
  readonly conversationId: string;
  /** Follows renames. */
  path: string;
  /** The first part's before was null. */
  readonly created: boolean;
  readonly baseline: string | null;
  /** Oldest first. */
  readonly parts: ReviewPart[];
}

/** A row of the Changed notes block. */
export interface ReviewRow {
  path: string;
  created: boolean;
  changes: number;
  /** Time of the newest part. */
  at: number;
}

export type DeclineOutcome =
  | { type: 'declined'; path: string; how: 'reverted' | 'trashed'; reverted: number; kept: number }
  | { type: 'refused'; path: string; reason: 'note-edited' | 'note-missing' }
  | { type: 'failed'; path: string };

export interface ReviewSetOptions {
  port: VaultPort;
  /** The `vault-tools` log. */
  log: Log;
  now?: () => number;
  /** Called once for each applied decline, for the agent's line (Decision 7). */
  onDeclined?: (conversationId: string, outcome: Extract<DeclineOutcome, { type: 'declined' }>) => void;
  /** Where the count of open reviews is written when it changes (Decision 10). */
  count?: ReviewCountStore;
}

const key = (conversationId: string, path: string): string => `${conversationId}\u0000${path}`;

export class ReviewSet {
  /** Open reviews in the order they were opened. */
  private reviews = new Map<string, Review>();
  /** Tool call id → conversation and turn, oldest first. */
  private readonly bindings = new Map<string, { conversationId: string; turn: string }>();
  /** Writes recorded before their binding, by tool call id, oldest first. */
  private readonly unbound = new Map<string, UndoEntry>();
  /** Declines in progress by review key: a second call gets the same outcome. */
  private readonly running = new Map<string, Promise<DeclineOutcome>>();
  private readonly events: Emitter<{ changed: string }>;
  private readonly now: () => number;
  private writtenCount = 0;

  constructor(private readonly options: ReviewSetOptions) {
    this.now = options.now ?? (() => Date.now());
    this.events = new Emitter((error) => options.log.error('A review listener failed', error));
  }

  /** The number of open reviews across conversations. */
  get openCount(): number {
    return this.reviews.size;
  }

  /** Calls `listener` with the conversation id of each review that opened, changed or closed. */
  subscribe(listener: (conversationId: string) => void): () => void {
    return this.events.subscribe('changed', listener);
  }

  /** A write's tool call runs in this conversation and turn. */
  bind(toolCallId: string, conversationId: string, turn: string): void {
    this.bindings.delete(toolCallId);
    this.bindings.set(toolCallId, { conversationId, turn });
    if (this.bindings.size > REVIEW_BINDINGS_CAP) {
      const oldest = this.bindings.keys().next().value;
      if (oldest !== undefined) this.bindings.delete(oldest);
    }
    const waiting = this.unbound.get(toolCallId);
    if (waiting) {
      this.unbound.delete(toolCallId);
      this.attach(waiting, conversationId, turn);
    }
  }

  /** An applied write (the journal's `onRecorded`). */
  add(entry: UndoEntry): void {
    const binding = this.bindings.get(entry.id);
    if (binding) {
      this.attach(entry, binding.conversationId, binding.turn);
      return;
    }
    this.unbound.set(entry.id, entry);
    if (this.unbound.size > REVIEW_UNBOUND_CAP) {
      const oldest = this.unbound.keys().next().value;
      if (oldest !== undefined) {
        const dropped = this.unbound.get(oldest);
        this.unbound.delete(oldest);
        this.options.log.debug(`Review part dropped, no conversation: ${dropped?.path ?? ''}`);
      }
    }
  }

  /** The conversation's open reviews, oldest first. */
  list(conversationId: string): ReviewRow[] {
    return [...this.reviews.values()]
      .filter((r) => r.conversationId === conversationId)
      .map((r) => ({
        path: r.path,
        created: r.created,
        changes: r.parts.reduce((sum, p) => sum + p.changes, 0),
        at: r.parts[r.parts.length - 1].at,
      }));
  }

  /** The open reviews of a note, across conversations (the command's pick). */
  reviewsOf(path: string): { conversationId: string; at: number }[] {
    return [...this.reviews.values()]
      .filter((r) => r.path === path)
      .map((r) => ({ conversationId: r.conversationId, at: r.parts[r.parts.length - 1].at }));
  }

  /**
   * The lines the agent added or changed in `current`, over every conversation's open review of the note, and the
   * lines above which it removed lines (change-highlights, Decision 2). A created note has none. Never throws.
   */
  highlightsOf(path: string, current: string): Highlights {
    const open = [...this.reviews.values()].filter((r) => r.path === path && !r.created);
    if (open.length === 0) return NO_HIGHLIGHTS;
    const started = Date.now();
    try {
      const marked = new Set<number>();
      const removals = new Set<number>();
      for (const review of open) {
        const result = highlightLines(review.parts, current);
        result.lines.forEach((n) => marked.add(n));
        result.removals.forEach((n) => removals.add(n));
      }
      const result = { lines: [...marked].sort((x, y) => x - y), removals: [...removals].sort((x, y) => x - y) };
      this.options.log.debug(`Review highlights computed: ${path} (${result.lines.length} lines, ${result.removals.length} removals, ${Date.now() - started} ms)`);
      return result;
    } catch (error) {
      this.options.log.error(`Editor highlights failed: ${path}`, error);
      return NO_HIGHLIGHTS;
    }
  }

  /** The 0-based line of the review's first change in the note now; null for a created note, a note without a change, or a note that cannot be read. */
  async firstChange(conversationId: string, path: string): Promise<number | null> {
    const review = this.reviews.get(key(conversationId, path));
    if (!review || review.baseline === null) return null;
    try {
      const current = await this.options.port.readFresh(path);
      return firstChangeLine(review.baseline, review.parts[review.parts.length - 1].after, current);
    } catch {
      return null;
    }
  }

  /** Closes the review without changing the note; null when there is none. */
  accept(conversationId: string, path: string, trigger: ReviewTrigger): { path: string; changes: number } | null {
    const review = this.reviews.get(key(conversationId, path));
    if (!review) return null;
    const changes = review.parts.reduce((sum, p) => sum + p.changes, 0);
    this.close(review);
    this.options.log.info(`Review accepted by ${trigger}: ${path} (${changes} changes)`);
    return { path, changes };
  }

  /** Accepts every open review of the conversation, oldest first. */
  acceptAll(conversationId: string, trigger: ReviewTrigger): { path: string; changes: number }[] {
    const accepted: { path: string; changes: number }[] = [];
    for (const row of this.list(conversationId)) {
      const result = this.accept(conversationId, row.path, trigger);
      if (result) accepted.push(result);
    }
    return accepted;
  }

  /** Declines one review; null when there is none. Never rejects. */
  decline(conversationId: string, path: string, trigger: ReviewTrigger): Promise<DeclineOutcome> | null {
    const k = key(conversationId, path);
    const running = this.running.get(k);
    if (running) return running;
    const review = this.reviews.get(k);
    if (!review) return null;
    const promise = this.run(review, trigger).finally(() => this.running.delete(k));
    this.running.set(k, promise);
    return promise;
  }

  /** Declines every open review of the conversation, oldest first, one after the other. */
  async declineAll(conversationId: string, trigger: ReviewTrigger): Promise<DeclineOutcome[]> {
    const outcomes: DeclineOutcome[] = [];
    for (const row of this.list(conversationId)) {
      const outcome = await this.decline(conversationId, row.path, trigger);
      if (outcome) outcomes.push(outcome);
    }
    return outcomes;
  }

  /** The vault renamed a note or a folder: reviews at or under `oldPath` move. */
  renamed(oldPath: string, newPath: string): void {
    const moved = [...this.reviews.values()].filter((r) => r.path === oldPath || r.path.startsWith(`${oldPath}/`));
    if (moved.length === 0) return;
    for (const review of moved) {
      this.reviews.delete(key(review.conversationId, review.path));
      const path = newPath + review.path.slice(oldPath.length);
      this.options.log.debug(`Review moved: ${review.path} -> ${path}`);
      review.path = path;
      const clash = this.reviews.get(key(review.conversationId, path));
      if (clash) {
        clash.parts.push(...review.parts);
        clash.parts.sort((a, b) => a.at - b.at);
      } else {
        this.reviews.set(key(review.conversationId, path), review);
      }
    }
    for (const id of new Set(moved.map((r) => r.conversationId))) this.events.emit('changed', id);
  }

  /** The vault deleted a note or a folder: the open reviews at or under it close without a notice. */
  deleted(path: string): void {
    for (const review of [...this.reviews.values()].filter((r) => r.path === path || r.path.startsWith(`${path}/`))) {
      this.close(review);
      this.options.log.info(`Review closed: note deleted: ${review.path}`);
    }
  }

  private attach(entry: UndoEntry, conversationId: string, turn: string): void {
    const started = this.now();
    const changes = changeCount(entry.before, entry.after);
    this.options.log.debug(`Review changes computed: ${entry.path} (${changes} changes, ${this.now() - started} ms)`);
    const part: ReviewPart = { toolCallId: entry.id, turn, tool: entry.tool, before: entry.before, after: entry.after, at: entry.at, changes };
    const k = key(conversationId, entry.path);
    const open = this.reviews.get(k);
    if (open) {
      open.parts.push(part);
      this.options.log.debug(`Review part added: ${entry.path} (${open.parts.length} parts)`);
    } else {
      this.reviews.set(k, { conversationId, path: entry.path, created: entry.before === null, baseline: entry.before, parts: [part] });
      this.options.log.debug(`Review opened: ${entry.path}`);
    }
    this.changed(conversationId);
  }

  private close(review: Review): void {
    this.reviews.delete(key(review.conversationId, review.path));
    this.changed(review.conversationId);
  }

  private changed(conversationId: string): void {
    this.writeCount();
    this.events.emit('changed', conversationId);
  }

  private writeCount(): void {
    const store = this.options.count;
    if (!store || this.writtenCount === this.reviews.size) return;
    this.writtenCount = this.reviews.size;
    try {
      store.write(this.writtenCount);
    } catch (error) {
      this.options.log.warn('The count of open reviews could not be stored', error);
    }
  }

  private async run(review: Review, trigger: ReviewTrigger): Promise<DeclineOutcome> {
    const log = this.options.log;
    const path = review.path;
    let outcome: DeclineOutcome;
    try {
      outcome = review.created ? await this.declineCreated(review) : await this.declineEdited(review);
    } catch (error) {
      log.error(`Decline of ${path} by ${trigger} failed`, error);
      return { type: 'failed', path };
    }
    switch (outcome.type) {
      case 'declined':
        this.close(review);
        log.info(`Review declined by ${trigger}: ${path} (${outcome.how === 'trashed' ? 'moved to trash' : `${outcome.reverted} changes reverted`})`);
        if (outcome.kept > 0) log.info(`Decline kept user-edited changes: ${path} (${outcome.kept})`);
        try {
          this.options.onDeclined?.(review.conversationId, outcome);
        } catch (error) {
          log.error('A review listener failed', error);
        }
        break;
      case 'refused':
        log.warn(`Decline refused by ${trigger} (${outcome.reason === 'note-edited' ? 'note edited' : 'note missing'}): ${path}`);
        if (outcome.reason === 'note-missing') this.close(review);
        break;
      case 'failed':
        break;
    }
    return outcome;
  }

  private async declineEdited(review: Review): Promise<DeclineOutcome> {
    const parts = [...review.parts].reverse();
    let reverted = 0;
    let kept = 0;
    const result = await this.options.port.transform(review.path, (text) => {
      let next = text;
      reverted = 0;
      kept = 0;
      for (const part of parts) {
        if (part.before === null) continue;
        const r = revertWrite(next, { before: part.before, after: part.after });
        next = r.text;
        reverted += r.reverted;
        kept += r.kept;
      }
      return next === text ? null : next;
    });
    if (result === 'missing') return { type: 'refused', path: review.path, reason: 'note-missing' };
    return { type: 'declined', path: review.path, how: 'reverted', reverted, kept };
  }

  private async declineCreated(review: Review): Promise<DeclineOutcome> {
    const { parts, path } = review;
    // Every write after the first must start from what the previous one left: the user did not type between them.
    const untouched = parts.every((part, i) => i === 0 || part.before === parts[i - 1].after);
    if (!untouched) return { type: 'refused', path, reason: 'note-edited' };
    const result = await this.options.port.trashIfUnchanged(path, parts[parts.length - 1].after);
    if (result === 'changed') return { type: 'refused', path, reason: 'note-edited' };
    if (result === 'missing') return { type: 'refused', path, reason: 'note-missing' };
    return { type: 'declined', path, how: 'trashed', reverted: 0, kept: 0 };
  }
}
