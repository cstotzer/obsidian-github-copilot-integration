// Folding at render time (chat-transcript design.md Decision 3): two or more
// calls in a row of the same tool of the same MCP server show as one row with
// a count. Folding is not stored in the items.

import { STATUS_SEVERITY, type ItemStatus, type ToolItem, type TranscriptItem } from './items';

export type Segment =
  | { kind: 'item'; item: TranscriptItem }
  | { kind: 'fold'; id: string; name: string; mcpServer: string; status: ItemStatus; items: ToolItem[] };

/** The worst status of the items: running, then denied, failed, stopped, succeeded. */
export function worstStatus(statuses: readonly ItemStatus[]): ItemStatus {
  for (const status of STATUS_SEVERITY) if (statuses.includes(status)) return status;
  return 'succeeded';
}

const foldKey = (item: TranscriptItem): string | null =>
  item.kind === 'tool' && item.mcpServer ? `${item.mcpServer}\u0000${item.name}` : null;

export function foldItems(items: readonly TranscriptItem[]): Segment[] {
  const segments: Segment[] = [];
  let i = 0;
  while (i < items.length) {
    const key = foldKey(items[i]);
    let j = i + 1;
    if (key !== null) while (j < items.length && foldKey(items[j]) === key) j++;
    if (key !== null && j - i >= 2) {
      const run = items.slice(i, j) as ToolItem[];
      segments.push({
        kind: 'fold',
        id: `fold:${run[0].id}`,
        name: run[0].name,
        mcpServer: run[0].mcpServer ?? '',
        status: worstStatus(run.map((t) => t.status)),
        items: run,
      });
    } else {
      for (let k = i; k < j; k++) segments.push({ kind: 'item', item: items[k] });
    }
    i = j;
  }
  return segments;
}
