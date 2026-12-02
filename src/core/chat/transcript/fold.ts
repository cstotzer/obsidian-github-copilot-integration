// Folding at render time (chat-transcript design.md Decision 3): two or more
// calls in a row of the same tool of the same MCP server show as one row with
// a count. A resolved approval card counts as part of the call before it, so
// the run goes on; an open card ends the run and stays visible
// (tool-permissions, design.md Decision 8). Folding is not stored in the items.

import { STATUS_SEVERITY, type ItemStatus, type PermissionItem, type ToolItem, type TranscriptItem } from './items';

export type FoldedItem = ToolItem | PermissionItem;

export type Segment =
  | { kind: 'item'; item: TranscriptItem }
  | { kind: 'fold'; id: string; name: string; mcpServer: string; status: ItemStatus; items: FoldedItem[] };

/** The worst status of the items: running, then denied, failed, stopped, succeeded. */
export function worstStatus(statuses: readonly ItemStatus[]): ItemStatus {
  for (const status of STATUS_SEVERITY) if (statuses.includes(status)) return status;
  return 'succeeded';
}

const foldKey = (item: TranscriptItem): string | null =>
  item.kind === 'tool' && item.mcpServer ? `${item.mcpServer}\u0000${item.name}` : null;

/** The tool calls of a folded run, without their cards. */
export const foldedCalls = (items: readonly FoldedItem[]): ToolItem[] =>
  items.filter((item): item is ToolItem => item.kind === 'tool');

export function foldItems(items: readonly TranscriptItem[]): Segment[] {
  const segments: Segment[] = [];
  let i = 0;
  while (i < items.length) {
    const key = foldKey(items[i]);
    let j = i + 1;
    let calls = 1;
    if (key !== null) {
      for (; j < items.length; j++) {
        const next = items[j];
        if (foldKey(next) === key) {
          calls++;
        } else if (!(next.kind === 'permission' && next.state !== 'open' && next.toolCallId === items[j - 1].id)) {
          break;
        }
      }
    }
    if (key !== null && calls >= 2) {
      // A card after the run's last call stays with it; nothing else trails.
      const run = items.slice(i, j) as FoldedItem[];
      const tools = foldedCalls(run);
      segments.push({
        kind: 'fold',
        id: `fold:${run[0].id}`,
        name: tools[0].name,
        mcpServer: tools[0].mcpServer ?? '',
        status: worstStatus(tools.map((t) => t.status)),
        items: run,
      });
    } else {
      for (let k = i; k < j; k++) segments.push({ kind: 'item', item: items[k] });
    }
    i = j;
  }
  return segments;
}
