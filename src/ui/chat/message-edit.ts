// The flow of editing a sent message (message-edit, design.md Decisions 5 to 10):
// ask, have Copilot forget the turns, drop the messages, save, tell the other
// views, and put the text back into the input. The decisions (plan, answer
// mapping, drop, dialog text) are core's, in core/chat-session/message-edit.ts;
// what the flow touches (dialog, input, session manager, store, other views)
// comes in through `MessageEditDeps`, so it names no Obsidian type.

import type { ChatThread } from '../../core/chat/types';
import { dropFrom, editDialogText, planEdit, type EditPlan } from '../../core/chat-session/message-edit';
import type { RewindOutcome } from '../../core/chat-session/session-manager';
import type { Log } from '../../core/diagnostics/logger';
import { isRuntimeNotRunning } from '../../core/runtime/state';

export interface MessageEditDeps {
  /** The confirm dialog (warning style); resolves true only on confirm. */
  confirm(options: { title: string; message: string; confirmText: string }): Promise<boolean>;
  /** Whether the input holds text (the dialog then says it is replaced). */
  hasDraft(): boolean;
  /** Whether a turn runs in this view: no edit then. */
  turnRunning(): boolean;
  /** Has Copilot forget the turns from the event on (ChatSessionManager.rewind). */
  rewind(thread: ChatThread, eventId: string): Promise<RewindOutcome>;
  /** Drops the conversation's open session; its next session is a new one (ChatSessionManager.resetSession). */
  resetSession(threadId: string): void;
  /** Saves the conversation; never rejects. */
  save(threadId: string): Promise<void>;
  /** Tells every chat view that the conversation lost messages (plugin.messagesRemoved). */
  messagesRemoved(threadId: string, options: { reset: boolean }): void;
  /** Puts `text` into the input as typed, with focus and the caret at the end. */
  setInput(text: string): void;
  notice(message: string): void;
  /** The chat-session log. */
  log: Log;
  now?: () => number;
}

/** The notice for a rewind Copilot did not confirm. */
export const EDIT_FAILED_NOTICE = 'Could not edit this message: Copilot did not rewind the conversation';

/**
 * Edits user message `messageId` of `thread`: after the user confirms, Copilot forgets it and the later
 * turns (or its memory is reset), the messages are removed, the conversation is saved at once and the
 * text goes back into the input. Changes nothing when the user cancels or Copilot does not confirm.
 */
export async function editMessage(deps: MessageEditDeps, thread: ChatThread, messageId: string): Promise<void> {
  if (deps.turnRunning()) return;
  const plan = planEdit(thread, messageId);
  if (!plan) return;

  const text = editDialogText(plan, { draft: deps.hasDraft() });
  const confirmed = await deps.confirm({ title: text.title, message: text.body, confirmText: text.confirm });
  if (!confirmed) return;
  // The conversation may have changed while the dialog was open.
  if (deps.turnRunning() || planEdit(thread, messageId)?.index !== plan.index) return;

  const content = thread.messages[plan.index]?.content ?? '';
  const done = await forgetFrom(deps, thread, plan, EDIT_FAILED_NOTICE);
  if (!done) return;
  const { reset, sessionId, eventsRemoved, dropped } = done;
  if (reset) deps.log.info('Rewind not possible; session reset', { conversation: thread.id, reason: reset.reason, messages: dropped });
  else deps.log.info('Conversation rewound', { conversation: thread.id, session: sessionId, messages: dropped, ...(eventsRemoved !== undefined ? { events: eventsRemoved } : {}) });
  deps.messagesRemoved(thread.id, { reset: reset !== null });
  deps.setInput(content);
}

/** What `forgetFrom` needs: the part of the edit's deps that touches Copilot, the store and the user. */
export type ForgetDeps = Pick<MessageEditDeps, 'rewind' | 'resetSession' | 'save' | 'notice' | 'log' | 'now'>;

/** What a completed `forgetFrom` did. */
export interface Forgotten {
  /** Why Copilot's memory was reset instead of rewound; null for a rewind. */
  reset: { reason: string } | null;
  /** The session rewound ('' for a reset decided by the plan). */
  sessionId: string;
  eventsRemoved?: number;
  /** How many messages were removed. */
  dropped: number;
}

/**
 * The step an edit and a regenerate share (message-regenerate, design.md Decision 5): have Copilot
 * forget the turns (rewind, or reset when the plan says so or the session cannot be resumed), drop
 * the messages and save at once. Returns null and changes nothing, after a notice, when Copilot does
 * not confirm: `failedNotice` for a rewind it refused or that threw, the error's own message when
 * Copilot is not running. The caller logs, tells the other views and does what is its own.
 */
export async function forgetFrom(deps: ForgetDeps, thread: ChatThread, plan: EditPlan, failedNotice: string): Promise<Forgotten | null> {
  let reset: { reason: string } | null = plan.mode.kind === 'reset' ? { reason: plan.mode.reason } : null;
  const sessionId = plan.mode.kind === 'rewind' ? plan.mode.sessionId : '';
  let eventsRemoved: number | undefined;
  if (plan.mode.kind === 'rewind') {
    let outcome: RewindOutcome;
    try {
      outcome = await deps.rewind(thread, plan.mode.eventId);
    } catch (error) {
      // Copilot is not running: the message says so, as a sent message would (nothing is changed).
      if (isRuntimeNotRunning(error)) deps.notice(error instanceof Error ? error.message : failedNotice);
      else {
        deps.log.warn('Rewind failed', { conversation: thread.id, session: sessionId }, error);
        deps.notice(failedNotice);
      }
      return null;
    }
    if (outcome.kind === 'failed') {
      deps.notice(failedNotice);
      return null;
    }
    if (outcome.kind === 'not-resumable') reset = { reason: 'not-resumable' };
    else eventsRemoved = outcome.eventsRemoved;
  }

  if (reset) {
    // Copilot's memory of the conversation goes; the next message starts a new session, also after a restart (message-edit, Decision 6).
    deps.resetSession(thread.id);
    thread.newSessionNext = true;
  }
  const dropped = dropFrom(thread, plan.index, (deps.now ?? Date.now)());
  await deps.save(thread.id);
  return { reset, sessionId, ...(eventsRemoved !== undefined ? { eventsRemoved } : {}), dropped };
}
