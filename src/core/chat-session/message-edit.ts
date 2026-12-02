// Editing a user message (message-edit, design.md Decisions 1, 2, 3 and 6):
// recording a message's place in the Copilot session, deciding between a
// rewind and a reset, reading the CLI's answer and dropping the messages.
// Pure functions on the chat data; the session manager and the edit flow call them.

import type { ChatMessage, ChatThread } from '../chat/types';
import type { RewindAnswer } from '../ports/copilot-session';
import type { TurnEvent } from '../turn/events';

/**
 * Records the first `user-turn` of a turn on that turn's user message. A later
 * one in the same turn (the CLI may add its own user messages) and a message
 * that already has a place are left alone. Returns true when it recorded one.
 */
export function recordUserTurn(message: ChatMessage, event: TurnEvent): boolean {
  if (event.type !== 'user-turn' || message.role !== 'user' || message.cli) return false;
  message.cli = { sessionId: event.sessionId, eventId: event.eventId };
  return true;
}

export type EditPlan =
  /** Cut the session back to just before `eventId`. */
  | { kind: 'rewind'; sessionId: string; eventId: string; removed: number }
  /** No cut is possible: reset Copilot's memory. `removed` counts the message and every later one. */
  | { kind: 'reset'; removed: number };

/** What `editPlan` needs to know about the session, which only the caller can see. */
export interface EditPlanOptions {
  /** Whether the conversation's last recorded session may be used by this view (it is not one this view dropped). */
  lastSessionUsable: boolean;
}

/** The index of a message in the thread, or -1. */
function indexOfMessage(thread: ChatThread, messageId: string): number {
  return thread.messages.findIndex((m) => m.id === messageId);
}

/** Rewind when the message has a valid place in the conversation's last, usable session; else reset. Null for an unknown message. */
export function editPlan(thread: ChatThread, messageId: string, options: EditPlanOptions): EditPlan | null {
  const index = indexOfMessage(thread, messageId);
  if (index === -1) return null;
  const removed = thread.messages.length - index;
  const cli = thread.messages[index].cli;
  const ids = thread.sessionIds ?? [];
  const last = ids[ids.length - 1];
  const valid = !!cli && typeof cli.sessionId === 'string' && cli.sessionId !== '' && typeof cli.eventId === 'string' && cli.eventId !== '';
  if (valid && options.lastSessionUsable && last === cli.sessionId && thread.newSessionNext !== true) {
    return { kind: 'rewind', sessionId: cli.sessionId, eventId: cli.eventId, removed };
  }
  return { kind: 'reset', removed };
}

export type RewindOutcome =
  | { ok: true; eventsRemoved?: number; cleanupWarning?: { outcome: string; error?: string } }
  | { ok: false; outcome: string; error?: string };

const CLEANUP_OUTCOMES = new Set(['checkpoint-cleanup-failed', 'snapshot-prune-failed']);

/** Reads the CLI's answer: success, the two cleanup outcomes as done with a warning, everything else (also an unknown outcome) as failed. */
export function mapRewindOutcome(answer: RewindAnswer): RewindOutcome {
  const eventsRemoved = answer.eventsRemoved !== undefined ? { eventsRemoved: answer.eventsRemoved } : {};
  if (answer.outcome === 'success') return { ok: true, ...eventsRemoved };
  if (CLEANUP_OUTCOMES.has(answer.outcome)) {
    return { ok: true, ...eventsRemoved, cleanupWarning: { outcome: answer.outcome, ...(answer.error !== undefined ? { error: answer.error } : {}) } };
  }
  return { ok: false, outcome: answer.outcome, ...(answer.error !== undefined ? { error: answer.error } : {}) };
}

/**
 * Removes the message and every later one and sets `updated`; `sessionIds`
 * stays, so a delete still removes every session. Returns the removed messages
 * (empty for an unknown message).
 */
export function dropFrom(thread: ChatThread, messageId: string, now: () => number = Date.now): ChatMessage[] {
  const index = indexOfMessage(thread, messageId);
  if (index === -1) return [];
  const removed = thread.messages.splice(index);
  thread.updated = now();
  return removed;
}
