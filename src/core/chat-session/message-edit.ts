// The decisions of editing a sent message (message-edit, design.md Decisions
// 3, 4, 8 and 10): whether the edit rewinds Copilot's session or resets it, how
// Copilot's answer to a rewind counts, the drop of the removed messages and the
// confirm dialog's text. Pure: the flow that uses them is in src/ui/chat/message-edit.ts.

import { ownMessages, type ChatThread } from '../chat/types';
import type { RewindAnswer } from '../ports/copilot-session';

/** How an edit makes Copilot forget the removed turns. */
export type EditMode =
  /** Rewind the conversation's last session to the message's own event. */
  | { kind: 'rewind'; sessionId: string; eventId: string }
  /** No rewind is possible: drop the session, the next message starts a new one. */
  | { kind: 'reset'; reason: 'no-record' | 'older-session' };

export interface EditPlan {
  /** The edited message's index in the conversation. */
  index: number;
  /** The messages removed: the edited one and everything after it; command blocks go too but are not counted (chat-commands). */
  removed: number;
  mode: EditMode;
}

/**
 * The plan for editing user message `messageId`, or null for an unknown or non-user message.
 * A rewind needs the message's record to name the conversation's last session and the
 * conversation not to be waiting for a new one; anything else is a reset.
 */
export function planEdit(thread: ChatThread | null | undefined, messageId: string): EditPlan | null {
  if (!thread) return null;
  const index = thread.messages.findIndex((m) => m.id === messageId);
  const message = thread.messages[index];
  if (!message || message.role !== 'user') return null;
  const removed = ownMessages({ messages: thread.messages.slice(index) }).length;
  const ids = thread.sessionIds ?? [];
  const last = ids[ids.length - 1];
  if (!message.cli) return { index, removed, mode: { kind: 'reset', reason: 'no-record' } };
  if (thread.newSessionNext === true || last === undefined || message.cli.sessionId !== last) {
    return { index, removed, mode: { kind: 'reset', reason: 'older-session' } };
  }
  return { index, removed, mode: { kind: 'rewind', sessionId: message.cli.sessionId, eventId: message.cli.eventId } };
}

/** What a rewind came to. A cleanup warning still counts as success. */
export type RewindResult =
  | { ok: true; eventsRemoved?: number; cleanupWarning?: string; error?: string }
  | { ok: false; reason: string; error?: string };

/** Outcomes where the conversation was rewound but the CLI's cleanup failed (design.md Decision 3). */
const CLEANUP_OUTCOMES: ReadonlySet<string> = new Set(['checkpoint-cleanup-failed', 'snapshot-prune-failed']);

/**
 * Maps the CLI's answer to a rewind, or the error the call rejected with (an Error), to a result.
 * `session-busy`, any other outcome, a missing outcome and a rejection all fail.
 */
export function rewindResult(answer: RewindAnswer | Error | null | undefined): RewindResult {
  if (answer instanceof Error) return { ok: false, reason: 'error', error: answer.message };
  const outcome = answer?.outcome;
  if (!answer || !outcome) return { ok: false, reason: 'unknown' };
  const detail = {
    ...(answer.error !== undefined ? { error: answer.error } : {}),
  };
  if (outcome === 'success') return { ok: true, ...(answer.eventsRemoved !== undefined ? { eventsRemoved: answer.eventsRemoved } : {}) };
  if (CLEANUP_OUTCOMES.has(outcome)) {
    return { ok: true, ...(answer.eventsRemoved !== undefined ? { eventsRemoved: answer.eventsRemoved } : {}), cleanupWarning: outcome, ...detail };
  }
  return { ok: false, reason: outcome, ...detail };
}

/**
 * Removes the message at `index` and every message after it, sets `updated`, and returns how many
 * went. The recorded session ids stay: deleting the conversation deletes every session (ADR 0027).
 */
export function dropFrom(thread: ChatThread, index: number, now: number = Date.now()): number {
  const removed = thread.messages.splice(index).length;
  if (removed > 0) thread.updated = now;
  return removed;
}

export interface EditDialogText {
  title: string;
  body: string;
  confirm: string;
  cancel: string;
}

/** The confirm dialog's texts (design.md Decision 10); `draft` is whether the input holds text. */
export function editDialogText(plan: EditPlan, options: { draft: boolean }): EditDialogText {
  const later = plan.removed - 1;
  const first = later > 0
    ? `Edit this message? It and the ${later} ${later === 1 ? 'message' : 'messages'} after it are removed from this conversation, and Copilot forgets them.`
    : 'Edit this message? It is removed from this conversation, and Copilot forgets it.';
  const body = [
    first,
    ...(plan.mode.kind === 'reset' ? ["Copilot's memory of this conversation is reset."] : []),
    ...(options.draft ? ['The text in the input is replaced.'] : []),
    "The agent's note edits from these turns stay in your notes and in Changed notes.",
    'This cannot be undone.',
  ].join(' ');
  return { title: 'Edit message', body, confirm: 'Remove and edit', cancel: 'Cancel' };
}
