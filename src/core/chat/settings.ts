// Settings section of the stored chat data, under the top-level key
// `chatSettings`. Malformed conversations and messages are dropped on their
// own; unknown fields are kept at every level.

import { defaultChatData, type ChatData, type ChatMessage, type ChatThread } from './types';
import { isRecord, readBoolean, readList, type SettingsSection } from '../settings/section';
import type { SavedItem } from './transcript/items';
import { outcomeNotice } from './transcript/reducer';
import { readSavedItems } from './transcript/saved';

const ROLES = new Set(['user', 'assistant', 'system']);

export function isChatMessage(value: unknown): value is ChatMessage {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.role === 'string' && ROLES.has(value.role) &&
    typeof value.content === 'string' &&
    typeof value.timestamp === 'number' &&
    (value.streaming === undefined || typeof value.streaming === 'boolean')
  );
}

export function isChatThread(value: unknown): value is ChatThread {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    Array.isArray(value.messages) &&
    typeof value.model === 'string' &&
    typeof value.created === 'number' &&
    typeof value.updated === 'number' &&
    (value.contextFile === undefined || typeof value.contextFile === 'string')
  );
}

export const chatSection: SettingsSection<ChatData> = {
  keys: ['chatSettings'],
  read(data) {
    const stored = data.chatSettings;
    if (!isRecord(stored)) return defaultChatData();
    const defaults = defaultChatData();
    const threads = readList(stored.threads, isChatThread, () => []).map((thread) => ({
      ...thread,
      messages: thread.messages.filter(isChatMessage).map(readMessage),
    }));
    return {
      ...stored,
      threads,
      currentThreadId: typeof stored.currentThreadId === 'string' ? stored.currentThreadId : defaults.currentThreadId,
      autoIncludeContext: readBoolean(stored.autoIncludeContext, defaults.autoIncludeContext),
    };
  },
  write: (value) => ({ chatSettings: value }),
};

/** Running blocks of a reply saved while it ran become stopped; streaming text ends. */
function stopRunning(items: SavedItem[]): SavedItem[] {
  return items.map((item) => {
    if (item.kind === 'tool' && item.status === 'running') return { ...item, status: 'stopped' };
    if (item.kind === 'subagent') return { ...item, ...(item.status === 'running' ? { status: 'stopped' as const } : {}), items: stopRunning(item.items as SavedItem[]) };
    if (item.kind === 'text' && item.streaming) return { ...item, streaming: false };
    return item;
  });
}

/**
 * One stored message: its saved timeline read item by item (malformed items
 * dropped, unknown kinds kept), and a reply saved while it still ran shown as
 * interrupted (chat-transcript design.md Decision 7; known gaps F14).
 */
function readMessage(stored: ChatMessage): ChatMessage {
  const message: ChatMessage = { ...stored };
  if ('items' in message) {
    if (Array.isArray(message.items)) message.items = readSavedItems(message.items);
    else delete message.items;
  }
  if ('turn' in message && !(isRecord(message.turn) && typeof message.turn.status === 'string')) delete message.turn;
  if (message.streaming === true && message.role === 'assistant') {
    const note = outcomeNotice({ status: 'interrupted' });
    const items = message.items ?? (message.content ? [{ kind: 'text' as const, id: `${message.id}-0`, markdown: message.content, streaming: false, at: message.timestamp }] : []);
    message.items = [
      ...stopRunning(items),
      ...(note ? [{ kind: 'notice' as const, id: `${message.id}-interrupted`, notice: note.notice, text: note.text, at: message.timestamp }] : []),
    ];
    message.turn = { ...(message.turn ?? {}), status: 'interrupted' };
    message.streaming = false;
  }
  return message;
}
