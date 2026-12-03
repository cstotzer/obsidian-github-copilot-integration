// The flow of regenerating the last reply (message-regenerate, design.md
// Decisions 2 to 4, 7 and 9): ask only when Copilot's memory would be reset,
// have Copilot forget the turn (the step an edit shares, `forgetFrom`), drop
// the reply and its user message, save, tell the other views and send the
// message again. The decisions are core's, in core/chat-session/message-regenerate.ts;
// what the flow touches comes in through `RegenerateDeps`, so it names no Obsidian type.

import type { ChatThread } from '../../core/chat/types';
import { planRegenerate, regenerateDialogText } from '../../core/chat-session/message-regenerate';
import { forgetFrom, type MessageEditDeps } from './message-edit';

export interface RegenerateDeps extends Omit<MessageEditDeps, 'hasDraft' | 'setInput'> {
  /**
   * Sends `text` again as an ordinary send with the current model, and does not wait for its turn.
   * It starts the turn before it returns (design.md Decision 7).
   */
  send(text: string): void;
  /** The conversation is busy from the rewind until the resend has started: typed text is queued meanwhile. */
  busy(on: boolean): void;
}

/** The notice for a rewind Copilot did not confirm. */
export const REGENERATE_FAILED_NOTICE = 'Could not regenerate this reply: Copilot did not rewind the conversation';

/**
 * Regenerates reply `replyId` (the conversation's last): Copilot forgets it and its user message, both
 * are removed and saved at once, and the message is sent again. Changes nothing, sends nothing, when
 * the user cancels or Copilot does not confirm. The input and queued messages are not touched.
 */
export async function regenerateReply(deps: RegenerateDeps, thread: ChatThread, replyId: string): Promise<void> {
  if (deps.turnRunning()) return;
  const plan = planRegenerate(thread, replyId);
  if (!plan) return;

  if (plan.ask) {
    const text = regenerateDialogText();
    const confirmed = await deps.confirm({ title: text.title, message: text.body, confirmText: text.confirm });
    if (!confirmed) return;
    // The conversation may have changed while the dialog was open.
    if (deps.turnRunning() || planRegenerate(thread, replyId)?.userIndex !== plan.userIndex) return;
  }

  deps.busy(true);
  try {
    const done = await forgetFrom(deps, thread, plan.edit, REGENERATE_FAILED_NOTICE);
    if (!done) return;
    const { reset, sessionId, eventsRemoved, dropped } = done;
    if (reset) deps.log.info('Rewind not possible; session reset', { conversation: thread.id, reason: reset.reason, messages: dropped });
    else deps.log.info('Reply regenerated', { conversation: thread.id, session: sessionId, ...(eventsRemoved !== undefined ? { events: eventsRemoved } : {}) });
    deps.messagesRemoved(thread.id, { reset: reset !== null });
    // The resend starts its turn before this returns, so the queue is behind it when busy ends.
    deps.send(plan.text);
  } finally {
    deps.busy(false);
  }
}
