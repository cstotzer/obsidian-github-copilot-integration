// What the chat's transcript renderers need from outside (chat-transcript,
// design.md Decision 5). The chat view builds it from Obsidian's
// MarkdownRenderer and setIcon; tests pass fakes.

import type { Log } from '../../core/diagnostics/logger';

export interface UiTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RenderContext {
  /** Renders Markdown into `el` (Obsidian's MarkdownRenderer); rejects when it fails. */
  renderMarkdown(markdown: string, el: HTMLElement): Promise<void>;
  /** Puts an icon into `el` (Obsidian's setIcon). */
  setIcon(el: HTMLElement, icon: string): void;
  /** The chat-session log. */
  log: Log;
  timers: UiTimers;
  now(): number;
  /** Verbose transcript (per chat view, not saved). */
  verbose: boolean;
}

export const browserTimers: UiTimers = {
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};
