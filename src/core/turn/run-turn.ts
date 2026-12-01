// Runs one turn (prompt and reply) on a Copilot session, for chat and editor
// actions alike. A turn ends on completion, cancel, a CLI error or inactivity;
// it never has a fixed total time limit. See fix-turn-timeout-and-cancel.
// Moved from src/turnRunner.ts by chat-transcript: it now takes the
// CopilotSession port and core TurnEvents, and passes every event on.

import type { CopilotSession } from '../ports/copilot-session';
import type { TurnEvent } from './events';

/** The part of a CopilotSession a turn needs; tests pass a fake. */
export type TurnSession = Pick<CopilotSession, 'send' | 'on' | 'abort'>;

export type TurnStatus = 'completed' | 'cancelled' | 'failed' | 'inactive';

export interface TurnResult {
  status: TurnStatus;
  /** The main agent's reply text received so far (the full reply when completed). */
  text: string;
  /** Reason for `failed` and `inactive`. */
  error?: string;
  /** For turns that did not complete: whether the CLI confirmed the end with `session.idle`. */
  cancelConfirmed?: boolean;
  /** The CLI stopped unexpectedly during the turn (runtime-crash-recovery); its session is gone. */
  runtimeLost?: true;
}

/**
 * The abort reason when the CLI stopped unexpectedly (runtime-crash-recovery,
 * Decision 3): the turn ends at once, without asking the dead CLI to confirm.
 */
export class RuntimeLost extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuntimeLost';
  }
}

/** True for a RuntimeLost, also from another copy of this module (checked by name). */
export function isRuntimeLost(value: unknown): value is RuntimeLost {
  return value instanceof Error && value.name === 'RuntimeLost';
}

export interface TurnTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RunTurnOptions {
  /** Called with each streamed text chunk of the main agent while the turn is running, never afterwards. */
  onDelta?: (delta: string) => void;
  /** Called with every event while the turn is running, never afterwards (chat-transcript). */
  onEvent?: (event: TurnEvent) => void;
  /** Aborting it cancels the turn on the CLI. */
  signal?: AbortSignal;
  inactivityMs?: number;
  abortConfirmMs?: number;
  timers?: TurnTimers;
}

/** A turn ends when the CLI sends no event for this long. */
export const INACTIVITY_LIMIT_MS = 5 * 60_000;
/** How long to wait for the CLI to confirm a cancel or error with `session.idle`. */
export const ABORT_CONFIRM_MS = 10_000;
export const INACTIVITY_MESSAGE = 'Copilot did not respond for 5 minutes.';

const defaultTimers: TurnTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function runTurn(session: TurnSession, prompt: string, options: RunTurnOptions = {}): Promise<TurnResult> {
  const {
    onDelta,
    onEvent,
    signal,
    inactivityMs = INACTIVITY_LIMIT_MS,
    abortConfirmMs = ABORT_CONFIRM_MS,
    timers = defaultTimers,
  } = options;

  if (signal?.aborted) {
    return Promise.resolve({ status: 'cancelled', text: '', cancelConfirmed: true });
  }

  return new Promise<TurnResult>((resolve) => {
    let phase: 'running' | 'ending' | 'done' = 'running';
    let text = '';
    let finalMessage = '';
    let endStatus: Exclude<TurnStatus, 'completed'> = 'cancelled';
    let endError: string | undefined;
    let inactivityTimer: unknown = null;
    let confirmTimer: unknown = null;
    let unsubscribe: () => void = () => {};

    const clearTimers = () => {
      if (inactivityTimer !== null) timers.clearTimeout(inactivityTimer);
      if (confirmTimer !== null) timers.clearTimeout(confirmTimer);
      inactivityTimer = confirmTimer = null;
    };

    const finish = (result: TurnResult) => {
      if (phase === 'done') return;
      phase = 'done';
      clearTimers();
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const endedResult = (cancelConfirmed: boolean): TurnResult => ({
      status: endStatus,
      text,
      ...(endError !== undefined ? { error: endError } : {}),
      cancelConfirmed,
    });

    // Stop forwarding output, optionally ask the CLI to stop, and wait for it
    // to report idle (or give up after abortConfirmMs).
    const startEnding = (status: Exclude<TurnStatus, 'completed'>, error: string | undefined, abortOnCli: boolean) => {
      if (phase !== 'running') return;
      phase = 'ending';
      endStatus = status;
      endError = error;
      if (inactivityTimer !== null) timers.clearTimeout(inactivityTimer);
      inactivityTimer = null;
      if (abortOnCli) {
        session.abort().catch(() => { /* the confirm timer still ends the turn */ });
      }
      confirmTimer = timers.setTimeout(() => finish(endedResult(false)), abortConfirmMs);
    };

    const armInactivity = () => {
      if (inactivityTimer !== null) timers.clearTimeout(inactivityTimer);
      inactivityTimer = timers.setTimeout(() => startEnding('inactive', INACTIVITY_MESSAGE, true), inactivityMs);
    };

    function onAbort() {
      if (isRuntimeLost(signal?.reason)) {
        // The CLI is gone: nothing can confirm the end, and abort() would go nowhere.
        if (phase === 'done') return;
        finish({ status: 'failed', text, error: (signal?.reason as RuntimeLost).message, cancelConfirmed: false, runtimeLost: true });
        return;
      }
      startEnding('cancelled', undefined, true);
    }

    // Subscribe before sending so no early event is missed.
    unsubscribe = session.on((event) => {
      if (phase === 'done') return;
      if (phase === 'running') {
        armInactivity();
        onEvent?.(event);
      }
      // A sub-agent's text is never the reply's own text.
      const mainAgent = event.agentId === undefined;
      switch (event.type) {
        case 'message-delta':
          if (phase === 'running' && mainAgent && event.delta) {
            text += event.delta;
            onDelta?.(event.delta);
          }
          break;
        case 'message':
          if (phase === 'running' && mainAgent && event.content) finalMessage = event.content;
          break;
        case 'error':
          startEnding('failed', event.message || 'Unknown error', false);
          break;
        case 'idle':
          if (phase === 'running') {
            finish({ status: 'completed', text: text || finalMessage });
          } else {
            finish(endedResult(true));
          }
          break;
      }
    });

    signal?.addEventListener('abort', onAbort);
    armInactivity();

    session.send({ prompt }).catch((error: unknown) => {
      if (phase !== 'running') return;
      finish({ status: 'failed', text, error: error instanceof Error ? error.message : String(error) });
    });
  });
}
