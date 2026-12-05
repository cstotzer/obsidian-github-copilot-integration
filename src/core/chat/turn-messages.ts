// The DOM-free steps of one chat turn (chat-view-split, design.md Q8): the
// two messages a turn adds, what an error before the turn started means, how
// a turn's result ends the reply, and the reply's final fields.

import type { TurnResult } from '../turn/run-turn';
import { isRuntimeNotRunning } from '../runtime/state';
import { isChatClosed } from './run-state';
import type { ChatMessage } from './types';
import type { ReplyOutcome } from './transcript/reducer';
import type { ReplyTranscript } from './transcript/reply-transcript';

/** Counts the turns of this process, so two turns in one millisecond never share an id. */
let turnSequence = 0;

/**
 * The user's message and the reply placeholder a turn adds, with the ids `<now>-<n>` and
 * `<now>-<n>-reply`; `n` is a counter of this process, so ids stay unique within a millisecond.
 */
export function newTurnMessages(content: string, now: number): { userMessage: ChatMessage; assistantMessage: ChatMessage } {
  const id = `${now}-${++turnSequence}`;
  return {
    userMessage: { id, role: 'user', content, timestamp: now },
    assistantMessage: { id: `${id}-reply`, role: 'assistant', content: '', timestamp: now, streaming: true },
  };
}

/**
 * What an error before the turn started means: Stop while waiting for Copilot to start (a confirmed
 * cancel), Copilot not running (the message says why and points to Reconnect), or a session that
 * could not be created.
 */
export function turnErrorResult(error: unknown): { result: TurnResult; notConnected: boolean } {
  if (error instanceof Error && error.name === 'AbortError') {
    return { result: { status: 'cancelled', text: '', cancelConfirmed: true }, notConnected: false };
  }
  const message = error instanceof Error ? error.message : 'Unknown error';
  return { result: { status: 'failed', text: '', error: message }, notConnected: isRuntimeNotRunning(error) };
}

/** How a turn's result ends the reply (chat-transcript, design.md Decision 3). */
export function replyOutcome(result: TurnResult, reason?: unknown): ReplyOutcome {
  if (result.runtimeLost) return { status: 'stopped-unexpectedly', error: result.error };
  return {
    status: result.status,
    ...(result.error !== undefined ? { error: result.error } : {}),
    ...(result.status === 'cancelled' && isChatClosed(reason) ? { cause: 'chat-closed' as const } : {}),
  };
}

/**
 * The message is final: no later output reaches it. Running blocks stop, the note for how the turn
 * ended is added, and the reply text is only the agent's own text (Copy and Insert use it).
 */
export function finishReply(reply: ChatMessage, transcript: ReplyTranscript, result: TurnResult, started: number, now: number, reason?: unknown): void {
  const outcome = replyOutcome(result, reason);
  transcript.finish(outcome, result.text);
  const { tokens } = transcript.state;
  reply.content = transcript.replyText;
  reply.items = transcript.savedItems();
  reply.turn = {
    status: outcome.status,
    durationMs: now - started,
    ...(tokens.input ? { inputTokens: tokens.input } : {}),
    ...(tokens.output ? { outputTokens: tokens.output } : {}),
  };
  reply.streaming = false;
}
