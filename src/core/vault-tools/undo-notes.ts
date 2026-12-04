// Telling the agent about an undo (vault-tools; design.md of vault-undo,
// Decision 7). A write's tool call is bound to its conversation when its
// approval card opens; an applied undo queues a note for that conversation;
// the next message there takes the notes, which go before the prompt. In
// memory only. Notes hold the note's link and the tool, log lines its path, never note text.

import type { Log } from '../diagnostics/logger';
import { noteLink } from '../notes/note-identity';
import type { UndoEntry } from './journal';

/** How many tool call → conversation bindings are kept; the oldest is dropped beyond. */
export const UNDO_NOTE_BINDINGS_CAP = 1_000;

const HEAD = '[Copilot Agents plugin note, not written by the user]';
const TAIL = '[End of plugin note]';

function line(entry: UndoEntry): string {
  return entry.before === null
    ? `- The user undid your ${entry.tool} of ${noteLink(entry.path)}. The note you created is in the trash and no longer in the vault. Check the vault again before you rely on it.`
    : `- The user undid your ${entry.tool} of ${noteLink(entry.path)}. The note is back to its text from before your edit. Read it again before you rely on its content.`;
}

/** The block for the agent: one line per undo, in order. */
export function undoNoteText(entries: readonly UndoEntry[]): string {
  return [HEAD, ...entries.map(line), TAIL].join('\n');
}

export interface UndoNotesOptions {
  /** The `vault-tools` log. */
  log: Log;
  /** Whether the conversation still exists (the chat data's threads). Default: always. */
  conversationExists?: (conversationId: string) => boolean;
}

export class UndoNotes {
  /** Tool call id → conversation id, oldest first (Map keeps insertion order). */
  private readonly bindings = new Map<string, string>();
  /** Conversation id → undone entries waiting for its next message, in undo order. */
  private readonly queued = new Map<string, UndoEntry[]>();

  constructor(private readonly options: UndoNotesOptions) {}

  /** A write's approval card opened in this conversation. */
  bind(toolCallId: string, conversationId: string): void {
    this.bindings.delete(toolCallId);
    this.bindings.set(toolCallId, conversationId);
    if (this.bindings.size > UNDO_NOTE_BINDINGS_CAP) {
      const oldest = this.bindings.keys().next().value;
      if (oldest !== undefined) this.bindings.delete(oldest);
    }
  }

  /** An undo was applied: queue its note for the write's conversation, or drop it when there is none. */
  queue(entry: UndoEntry): void {
    const conversation = this.bindings.get(entry.id);
    const exists = this.options.conversationExists ?? (() => true);
    if (conversation === undefined || !exists(conversation)) {
      this.options.log.debug(`Undo note dropped: ${entry.path}`);
      return;
    }
    const list = this.queued.get(conversation) ?? [];
    list.push(entry);
    this.queued.set(conversation, list);
    this.options.log.debug('Undo note queued', { conversation, path: entry.path });
  }

  /** The block for the conversation's next message, or null; clears it. */
  take(conversationId: string): string | null {
    const list = this.queued.get(conversationId);
    if (!list || list.length === 0) return null;
    this.queued.delete(conversationId);
    this.options.log.debug('Undo notes sent', { conversation: conversationId, count: list.length });
    return undoNoteText(list);
  }
}
