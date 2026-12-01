// One reply's transcript while its turn runs (chat-transcript design.md
// Decision 4): the reducer state, the anomalies logged at warn, the saved form
// refreshed at most once per second, and the end of the reply.

import type { Log } from '../../diagnostics/logger';
import type { TurnEvent } from '../../turn/events';
import type { SavedItem, TranscriptItem } from './items';
import {
  ROOT, addText, emptyTranscript, finish, listItems, reduce, toolCounts, transcriptTree,
  type ReduceResult, type ReplyOutcome, type TranscriptState,
} from './reducer';
import { replyText } from './reply-text';
import { toSavedItems } from './saved';

/** How often the live saved form is refreshed while the reply runs. */
export const SAVED_REFRESH_MS = 1_000;

export class ReplyTranscript {
  private current: TranscriptState = emptyTranscript();
  private lastSaved = -Infinity;
  private savedCache: SavedItem[] = [];

  constructor(
    private readonly log: Log,
    private readonly now: () => number = Date.now,
  ) {}

  get state(): TranscriptState {
    return this.current;
  }

  /** Applies one event; returns the ids of the items that changed. */
  apply(event: TurnEvent): string[] {
    return this.take(reduce(this.current, event));
  }

  /** Ends the reply; adds the final message when no text arrived as events. */
  finish(outcome: ReplyOutcome, finalText?: string): string[] {
    const at = this.now();
    const changed: string[] = [];
    if (finalText && !replyText(listItems(this.current, ROOT)).trim()) changed.push(...this.take(addText(this.current, finalText, at)));
    changed.push(...this.take(finish(this.current, outcome, at)));
    this.lastSaved = -Infinity;
    return changed;
  }

  /** The reply's own text: the main agent's text items joined by a blank line. */
  get replyText(): string {
    return replyText(listItems(this.current, ROOT));
  }

  /** The whole transcript, each sub-agent with its own items. */
  tree(): TranscriptItem[] {
    return transcriptTree(this.current);
  }

  /** The saved form now. */
  savedItems(): SavedItem[] {
    this.savedCache = toSavedItems(this.tree());
    this.lastSaved = this.now();
    return this.savedCache;
  }

  /** The saved form, computed again at most once per SAVED_REFRESH_MS; null when not due. */
  savedItemsIfDue(): SavedItem[] | null {
    if (this.now() - this.lastSaved < SAVED_REFRESH_MS) return null;
    return this.savedItems();
  }

  /** Tool calls (sub-agents included) and denied calls. */
  counts(): { tools: number; denied: number } {
    return toolCounts(this.current);
  }

  private take(result: ReduceResult): string[] {
    this.current = result.state;
    for (const anomaly of result.anomalies) {
      if (anomaly.kind === 'tool-without-start') {
        this.log.warn('Tool event without a matching start', { toolCallId: anomaly.toolCallId, event: anomaly.eventType });
      } else if (anomaly.kind === 'agent-without-start') {
        this.log.warn('Sub-agent event without a matching start', { agentId: anomaly.agentId, event: anomaly.eventType });
      } else if (anomaly.kind === 'unknown-ending') {
        this.log.warn('Tool ended without a known ending, shown as failed', { toolCallId: anomaly.toolCallId, code: anomaly.code });
      } else {
        this.log.warn('Approval card answer without a matching request', { requestId: anomaly.requestId });
      }
    }
    return result.changed;
  }
}
