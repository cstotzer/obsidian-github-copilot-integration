// The decisions of regenerating the last reply (message-regenerate, design.md
// Decisions 1, 2 and 4): which reply offers it, the plan (a rewind or reset as
// for an edit, the text to send again, whether to ask first) and the dialog's
// text. Pure: the flow that uses them is in src/ui/chat/message-regenerate.ts.

import type { ChatThread } from '../chat/types';
import { planEdit, type EditPlan } from './message-edit';

/**
 * The id of the conversation's last message when it is a reply that has ended (in any way) and
 * the message before it is the user's; else null. A streaming reply is never regenerable.
 */
export function regenerableReplyId(thread: ChatThread | null | undefined): string | null {
  const messages = thread?.messages;
  if (!messages || messages.length < 2) return null;
  const last = messages[messages.length - 1];
  const before = messages[messages.length - 2];
  if (last.role !== 'assistant' || last.streaming === true || before.role !== 'user') return null;
  return last.id;
}

export interface RegeneratePlan {
  /** The index of the reply's user message (what is removed starts there). */
  userIndex: number;
  /** That message's text as typed, sent again. */
  text: string;
  /** How Copilot forgets the turn: the edit plan for the user message (two messages removed). */
  edit: EditPlan;
  /** Whether to ask first: only a reset that loses earlier messages (Decision 4). */
  ask: boolean;
}

/** The plan for regenerating reply `replyId`, or null unless it is the one `regenerableReplyId` names. */
export function planRegenerate(thread: ChatThread | null | undefined, replyId: string): RegeneratePlan | null {
  if (!thread || regenerableReplyId(thread) !== replyId) return null;
  const userMessage = thread.messages[thread.messages.length - 2];
  const edit = planEdit(thread, userMessage.id);
  if (!edit) return null;
  return { userIndex: edit.index, text: userMessage.content, edit, ask: edit.mode.kind === 'reset' && edit.index > 0 };
}

export interface RegenerateDialogText {
  title: string;
  body: string;
  confirm: string;
  cancel: string;
}

/** The reset dialog's texts (design.md Decision 4). */
export function regenerateDialogText(): RegenerateDialogText {
  return {
    title: 'Regenerate reply',
    body: 'Regenerate this reply? Copilot cannot go back to just before this message, so its memory of this conversation is reset. The reply is removed and the message is sent again. This cannot be undone.',
    confirm: 'Reset and regenerate',
    cancel: 'Cancel',
  };
}
