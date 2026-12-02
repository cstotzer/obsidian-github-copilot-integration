// The prompts Up and Down recall in the chat input (prompt-recall, design.md
// Decisions 1 and 2). Pure: the view passes in text and writes back the text
// returned, so the CodeMirror input (roadmap row 15) can reuse both models.
import type { ChatThread } from './types';

export const PROMPT_HISTORY_MAX = 100;

/** The user's sent prompts, newest first, with consecutive duplicates dropped and capped. */
export class PromptHistory {
  private readonly list: string[];
  private readonly max: number;

  private constructor(entries: string[], max: number) {
    this.list = entries;
    this.max = max;
  }

  /**
   * Every user message of the saved conversations, sorted by timestamp, newest
   * first (a stable sort: equal timestamps keep conversation order, then
   * message order). Trimmed; blanks and consecutive duplicates dropped; capped.
   */
  static fromThreads(threads: readonly ChatThread[], max = PROMPT_HISTORY_MAX): PromptHistory {
    const prompts: { text: string; timestamp: number }[] = [];
    for (const thread of threads) {
      for (const message of thread.messages) {
        if (message.role === 'user') prompts.push({ text: message.content.trim(), timestamp: message.timestamp });
      }
    }
    prompts.sort((a, b) => b.timestamp - a.timestamp);
    const entries: string[] = [];
    for (const { text } of prompts) {
      if (entries.length >= max) break;
      if (text && text !== entries[entries.length - 1]) entries.push(text);
    }
    return new PromptHistory(entries, max);
  }

  get entries(): readonly string[] {
    return this.list;
  }

  /** A sent prompt: trimmed; skipped when blank or equal to the newest; capped. */
  record(prompt: string): void {
    const text = prompt.trim();
    if (!text || text === this.list[0]) return;
    this.list.unshift(text);
    if (this.list.length > this.max) this.list.length = this.max;
  }
}

/** A recalled text to write into the input; `'unchanged'`: swallow the key; `'default'`: let the key act. */
export type WalkResult = { text: string } | 'unchanged' | 'default';

/** The walk through the history with Up (older) and Down (newer), keeping the user's draft. */
export class PromptWalk {
  private readonly history: PromptHistory;
  /** −1: at the draft; otherwise the index of the recalled entry. */
  private index = -1;
  private draft = '';

  constructor(history: PromptHistory) {
    this.history = history;
  }

  get active(): boolean {
    return this.index >= 0;
  }

  /** Up. */
  older(current: string): WalkResult {
    const entries = this.history.entries;
    if (entries.length === 0) return 'default';
    if (this.index === -1) this.draft = current;
    if (this.index + 1 >= entries.length) return 'unchanged';
    this.index += 1;
    return { text: entries[this.index] };
  }

  /** Down. */
  newer(): WalkResult {
    if (this.index === -1) return 'default';
    this.index -= 1;
    if (this.index === -1) return { text: this.draft };
    return { text: this.history.entries[this.index] };
  }

  /** The walk ends; the input's current text is the draft from now on. */
  end(): void {
    this.index = -1;
  }
}
