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

export type UpAction = 'take-back-queue' | 'recall-older' | 'default';
export type DownAction = 'recall-newer' | 'default';

/**
 * Up acts only on the first line with nothing selected: the queue comes back
 * first, then earlier prompts are recalled (prompt-recall, design.md Decision 3).
 */
export function upAction(caret: InputCaret, queueLength: number): UpAction {
  if (!caret.onFirstLine || caret.hasSelection) return 'default';
  return queueLength > 0 ? 'take-back-queue' : 'recall-older';
}

/** Down recalls newer prompts only on the last line with nothing selected. */
export function downAction(caret: InputCaret): DownAction {
  return caret.onLastLine && !caret.hasSelection ? 'recall-newer' : 'default';
}
