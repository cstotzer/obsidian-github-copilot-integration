// Settings section of the stored chat data, under the top-level key
// `chatSettings`. Malformed conversations and messages are dropped on their
// own; unknown fields are kept at every level.

import { defaultChatData, type ChatData } from './types';
import { isRecord, readBoolean, readList, type SettingsSection } from '../settings/section';
import { isChatMessage, isChatThread, readMessage } from '../conversation-history/format';

// Moved to the conversation store's formats (conversation-store, tasks.md 2.1).
export { isChatMessage, isChatThread } from '../conversation-history/format';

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
