// What the chat's transcript renderers need from outside (chat-transcript,
// design.md Decision 5). The chat view builds it from Obsidian's
// MarkdownRenderer and setIcon; tests pass fakes.

import type { Log } from '../../core/diagnostics/logger';
import type { PermissionAnswer } from '../../core/permissions/types';

export interface UiTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** What an approval card needs from the chat view (tool-permissions, design.md Decision 8). */
export interface PermissionHost {
  /** Sends the card's answer to the session of the running turn. */
  answer(requestId: string, answer: PermissionAnswer): void;
  /** Whether the chat input is focused and holds text: a new card then takes no focus. */
  chatInputBusy(): boolean;
  /** The tool-permissions log. */
  log: Log;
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
  /** Answers approval cards; absent where no turn can run (cards then only show). */
  permissions?: PermissionHost;
}

export const browserTimers: UiTimers = {
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};
