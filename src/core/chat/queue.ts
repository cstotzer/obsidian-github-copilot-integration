// The chat queue (chat-queue, design.md Decision 1): messages typed while a
// turn runs wait here and are sent one by one after a completed turn. Any
// other ending holds the queue; a held message is sent only by its Play.
// Pure: no Obsidian, SDK, CodeMirror or Node.
import type { Log } from '../diagnostics/logger';
import type { TurnResult } from '../turn/run-turn';

/** A selection from a note, attached to the chat input as a chip. */
export interface SelectionContext {
  text: string;
  /** The source note's file name. */
  sourceFile: string;
  /** The source note's vault path and the lines the selection covered, 1-based (vault-context). */
  path: string;
  fromLine: number;
  toLine: number;
}

export interface QueuedMessage {
  id: string;
  text: string;
  selection: SelectionContext | null;
}

/** How a turn ended, as the queue sees it (design.md D-c). */
export type TurnEnding = 'completed' | 'cancelled' | 'failed' | 'inactive' | 'runtime-lost' | 'not-connected';

/** What took queued messages back into the input. */
export type TakeBackTrigger = 'up' | 'edit' | 'new-conversation' | 'switch';

let lastId = 0;
const defaultId = (): string => `queued-${Date.now()}-${++lastId}`;

/**
 * One queue per chat view. The view calls every mutation and re-renders after
 * it. Logs from `chat-session` (design.md Decision 8), never a message's text.
 */
export class ChatQueue {
  private messages: QueuedMessage[] = [];
  private isHeld = false;
  private running = false;

  constructor(private readonly log: Log, private readonly newId: () => string = defaultId) {}

  get items(): readonly QueuedMessage[] {
    return this.messages;
  }

  /** Nothing is sent automatically while held; ends when the queue is empty. */
  get held(): boolean {
    return this.isHeld;
  }

  get turnRunning(): boolean {
    return this.running;
  }

  /** Queues the trimmed text; null for a blank one. Held stays held. */
  add(text: string, selection: SelectionContext | null): QueuedMessage | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const message: QueuedMessage = { id: this.newId(), text: trimmed, selection };
    this.messages.push(message);
    this.log.debug('Message queued', { length: this.messages.length });
    return message;
  }

  /** Removes and returns every message, in order; held ends. */
  takeAll(trigger: TakeBackTrigger): QueuedMessage[] {
    const taken = this.messages;
    this.messages = [];
    this.isHeld = false;
    if (taken.length > 0) this.log.debug('Queued messages taken back', { count: taken.length, trigger });
    return taken;
  }

  /** Removes and returns one message; held ends when it was the last. */
  take(id: string, trigger: TakeBackTrigger): QueuedMessage | null {
    const message = this.remove(id);
    if (!message) return null;
    this.log.debug('Queued messages taken back', { count: 1, trigger });
    return message;
  }

  turnStarted(): void {
    this.running = true;
  }

  /**
   * A turn ended. Completed and not held: removes and returns the first
   * message to send next. Any other ending holds a non-empty queue.
   */
  turnEnded(ending: TurnEnding): QueuedMessage | null {
    this.running = false;
    if (this.messages.length === 0) return null;
    if (ending === 'completed') {
      if (this.isHeld) return null;
      const next = this.messages.shift() ?? null;
      this.log.debug('Sending queued message', { remaining: this.messages.length });
      return next;
    }
    if (!this.isHeld) {
      this.isHeld = true;
      this.log.info('Queue held', { count: this.messages.length, reason: ending });
    }
    return null;
  }

  /**
   * Holds a non-empty queue that is not held while no turn runs (message-regenerate, design.md
   * Decision 7): text queued while a regenerate waited for Copilot, which then sent nothing. Logs
   * "Queue held" with the reason; does nothing on an empty or held queue or while a turn runs.
   */
  hold(reason: string): void {
    if (this.messages.length === 0 || this.isHeld || this.running) return;
    this.isHeld = true;
    this.log.info('Queue held', { count: this.messages.length, reason });
  }

  /** Removes and returns a held message to send now; only while held and no turn runs. */
  play(id: string): QueuedMessage | null {
    if (!this.isHeld || this.running) return null;
    const message = this.remove(id);
    if (!message) return null;
    this.log.debug('Held message played', { held: this.messages.length });
    return message;
  }

  private remove(id: string): QueuedMessage | null {
    const index = this.messages.findIndex((m) => m.id === id);
    if (index < 0) return null;
    const [message] = this.messages.splice(index, 1);
    if (this.messages.length === 0) this.isHeld = false;
    return message;
  }
}

/** The queue's view of a turn's result; `notConnected` when it failed with RuntimeNotRunning. */
export function turnEnding(result: TurnResult, notConnected: boolean): TurnEnding {
  if (result.runtimeLost) return 'runtime-lost';
  if (notConnected) return 'not-connected';
  return result.status;
}

/** The input's text after a take-back: the taken texts, then the current input when not blank, joined by a blank line. */
export function takeBackText(taken: readonly QueuedMessage[], current: string): string {
  const parts = taken.map((m) => m.text);
  if (current.trim()) parts.push(current);
  return parts.join('\n\n');
}
