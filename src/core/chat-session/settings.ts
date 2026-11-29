// Settings of chat-session: the model new conversations start with. Stored at
// the top level as `defaultChatModel` (moved out of the chat data in settings
// version 2).

import { readNonEmptyString, type SettingsSection } from '../settings/section';
import type { TabSectionInfo } from '../settings/tab-sections';

export interface ChatSessionSettings {
  /** "Default chat model": model id for new conversations; default `auto`. */
  defaultChatModel: string;
}

export const chatSessionSection: SettingsSection<ChatSessionSettings> = {
  keys: ['defaultChatModel'],
  read: (data) => ({ defaultChatModel: readNonEmptyString(data.defaultChatModel, 'auto') }),
  write: (value) => ({ defaultChatModel: value.defaultChatModel }),
};

export const chatSessionTabSection: TabSectionInfo = { id: 'chat-session', heading: 'Chat', order: 200 };
