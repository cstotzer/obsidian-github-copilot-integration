// The dialog Edit asks before it removes messages (message-edit, chat-controls
// "Edit asks before it removes messages"). `editDialogText` builds the texts
// and has no Obsidian in it, so tests can read them; `askEdit` opens it
// through the shared confirm dialog (ADR 0014).

import type { App } from 'obsidian';
import { confirmDialog } from '../settings/confirm-modal';

export interface EditDialogInput {
  /** The number of messages after the edited one. */
  later: number;
  /** The edit cannot rewind Copilot's session: its memory is reset instead. */
  reset: boolean;
  /** The input holds text, which the edit replaces. */
  draft: boolean;
}

export interface EditDialogText {
  title: string;
  message: string;
  confirmText: string;
}

export function editDialogText({ later, reset, draft }: EditDialogInput): EditDialogText {
  const forgets = reset ? "Copilot's memory of this conversation is reset" : 'Copilot forgets them';
  const removed = later > 0
    ? `Edit this message? It and the ${later} ${later === 1 ? 'message' : 'messages'} after it are removed from this conversation, and ${forgets}. This cannot be undone.`
    : `Edit this message? It is removed from this conversation, and ${reset ? forgets : 'Copilot forgets it'}. This cannot be undone.`;
  const parts = [removed, "The agent's note edits from these turns stay in your notes."];
  if (draft) parts.push('The text in the input is replaced.');
  return { title: 'Edit message', message: parts.join(' '), confirmText: 'Remove and edit' };
}

/** Asks; resolves true when the user confirmed. */
export function askEdit(app: App, input: EditDialogInput): Promise<boolean> {
  return confirmDialog(app, editDialogText(input));
}
