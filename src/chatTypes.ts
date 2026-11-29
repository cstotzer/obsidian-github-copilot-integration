// ── Chat Types and Interfaces ─────────────────────────────────────────────────
// The chat data types live in core (src/core/chat/types.ts); they are
// re-exported here under their old names.

import { defaultChatData, type ChatData } from './core/chat/types';

export type { MessageRole, ChatMessage, ChatThread } from './core/chat/types';

export const VIEW_TYPE_COPILOT_CHAT = 'copilot-chat';

export type CopilotChatSettings = ChatData;

export const DEFAULT_CHAT_SETTINGS: CopilotChatSettings = defaultChatData();
