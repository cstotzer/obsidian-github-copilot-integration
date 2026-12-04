// Types of the tool-permissions core (design.md Decisions 3 and 6, ADR 0021).
// The SDK adapter maps a CLI permission request to a PermissionAsk; the policy
// decides it; the broker asks the user through the approval card when needed.

/** Which session the request comes from: chat, or an editor action / inline edit. */
export type SessionKind = 'chat' | 'action';

/** The request kinds the plugin knows; anything else is `other`, with `rawKind` kept. */
export type PermissionKind = 'url' | 'mcp' | 'custom-tool' | 'hook' | 'shell' | 'read' | 'write' | 'memory' | 'other';

/** One permission request, built by the SDK adapter. Never holds SDK types. */
export interface PermissionAsk {
  requestId: string;
  kind: PermissionKind;
  /** The request's kind as the CLI sent it. */
  rawKind: string;
  toolCallId?: string;
  agentId?: string;
  /** The tool's name as the CLI sends it (namespaced `<server>-<tool>` for MCP). */
  toolName: string;
  toolTitle?: string;
  mcpServer?: string;
  /** The raw MCP tool name, without the server prefix. */
  mcpTool?: string;
  /** The MCP server's own read-only flag; labels the card only. */
  readOnlyHint?: boolean;
  mainArg?: string;
  /** The vault path of the note the main argument names, when a plugin tool's rule is sure of it (note-link-display, Decision 4). */
  mainArgNote?: string;
  /** The call's arguments, a JSON value. */
  args?: unknown;
  /** The agent's stated reason, or the tool's description. */
  reason?: string;
  url?: string;
  /** A plugin write's planned change, set by the broker after the rule's prepare (vault-write-tools). */
  preview?: WritePreview;
}

/** A plugin write's change as the card shows it: `before` is null for a new note. */
export interface WritePreview {
  path: string;
  before: string | null;
  after: string;
}

/** What a write rule's prepare gives: the change to show, or a refusal without a card. */
export type PrepareResult =
  | { type: 'planned'; preview: WritePreview }
  /** `feedback`: for the model, starting "Not a user decision: …"; `reason`: short, for the rule's own log. */
  | { type: 'refused'; feedback: string; reason: string };

/** The user's answer on an approval card, or the renderer's on a render failure. */
export type PermissionAnswer =
  | { type: 'allow-once' }
  | { type: 'allow-session' }
  | { type: 'deny'; comment?: string }
  | { type: 'deny'; reason: 'render-failed' };

/** What "Allow for this session" covers. Writes never have one. */
export type SessionScope =
  | { type: 'url'; host: string }
  | { type: 'mcp'; server: string; tool: string }
  | { type: 'subagent' };

export type DenyRuleReason = 'excluded' | 'unknown' | 'action-session' | 'refused';

/** The policy's verdict for one request. */
export type PolicyOutcome =
  | { type: 'allow'; by: 'rule' | 'session-approval' }
  | { type: 'deny'; by: 'rule'; feedback: string; reason: DenyRuleReason }
  | { type: 'ask'; sessionScope?: SessionScope };

/** A rule for one plugin tool (`vault-tools`, `semantic-context`). */
export interface ToolRule {
  name: string;
  access: 'read' | 'write';
  /** Display details for the card. */
  describe?(args: unknown): { mainArg?: string; mainArgNote?: string };
  /**
   * Write rules: plans the change before the card (ADR 0022). The broker
   * awaits it; a refusal is denied without a card, a throw fails closed.
   */
  prepare?(args: unknown, ctx: { toolCallId: string }): Promise<PrepareResult>;
  /** Drops the call's plan if it is still kept; a no-op otherwise. */
  release?(toolCallId: string): void;
}

/** Why the plugin denies open requests on the user's behalf. */
export type DenyOpenReason = 'cancelled' | 'closed' | 'left' | 'render-failed' | 'turn-ended';

/**
 * The broker's answer to the adapter. `by: 'user'` marks the user's own
 * answers, which the adapter attributes as a human response.
 */
export type BrokerResult =
  | { type: 'allow'; by: 'user' | 'session-approval' | 'rule' }
  | { type: 'deny'; by: 'user' | 'rule' | 'plugin'; feedback: string };

/** How an approval card ended; the transcript item's state takes these values. */
export type PermissionOutcome =
  | 'allowed-once'
  | 'allowed-session'
  | 'denied-user'
  | 'denied-stopped'
  | 'denied-closed'
  | 'denied-left'
  | 'denied-error';
