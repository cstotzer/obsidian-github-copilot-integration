// The stored chat data: conversations (conversation-history) and automatic note
// context (vault-context). The chat default model moved to chat-session's own
// section in settings version 2.

export type MessageRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: number;
  streaming?: boolean;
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
