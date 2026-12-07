// The decisions of regenerating the last reply (message-regenerate, design.md
// Decisions 1, 2 and 4): which reply offers it, the plan (a rewind or reset as
// for an edit, the text to send again, whether to ask first) and the dialog's
// text. Pure: the flow that uses them is in src/ui/chat/message-regenerate.ts.

import type { ChatMessage, ChatThread } from '../chat/types';
import { planEdit, type EditPlan } from './message-edit';

/** The index of the conversation's last message that is not a command block (chat-commands: blocks are stepped over). */
function lastOwnIndex(messages: readonly ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role !== 'system') return i;
  return -1;
}

/**
 * The id of the conversation's last message that is not a command block when it is a reply that
 * has ended (in any way) and the message before it is the user's; else null. A streaming reply is
 * never regenerable.
 */
export function regenerableReplyId(thread: ChatThread | null | undefined): string | null {
  const messages = thread?.messages;
  if (!messages) return null;
  const index = lastOwnIndex(messages);
  if (index < 1) return null;
  const last = messages[index];
  const before = messages[index - 1];
  if (last.role !== 'assistant' || last.streaming === true || before.role !== 'user') return null;
  return last.id;
}

export interface RegeneratePlan {
  /** The index of the reply's user message (what is removed starts there). */
  userIndex: number;
  /** That message's text as typed, sent again. */
  text: string;
  /** How Copilot forgets the turn: the edit plan for the user message (the user message, the reply and any command blocks after it removed). */
  edit: EditPlan;
  /** Whether to ask first: only a reset that loses earlier messages (Decision 4). */
  ask: boolean;
}

/** The plan for regenerating reply `replyId`, or null unless it is the one `regenerableReplyId` names. */
export function planRegenerate(thread: ChatThread | null | undefined, replyId: string): RegeneratePlan | null {
  if (!thread || regenerableReplyId(thread) !== replyId) return null;
  const userMessage = thread.messages[thread.messages.findIndex((m) => m.id === replyId) - 1];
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
