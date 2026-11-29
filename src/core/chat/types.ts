// The stored chat data: conversations (conversation-history), the chat default
// model (chat-session) and automatic note context (vault-context).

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
  /** Model id a new conversation starts with; default `auto`. */
  defaultChatModel: string;
  /** Send the active note with each message; default on. */
  autoIncludeContext: boolean;
}

export function defaultChatData(): ChatData {
  return { threads: [], currentThreadId: null, defaultChatModel: 'auto', autoIncludeContext: true };
}
