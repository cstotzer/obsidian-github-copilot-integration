// The stored chat data: conversations (conversation-history) and automatic note
// context (vault-context). The chat default model moved to chat-session's own
// section in settings version 2.

import type { ReplyStatus, SavedItem } from './transcript/items';

export type MessageRole = 'user' | 'assistant' | 'system';

/** How a reply's turn went (chat-transcript): its end, duration and tokens when known. */
export interface ReplyTurn {
  status: ReplyStatus;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  /** The text: the user's prompt, or the reply's own text (what Copy and Insert use). */
  content: string;
  timestamp: number;
  streaming?: boolean;
  /** A reply's timeline in compact form (chat-transcript; settings version 3). */
  items?: SavedItem[];
  turn?: ReplyTurn;
}

export interface ChatThread {
  id: string;
  messages: ChatMessage[];
  model: string;
  contextFile?: string;
  created: number;
  updated: number;
}

export interface ChatData {
  threads: ChatThread[];
  /** The conversation most recently started; each chat view also keeps its own. */
  currentThreadId: string | null;
  /** Send the active note with each message; default on. */
  autoIncludeContext: boolean;
}

export function defaultChatData(): ChatData {
  return { threads: [], currentThreadId: null, autoIncludeContext: true };
}
