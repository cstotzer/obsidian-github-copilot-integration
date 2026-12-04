// The chat transcript's items (ADR 0019; chat-transcript design.md Decision 3).
// A reply is a timeline of these, in the order they happened. Live replies and
// saved replies use the same model; the saved form drops reasoning and cuts
// long fields (saved.ts).

import type { ToolEnding } from './ending';

export type ItemStatus = 'running' | 'succeeded' | 'failed' | 'denied' | 'stopped';

export type NoticeKind = 'error' | 'cancelled' | 'inactive' | 'stopped-unexpectedly' | 'compaction' | 'interrupted' | 'not-saved' | 'not-resumed' | 'resumed';

/** A user prompt shown inside the transcript (reserved for chat-controls; sub-agent prompts in verbose). */
export interface UserItem {
  kind: 'user';
  id: string;
  text: string;
  at: number;
}

export interface TextItem {
  kind: 'text';
  /** The message id from the CLI. */
  id: string;
  markdown: string;
  streaming: boolean;
  at: number;
}

export interface ReasoningItem {
  kind: 'reasoning';
  /** The reasoning id from the CLI. */
  id: string;
  text: string;
  firstAt: number;
  lastAt: number;
  done: boolean;
}

export interface ToolItem {
  kind: 'tool';
  /** The tool call id from the CLI. */
  id: string;
  name: string;
  title?: string;
  mcpServer?: string;
  status: ItemStatus;
  /** One line: the title, else the main argument, else the name. */
  summary: string;
  /** The main argument (command, path, pattern, …), shown first in IN. */
  mainArg?: string;
  /** The main argument is a path (note-links): the row links it when it names an existing vault file. */
  mainArgIsPath?: true;
  /**
   * The note the call's approval card names (a create given a link: where the card says it goes), copied from the card
   * so the row shows its label unresolved before Allow and after Deny (note-link-create, Decision 11). A vault path, saved with the item.
   */
  mainArgNote?: string;
  /** All arguments as formatted JSON. */
  argsText?: string;
  progress?: string;
  output?: string;
  detail?: string;
  error?: string;
  /** How the call ended (tool-block-outcomes, ending.ts); absent while running and in replies saved before endings. */
  ending?: ToolEnding;
  /** The short reason the row shows; empty for succeeded. */
  endingReason?: string;
  /** The full text the expanded body shows. */
  endingDetail?: string;
  startedAt: number;
  endedAt?: number;
  /** Characters not saved (saved replies only). */
  truncated?: { args?: number; output?: number };
}

export interface SubagentItem {
  kind: 'subagent';
  /** The id of the tool call (`task`) that started the sub-agent. */
  id: string;
  agentId: string;
  name: string;
  description?: string;
  status: ItemStatus;
  /** The sub-agent's own items. Empty in the live reducer state, which keeps them in its lists. */
  items: TranscriptItem[];
  error?: string;
  /** How the call ended (tool-block-outcomes, ending.ts); absent while running and in replies saved before endings. */
  ending?: ToolEnding;
  /** The short reason the row shows; empty for succeeded. */
  endingReason?: string;
  /** The full text the expanded body shows. */
  endingDetail?: string;
  startedAt: number;
  endedAt?: number;
  toolCalls?: number;
  /** Nested items left out of a saved reply (deeper than the saved limit). */
  droppedItems?: number;
}

export interface NoticeItem {
  kind: 'notice';
  id: string;
  notice: NoticeKind;
  text: string;
  at: number;
}

/** How an approval card stands: open, or how it was answered (tool-permissions, design.md Decision 8). */
export type PermissionState =
  | 'open'
  | 'allowed-once'
  | 'allowed-session'
  /** A call an earlier "Allow for this session" covers; never a card (task 5.5). */
  | 'allowed-by-session'
  | 'denied-user'
  | 'denied-stopped'
  | 'denied-closed'
  | 'denied-left'
  | 'denied-error';

/** An approval card (tool-permissions, design.md Decision 8): below its tool call's block. */
export interface PermissionItem {
  kind: 'permission';
  /** The permission request id. */
  id: string;
  toolCallId?: string;
  state: PermissionState;
  requestKind: 'url' | 'mcp' | 'custom-tool' | 'hook' | 'other';
  toolName: string;
  toolTitle?: string;
  mcpServer?: string;
  /** The MCP server's own read-only flag; shown, never trusted. */
  readOnlyHint?: boolean;
  /** Not saved. */
  mainArg?: string;
  /** The vault path of the note the main argument names; the card shows it as a note link. Not saved. */
  mainArgNote?: string;
  /** All arguments as formatted JSON. Not saved. */
  argsText?: string;
  /** The agent's stated reason. Not saved. */
  reason?: string;
  /** The "Allow for this session" scope, e.g. "example.com"; absent = no session option. For `allowed-by-session`, the approval that covers the call. */
  sessionScopeLabel?: string;
  /** The user's comment sent with a denial. */
  comment?: string;
  /** A plugin write's change, shown as a diff while open; dropped when answered, never saved (vault-write-tools). */
  diff?: { path: string; before: string | null; after: string };
  /** The sub-agent that made the call: its name, and description when there is one, cut to 80 characters. Saved. */
  subagentLabel?: string;
  openedAt: number;
  resolvedAt?: number;
}

/** Reserved for question cards (ADR 0019); not created yet. */
export interface QuestionItem {
  kind: 'question';
  id: string;
  requestId: string;
}

export type TranscriptItem =
  | UserItem
  | TextItem
  | ReasoningItem
  | ToolItem
  | SubagentItem
  | NoticeItem
  | PermissionItem
  | QuestionItem;

/** What a saved reply holds: everything except reasoning. */
export type SavedItem = Exclude<TranscriptItem, ReasoningItem>;

export const ITEM_KINDS: readonly TranscriptItem['kind'][] = [
  'user', 'text', 'reasoning', 'tool', 'subagent', 'notice', 'permission', 'question',
];

/** How a reply ended, as saved with it. */
export type ReplyStatus = 'completed' | 'cancelled' | 'failed' | 'inactive' | 'stopped-unexpectedly' | 'interrupted';

/** Status order for folded rows: the first one present wins. */
export const STATUS_SEVERITY: readonly ItemStatus[] = ['running', 'denied', 'failed', 'stopped', 'succeeded'];
