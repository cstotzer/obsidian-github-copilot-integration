// What a key in the chat input does (chat-queue, design.md Decision 4). The
// view's keydown handler dispatches on these decisions; prompt-recall extends
// UpAction and adds Down. Lines are text lines split at `\n`, not soft wraps.

export interface InputCaret {
  onFirstLine: boolean;
  onLastLine: boolean;
  hasSelection: boolean;
}

export function caretOf(text: string, selectionStart: number, selectionEnd: number): InputCaret {
  return {
    onFirstLine: !text.slice(0, selectionStart).includes('\n'),
    onLastLine: !text.slice(selectionEnd).includes('\n'),
    hasSelection: selectionStart !== selectionEnd,
  };
}

export type UpAction = 'take-back-queue' | 'default';

/** Up takes back the queue only on the first line, with nothing selected and something queued. */
export function upAction(caret: InputCaret, queueLength: number): UpAction {
  if (caret.onFirstLine && !caret.hasSelection && queueLength > 0) return 'take-back-queue';
  return 'default';
}
