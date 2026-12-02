// The edit flow (message-edit, design.md Decisions 4 to 7 and 9): plan, ask,
// rewind or reset, drop, save, put the text into the input and tell the other
// chat views. Everything it touches comes in through `EditFlowDeps`, so the
// chat view only wires it and tests run it without Obsidian.

import type { ChatThread } from '../../core/chat/types';
import { dropFrom, editPlan } from '../../core/chat-session/message-edit';
import { isRuntimeNotRunning } from '../../core/runtime/state';
import type { EditDialogInput } from './edit-dialog';

export const EDIT_FAILED_NOTICE = 'Could not edit this message: Copilot did not rewind the conversation';

export interface EditFlowDeps {
  /** The conversation on screen, or null. */
  thread(): ChatThread | null;
  /** A turn runs in this view (an edit is not offered, and not run, then). */
  turnRunning(): boolean;
  /** Whether the conversation's last recorded session may be used by this view. */
  lastSessionUsable(threadId: string): boolean;
  /** Another chat view runs a turn in the conversation. */
  busyElsewhere(threadId: string): boolean;
  /** The text in the input. */
  inputText(): string;
  /** Asks the user; true when they confirmed. */
  confirm(input: EditDialogInput): Promise<boolean>;
  sessions: {
    rewindForEdit(thread: ChatThread, eventId: string, removed: number): Promise<boolean>;
    resetForEdit(thread: ChatThread, removed: number): Promise<void>;
    rewindRefused(threadId: string, outcome: string): void;
  };
  /** Saves the conversation now; never rejects. */
  save(threadId: string): Promise<void>;
  /** Shows the shortened conversation in this view. */
  render(): void;
  /** Puts `text` into the input, replacing its text, focused with the caret at the end; ends the prompt-recall walk. */
  setInput(text: string): void;
  /** Tells the plugin the conversation was edited, so every other chat view shows it (Decision 7). */
  edited(threadId: string): void;
  notice(text: string): void;
}

export type EditResult = 'edited' | 'cancelled' | 'failed' | 'ignored';

export class EditFlow {
  private running = false;

  constructor(private readonly deps: EditFlowDeps) {}

  async run(messageId: string): Promise<EditResult> {
    const { deps } = this;
    if (this.running || deps.turnRunning()) return 'ignored';
    const thread = deps.thread();
    if (!thread) return 'ignored';
    const first = editPlan(thread, messageId, { lastSessionUsable: deps.lastSessionUsable(thread.id) });
    if (!first) return 'ignored';

    this.running = true;
    try {
      const confirmed = await deps.confirm({ later: first.removed - 1, reset: first.kind === 'reset', draft: deps.inputText().trim() !== '' });
      if (!confirmed) return 'cancelled';

      // The dialog was open for a while: what it asked about may have changed.
      if (deps.turnRunning() || deps.thread() !== thread) return 'ignored';
      const plan = editPlan(thread, messageId, { lastSessionUsable: deps.lastSessionUsable(thread.id) });
      if (!plan) return 'ignored';
      const text = thread.messages.find((m) => m.id === messageId)?.content ?? '';

      if (deps.busyElsewhere(thread.id)) {
        deps.sessions.rewindRefused(thread.id, 'busy-in-another-view');
        deps.notice(EDIT_FAILED_NOTICE);
        return 'failed';
      }

      if (plan.kind === 'rewind') {
        let done = false;
        try {
          done = await deps.sessions.rewindForEdit(thread, plan.eventId, plan.removed);
        } catch (error) {
          if (!isRuntimeNotRunning(error)) throw error;
          deps.notice(error.message);
          return 'failed';
        }
        if (!done) {
          deps.notice(EDIT_FAILED_NOTICE);
          return 'failed';
        }
      } else {
        await deps.sessions.resetForEdit(thread, plan.removed);
      }

      dropFrom(thread, messageId);
      await deps.save(thread.id);
      deps.render();
      deps.setInput(text);
      deps.edited(thread.id);
      return 'edited';
    } finally {
      this.running = false;
    }
  }
}
