// The reply's own text (chat-transcript design.md Decisions 3 and 6): the main
// agent's text items, in order, joined by a blank line. It is the message's
// `content`, and what Copy and Insert use; tool blocks, reasoning and notes
// are not part of it.

import type { TranscriptItem } from './items';

/** `items` is the main agent's list (sub-agent items hold their own text). */
export function replyText(items: readonly TranscriptItem[]): string {
  return items
    .filter((item): item is Extract<TranscriptItem, { kind: 'text' }> => item.kind === 'text')
    .map((item) => item.markdown.replace(/\s+$/, ''))
    .filter((text) => text.trim() !== '')
    .join('\n\n');
}
