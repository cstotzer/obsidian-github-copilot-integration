// The display part of a permission request (tool-permissions, design.md
// Decision 6): the broker's `opened` event turned into what the approval card
// shows, with the arguments already formatted, so the SDK adapter does no
// formatting and the UI never sees a PermissionAsk.

import type { PermissionOpened } from './broker';
import type { PermissionKind, WritePreview } from './types';

/** The request kinds a card can show; the others are denied before a card opens. */
export type CardRequestKind = 'url' | 'mcp' | 'custom-tool' | 'hook' | 'other';

export interface PermissionCardData {
  requestKind: CardRequestKind;
  toolName: string;
  toolTitle?: string;
  mcpServer?: string;
  /** The MCP server's own read-only flag ("read-only (server says)"). */
  readOnlyHint?: boolean;
  mainArg?: string;
  /** The vault path of the note the main argument names; the card shows it as a note link (note-link-display); never saved. */
  mainArgNote?: string;
  /** All arguments as indented JSON; absent without arguments. */
  argsText?: string;
  /** The agent's stated reason, or the tool's description. */
  reason?: string;
  /** A plugin write's change, shown as a diff while the card is open (vault-write-tools); never saved. */
  diff?: WritePreview;
}

const CARD_KINDS: ReadonlySet<PermissionKind> = new Set<PermissionKind>(['url', 'mcp', 'custom-tool', 'hook']);

export function toCardData(opened: PermissionOpened): PermissionCardData {
  const { ask } = opened;
  const card: PermissionCardData = {
    requestKind: CARD_KINDS.has(ask.kind) ? (ask.kind as CardRequestKind) : 'other',
    toolName: ask.toolName,
  };
  if (ask.toolTitle !== undefined) card.toolTitle = ask.toolTitle;
  if (ask.mcpServer !== undefined) card.mcpServer = ask.mcpServer;
  if (ask.readOnlyHint !== undefined) card.readOnlyHint = ask.readOnlyHint;
  if (ask.mainArg !== undefined) card.mainArg = ask.mainArg;
  if (ask.mainArgNote !== undefined) card.mainArgNote = ask.mainArgNote;
  const argsText = formatArgs(ask.args);
  if (argsText !== undefined) card.argsText = argsText;
  if (ask.reason !== undefined) card.reason = ask.reason;
  if (ask.preview !== undefined) card.diff = { path: ask.preview.path, before: ask.preview.before, after: ask.preview.after };
  return card;
}

function formatArgs(args: unknown): string | undefined {
  if (args === undefined) return undefined;
  try {
    return JSON.stringify(args, null, 2) ?? String(args);
  } catch {
    return '[arguments could not be shown]';
  }
}
