// The chat input's keys and what they take or recall (chat-view-split,
// design.md Q1): Enter, Escape, Up and Down (chat-queue Decision 4,
// prompt-recall Decision 3), taking queued messages back into the input, and
// the prompts Up and Down recall. A plain class the chat view builds; the
// queue and the send flow are reached through its deps.
import type { ChatViewHost } from './chat-view-host';
import type { ChatInput } from './chat-input';
import type { ChatThread } from '../../core/chat/types';
import { takeBackText, type QueuedMessage, type SelectionContext } from '../../core/chat/queue';
import { downAction, upAction } from '../../core/chat/input-keys';
import { PromptHistory, PromptWalk, type WalkResult } from '../../core/chat/prompt-history';

export interface PromptInputDeps {
  input(): ChatInput | null;
  /** How many messages are queued. */
  queueLength(): number;
  /** Takes every queued message out of the queue (held or waiting). */
  takeAllQueued(trigger: 'up'): readonly QueuedMessage[];
  /** Takes one queued message out of the queue for Edit. */
  takeQueued(id: string): QueuedMessage | null;
  /** Redraws the queued blocks. */
  renderQueue(): void;
  /** Enter: reads the input and sends or queues it. */
  send(): void;
  /** Escape: stops the running turn. */
  abort(): void;
  /** Whether the input already has a pinned selection. */
  hasSelection(): boolean;
  /** Brings a taken-back selection back as the chip. */
  restoreSelection(selection: SelectionContext): void;
}

export class PromptInput {
  /** The prompts Up and Down recall (prompt-recall); rebuilt from the saved conversations by loadHistory(). */
  history = PromptHistory.fromThreads([]);
  walk = new PromptWalk(this.history);

  constructor(
    private readonly host: Pick<ChatViewHost, 'log'>,
    private readonly deps: PromptInputDeps,
  ) {}

  /** The prompts Up and Down recall, from every saved conversation (prompt-recall, design.md Decision 1). */
  loadHistory(threads: readonly ChatThread[]): void {
    this.history = PromptHistory.fromThreads(threads);
    this.walk = new PromptWalk(this.history);
    this.host.log('chat-session').debug('Prompt history built', { entries: this.history.entries.length });
  }

  /** Every sent prompt, typed, queued or played, can be recalled (prompt-recall, design.md Decision 1). */
  record(text: string): void {
    this.history.record(text);
  }

  /** A walk through the recalled prompts ends (a send, a queue, a new conversation). */
  endWalk(): void {
    this.walk.end();
  }

  /**
   * The chat input's keys, called from its keymap outside a composition and
   * without modifiers where that matters (chat-input.ts). True: the key is
   * handled and the editor does nothing more. Up and Down are decided by
   * upAction() and downAction() (chat-queue Decision 4, prompt-recall Decision 3).
   */
  onKey(key: 'Enter' | 'Escape' | 'ArrowUp' | 'ArrowDown'): boolean {
    if (key === 'Enter') {
      this.deps.send();
      return true;
    }
    if (key === 'Escape') {
      this.deps.abort();
      return false;
    }
    const input = this.deps.input();
    if (!input) return false;
    const caret = input.caret();
    if (key === 'ArrowUp') {
      const action = upAction(caret, this.deps.queueLength());
      if (action === 'take-back-queue') {
        this.takeBack(this.deps.takeAllQueued('up'));
        return true;
      }
      if (action === 'recall-older') return this.applyRecall(this.walk.older(input.text));
      return false;
    }
    return downAction(caret) === 'recall-newer' ? this.applyRecall(this.walk.newer()) : false;
  }

  /** Writes a recalled prompt or the draft into the input, caret at the end; `'default'` leaves the key alone. True: handled. */
  private applyRecall(result: WalkResult): boolean {
    const input = this.deps.input();
    if (!input || result === 'default') return false;
    if (result !== 'unchanged') input.setText(result.text);
    return true;
  }

  /** The input's text was edited by the user: end a prompt walk so the text is the draft. */
  onEdit(): void {
    if (this.walk.active) this.walk.end();
  }

  /**
   * Puts taken-back queued messages into the input, before its text, with the
   * caret at the end. Without a chip in the input, the first taken-back
   * selection comes back (design.md D-d).
   */
  takeBack(messages: readonly QueuedMessage[]): void {
    const input = this.deps.input();
    if (input && messages.length > 0) {
      this.walk.end();
      input.setText(takeBackText(messages, input.text));
      if (!this.deps.hasSelection()) {
        const selection = messages.find((m) => m.selection)?.selection;
        if (selection) this.deps.restoreSelection(selection);
      }
      input.focus();
    }
    this.deps.renderQueue();
  }

  /** Edit: moves one queued message into the input. */
  editQueued(id: string): void {
    const message = this.deps.takeQueued(id);
    this.takeBack(message ? [message] : []);
  }

  /**
   * Puts `text` into the input as typed, replacing what was there, with focus and the caret at the end
   * (message-edit, Decision 8). The selection chip stays as it is.
   */
  put(text: string): void {
    const input = this.deps.input();
    if (!input) return;
    this.walk.end();
    input.setText(text);
    input.focus();
  }
}
