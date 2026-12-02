// Settings versions and migrations (ADR 0013). One version for the whole
// stored data; it goes up only when a stored shape changes. Each step is a pure
// function from version N to N+1 and has a test.

import { isRecord } from './section';

/** The version this plugin writes. */
export const SETTINGS_VERSION = 5;

type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] migrates version n to n + 1. */
export const MIGRATIONS: readonly Migration[] = [
  // 0 → 1: settings versions are introduced; the shape stays the same.
  (data) => ({ ...data, settingsVersion: 1 }),
  // 1 → 2: the chat default model moves from the chat data to the plugin
  // options (chat-session's own section), keeping its value. A top-level value
  // that is already there wins. The section validates the value afterwards.
  (data) => {
    const result: Record<string, unknown> = { ...data, settingsVersion: 2 };
    const chat = data.chatSettings;
    if (isRecord(chat) && 'defaultChatModel' in chat) {
      const { defaultChatModel, ...rest } = chat;
      result.chatSettings = rest;
      if (!('defaultChatModel' in data)) result.defaultChatModel = defaultChatModel;
    }
    return result;
  },
  // 2 → 3 (chat-transcript): a reply keeps its timeline as items. Each saved
  // reply becomes one text item; the note an earlier version added at the end
  // of its text ("_Cancelled_", "_Error: …_", the crash note) becomes a notice
  // item and leaves `content`, which is now the reply's own text.
  (data) => {
    const result: Record<string, unknown> = { ...data, settingsVersion: 3 };
    const chat = data.chatSettings;
    if (isRecord(chat) && Array.isArray(chat.threads)) {
      result.chatSettings = {
        ...chat,
        threads: chat.threads.map((thread) =>
          isRecord(thread) && Array.isArray(thread.messages)
            ? { ...thread, messages: thread.messages.map(replyToItems) }
            : thread,
        ),
      };
    }
    return result;
  },
  // 3 → 4 (vault-write-toggle): "Vault tools in chat" becomes "Agents can change notes", which gates
  // only the write tools. A boolean vaultToolsEnabled moves to vaultWriteToolsEnabled; any other
  // value is dropped, so the section's default (off) applies. The old key always goes.
  (data) => {
    const { vaultToolsEnabled, ...rest } = data;
    const result: Record<string, unknown> = { ...rest, settingsVersion: 4 };
    if (typeof vaultToolsEnabled === 'boolean' && !('vaultWriteToolsEnabled' in data)) result.vaultWriteToolsEnabled = vaultToolsEnabled;
    return result;
  },
  // 4 → 5 (conversation-store): the conversations move to their own storage (ADR 0025). The step
  // only removes them from the chat data; moving them is openStores()'s business, which writes this
  // step only once every conversation is in the new storage and verified (design.md Decision 7).
  (data) => {
    const result: Record<string, unknown> = { ...data, settingsVersion: 5 };
    const chat = data.chatSettings;
    if (isRecord(chat)) {
      const rest = { ...chat };
      delete rest.threads;
      delete rest.currentThreadId;
      result.chatSettings = rest;
    }
    return result;
  },
];

/** The inactivity text of the turn runner when settings version 3 was introduced. */
const OLD_INACTIVITY_ERROR = 'Copilot did not respond for 5 minutes.';
/** The note at the end of a reply's text, as the chat view wrote it before settings version 3. */
const OLD_NOTE = /(?:^|\n\n)_(Cancelled|Error: [\s\S]*|Copilot stopped unexpectedly[\s\S]*)_$/;

/** Step 2 → 3 for one message; anything but an assistant message with text and no items stays as it is. */
function replyToItems(message: unknown): unknown {
  if (!isRecord(message) || message.role !== 'assistant' || typeof message.content !== 'string' || 'items' in message) return message;
  const id = typeof message.id === 'string' ? message.id : 'message';
  const at = typeof message.timestamp === 'number' ? message.timestamp : 0;
  const match = OLD_NOTE.exec(message.content);
  const text = match ? message.content.slice(0, match.index) : message.content;
  const items: Record<string, unknown>[] = text ? [{ kind: 'text', id: `${id}-0`, markdown: text, streaming: false, at }] : [];
  let status = 'completed';
  if (match) {
    const note = match[1];
    let notice: string;
    if (note === 'Cancelled') {
      status = notice = 'cancelled';
    } else if (note.startsWith('Error: ')) {
      const isInactive = note === `Error: ${OLD_INACTIVITY_ERROR}`;
      status = isInactive ? 'inactive' : 'failed';
      notice = isInactive ? 'inactive' : 'error';
    } else {
      status = notice = 'stopped-unexpectedly';
    }
    items.push({ kind: 'notice', id: `${id}-note`, notice, text: note, at });
  }
  return { ...message, content: text, items, turn: { status } };
}

/** The stored version: a whole number of 0 or more, otherwise 0. */
export function readVersion(data: unknown): number {
  if (!isRecord(data)) return 0;
  const version = data.settingsVersion;
  return typeof version === 'number' && Number.isInteger(version) && version >= 0 ? version : 0;
}

/** Migrates data of version `from` (not newer than SETTINGS_VERSION) to `to`, by default SETTINGS_VERSION. */
export function migrate(data: Record<string, unknown>, from: number, to: number = SETTINGS_VERSION): Record<string, unknown> {
  let migrated = data;
  for (let version = from; version < to; version++) {
    migrated = MIGRATIONS[version](migrated);
  }
  return migrated;
}
