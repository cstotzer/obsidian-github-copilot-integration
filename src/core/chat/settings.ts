// Settings section of the stored chat data, under the top-level key
// `chatSettings`. Malformed conversations and messages are dropped on their
// own; unknown fields are kept at every level.

import { defaultChatData, type ChatData, type ChatMessage, type ChatThread } from './types';
import { isRecord, readBoolean, readList, readNonEmptyString, type SettingsSection } from '../settings/section';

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
      messages: thread.messages.filter(isChatMessage).map((message) => ({ ...message })),
    }));
    return {
      ...stored,
      threads,
      currentThreadId: typeof stored.currentThreadId === 'string' ? stored.currentThreadId : defaults.currentThreadId,
      defaultChatModel: readNonEmptyString(stored.defaultChatModel, defaults.defaultChatModel),
      autoIncludeContext: readBoolean(stored.autoIncludeContext, defaults.autoIncludeContext),
    };
  },
  write: (value) => ({ chatSettings: value }),
};
