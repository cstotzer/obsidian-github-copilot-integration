// What one chat view is running (chat-view-split, design.md Q3): the
// conversation it shows, the conversation of its running turn, that turn's
// AbortController, whether a turn is active and whether a regenerate waits for
// Copilot. It is the only place that sets them. `onChange` tells the view
// which change happened, so the DOM is touched at the same moments as before.

/**
 * The abort reason of a turn whose chat view is closing (gap-cleanup-2,
 * Decision 4): the reply is cancelled and its running blocks read
 * "cancelled: chat closed".
 */
export class ChatClosed extends Error {
  constructor() {
    super('The chat was closed');
    this.name = 'ChatClosed';
  }
}

/** True for a ChatClosed, also from another copy of this module (checked by name). */
export function isChatClosed(value: unknown): value is ChatClosed {
  return value instanceof Error && value.name === 'ChatClosed';
}

export type RunChange = 'turn-started' | 'turn-ended' | 'stop-requested' | 'regenerate-busy' | 'current-thread';

export class ChatRunState {
  private current: string | null = null;
  private turnThread: string | null = null;
  private controller: AbortController | null = null;
  private active = false;
  private regenerating = false;
  private stopAsked = false;
  private readonly listeners = new Set<(change: RunChange) => void>();

  /** The conversation this view shows. */
  get currentThreadId(): string | null {
    return this.current;
  }

  /** The conversation of the running turn; approval card answers go to its session. */
  get turnThreadId(): string | null {
    return this.turnThread;
  }

  /** A turn runs in this view. */
  get turnActive(): boolean {
    return this.active;
  }

  /** A regenerate waits for Copilot, from the click until its resend has started. */
  get regenerateBusy(): boolean {
    return this.regenerating;
  }

  /** A turn or a regenerate runs: the running class, no Edit or Regenerate. */
  get running(): boolean {
    return this.active || this.regenerating;
  }

  /** A turn's controller is set: the button stops instead of sending. */
  get hasTurn(): boolean {
    return this.controller !== null;
  }

  /** Stop was asked and the turn has not ended: the button is disabled. */
  get stopRequested(): boolean {
    return this.stopAsked;
  }

  setCurrentThread(id: string | null): void {
    this.current = id;
    this.emit('current-thread');
  }

  /** A turn of conversation `threadId` starts: a new controller, whose signal is the turn's. */
  startTurn(threadId: string): AbortSignal {
    const controller = new AbortController();
    this.controller = controller;
    this.turnThread = threadId;
    this.active = true;
    this.stopAsked = false;
    this.emit('turn-started');
    return controller.signal;
  }

  /** The turn that was started with `signal` ended; a newer turn's controller stays. */
  endTurn(signal: AbortSignal): void {
    if (this.controller?.signal === signal) {
      this.controller = null;
      this.turnThread = null;
    }
    this.active = false;
    this.stopAsked = false;
    this.emit('turn-ended');
  }

  /** Stop: asks a turn that was not aborted yet to stop. True when it did. */
  requestStop(): boolean {
    const controller = this.controller;
    if (!controller || controller.signal.aborted) return false;
    controller.abort();
    this.stopAsked = true;
    this.emit('stop-requested');
    return true;
  }

  /** Aborts a turn that was not aborted yet, without Stop's state (a lost CLI, a closing view). */
  abortTurn(reason?: unknown): void {
    const controller = this.controller;
    if (!controller || controller.signal.aborted) return;
    if (reason === undefined) controller.abort();
    else controller.abort(reason);
  }

  setRegenerateBusy(on: boolean): void {
    this.regenerating = on;
    this.emit('regenerate-busy');
  }

  /** The conversations this view holds: the one it shows and the one of its running turn (conversation-retention, Decision 6). */
  heldThreadIds(): string[] {
    return [this.current, this.turnThread].filter((id): id is string => typeof id === 'string');
  }

  /** Calls `listener` after each change; returns the unsubscribe. */
  onChange(listener: (change: RunChange) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(change: RunChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }
}
