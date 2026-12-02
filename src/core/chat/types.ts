// The chat data: conversations (conversation-history, in the conversation
// store) and automatic note context (vault-context, in the plugin data). The
// chat default model moved to chat-session's own section in settings version 2.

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
  /** A user message's place in the Copilot session that took it (message-edit, design.md Decision 1); absent when Copilot never took it or it was saved before this existed. */
  cli?: CliPlace;
}

/** The Copilot session and the id the CLI gave a user message's turn, so a rewind can cut just before it. */
export interface CliPlace {
  sessionId: string;
  eventId: string;
}

export interface ChatThread {
  id: string;
  messages: ChatMessage[];
  model: string;
  contextFile?: string;
  created: number;
  updated: number;
  /** The ids of the Copilot sessions this conversation used, in the order they started (conversation-store, Decision 8). */
  sessionIds?: string[];
  /** The name the user gave it (conversation-list); without one the title is derived (conversation-history/titles.ts). */
  title?: string;
  /** Set when an edit reset Copilot's memory: the next send starts a new session instead of resuming the last one (message-edit, design.md Decision 5). */
  newSessionNext?: true;
}

/** The conversations (conversation-history): the live value of the conversation store. */
export interface ConversationData {
  threads: ChatThread[];
  /** The conversation most recently started; each chat view also keeps its own. */
  currentThreadId: string | null;
}

/** The chat options stored in the plugin data (vault-context). */
export interface ChatOptions {
  /** Send the active note with each message; default on. */
  autoIncludeContext: boolean;
}

/** What a chat view reads: the conversations and the chat options. */
export type ChatData = ConversationData & ChatOptions;

export function defaultChatData(): ChatData {
  return { threads: [], currentThreadId: null, autoIncludeContext: true };
}
