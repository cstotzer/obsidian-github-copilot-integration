// Port: where conversations are stored, one file per conversation plus a list
// (conversation-store, design.md Decision 4; ADR 0025). The port moves text;
// core owns the formats (src/core/conversation-history/format.ts).
// Implemented by src/adapters/obsidian/conversation-storage.ts.

export interface ConversationStorage {
  /** The text of index.json, or null when there is none. Rejects when it cannot be read. */
  readIndex(): Promise<string | null>;
  /** Ids that have a conversation file (index.json and temporary files excluded). [] when the folder is missing. */
  listConversations(): Promise<string[]>;
  /** The text of one conversation, or null when it has no file. Rejects when it cannot be read. */
  readConversation(id: string): Promise<string | null>;
  /** Replaces one conversation's file (creates the folder). The old file stays whole until the new one is complete. */
  writeConversation(id: string, text: string): Promise<void>;
  /** Replaces index.json the same way. */
  writeIndex(text: string): Promise<void>;
  /** Removes one conversation's file; nothing when it has none (the move's cleanup, a deleted or an empty conversation). */
  removeConversation(id: string): Promise<void>;
}
