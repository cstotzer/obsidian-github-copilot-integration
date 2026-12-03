// The label of a selection attached to the chat input (the chip) and of a
// queued message's selection (chat-queue, design.md Decision 5).
import type { SelectionContext } from '../../core/chat/queue';

const PREVIEW_CHARS = 60;

export function selectionLabel(selection: Pick<SelectionContext, 'text' | 'sourceFile'>): string {
  const preview = selection.text.length > PREVIEW_CHARS
    ? selection.text.slice(0, PREVIEW_CHARS) + '...'
    : selection.text;
  return `\u{1F4CE} "${selection.sourceFile}" — ${preview}`;
}
