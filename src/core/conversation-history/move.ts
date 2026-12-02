// The move of the conversations out of data.json, steps 2 to 5 (conversation-
// store, design.md Decision 7): the legacy conversations are read, the
// plugin data is backed up, each conversation is written and read back. The
// commit (step 6) is SettingsStore.commitMove(); openStores() runs the steps.

import type { ChatThread } from '../chat/types';
import type { Log } from '../diagnostics/logger';
import type { ConversationStorage } from '../ports/conversation-storage';
import type { SettingsStorage } from '../ports/settings-storage';
import { isRecord } from '../settings/section';
import { isFileId, readThread, serializeConversation } from './format';
import type { ConversationStore } from './store';

/** The backup of data.json as it was before the move, beside it in the plugin folder. */
export const BACKUP_NAME = 'data.json.bak-v4';

export type MoveStep = 'backup' | 'write' | 'verify' | 'commit';

/** A step of the move failed; `cause` is the error, when there is one. */
export class MoveFailed extends Error {
  constructor(readonly step: MoveStep, readonly cause: unknown) {
    super(`Conversation move failed at ${step}`);
    this.name = 'MoveFailed';
  }
}

/** The conversations of data.json (version 4 shape), sorted for the move. */
export interface LegacyConversations {
  /** Valid conversations whose id can be a file name: these are moved. */
  threads: ChatThread[];
  currentThreadId: string | null;
  /** Every stored id with the `updated` the move saw; ids left out count as handled for good. */
  handled: Map<string, number>;
  /** The stored conversations, valid or not; the move runs when there are any. */
  count: number;
  /** Their size as JSON, for the log. */
  bytes: number;
}

/** Reads the legacy conversations of version 4 data. Conversations that cannot be moved are left out and logged. */
export function readLegacy(data: Record<string, unknown>, log: Log): LegacyConversations {
  const chat = isRecord(data.chatSettings) ? data.chatSettings : {};
  const stored = Array.isArray(chat.threads) ? chat.threads : [];
  const handled = new Map<string, number>();
  const threads: ChatThread[] = [];
  for (const value of stored) {
    const thread = readThread(value);
    if (!thread) {
      if (isRecord(value) && typeof value.id === 'string') {
        handled.set(value.id, Number.POSITIVE_INFINITY);
        log.warn('Conversation left out of the move', { id: value.id, reason: 'invalid' });
      }
      continue;
    }
    if (!isFileId(thread.id)) {
      // Stays in the backup; it cannot be a file name.
      handled.set(thread.id, Number.POSITIVE_INFINITY);
      log.warn('Conversation left out of the move', { id: thread.id, reason: 'id-not-a-file-name' });
      continue;
    }
    handled.set(thread.id, thread.updated);
    threads.push(thread);
  }
  return {
    threads,
    currentThreadId: typeof chat.currentThreadId === 'string' ? chat.currentThreadId : null,
    handled,
    count: stored.length,
    bytes: new TextEncoder().encode(JSON.stringify(stored)).length,
  };
}

/** The backup (step 3). */
export async function backUp(settingsStorage: SettingsStorage): Promise<void> {
  try {
    await settingsStorage.backup(BACKUP_NAME);
  } catch (error) {
    throw new MoveFailed('backup', error);
  }
}

/**
 * Steps 4 and 5 on a store opened with the legacy conversations: each legacy
 * conversation the store took (it was newer than the folder's copy, or had
 * none) is written, then the list; each written file is read back and compared.
 * A file that does not compare is removed; files of earlier runs never are.
 */
export async function writeAndVerify(
  store: ConversationStore,
  storage: ConversationStorage,
  legacy: LegacyConversations,
  skippedIds: ReadonlySet<string>,
  log: Log,
): Promise<{ written: number; kept: number }> {
  const inMemory = new Map(store.data.threads.map((thread) => [thread.id, thread]));
  const written = new Map<string, string>();
  let kept = 0;
  try {
    for (const thread of legacy.threads) {
      if (skippedIds.has(thread.id)) {
        // The folder has a file of that id it cannot read: it is kept as it is, the legacy copy stays in the backup.
        log.warn('Conversation left out of the move', { id: thread.id, reason: 'file-unreadable' });
        legacy.handled.set(thread.id, Number.POSITIVE_INFINITY);
        continue;
      }
      if (inMemory.get(thread.id) !== thread) {
        kept++; // the folder's copy is as new or newer
        continue;
      }
      const text = serializeConversation(thread);
      await storage.writeConversation(thread.id, text);
      written.set(thread.id, text);
    }
    await store.saveIndex();
  } catch (error) {
    throw new MoveFailed('write', error);
  }

  const unverified: string[] = [];
  for (const [id, text] of written) {
    try {
      const back = await storage.readConversation(id);
      if (back === null || !sameJson(back, text)) unverified.push(id);
    } catch {
      unverified.push(id);
    }
  }
  if (unverified.length > 0) {
    for (const id of unverified) {
      try {
        await storage.removeConversation(id);
      } catch (error) {
        log.warn('Could not remove an unverified conversation file', { id }, error);
      }
    }
    throw new MoveFailed('verify', new Error(`${unverified.length} conversation file(s) did not read back as written: ${unverified.join(', ')}`));
  }
  return { written: written.size, kept };
}

/** Deep equality of two JSON texts' values (key order included: both come from the same writer). */
function sameJson(a: string, b: string): boolean {
  try {
    return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b));
  } catch {
    return false;
  }
}
