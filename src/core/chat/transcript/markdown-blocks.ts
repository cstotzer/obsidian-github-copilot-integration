// Splits streaming Markdown into finished blocks and the open last block
// (chat-transcript design.md Decision 5). A block ends at a blank line outside
// a fenced code block. Finished blocks never change again, so the chat renders
// each of them once; only the open block is rendered again as text arrives.

export interface MarkdownBlocks {
  /** Finished blocks, without their trailing blank lines. */
  closed: string[];
  /** The block still being written; empty when the text ends with a blank line. */
  open: string;
  /** The fence the open block is inside (for example "```"), when it is. */
  openFence?: string;
}

/** An opening or closing code fence line (shared with note-paths, note-link-replies). */
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** Whether `line` closes the fence `fence`: the same character, at least as long, and nothing after it. */
export function closesFence(line: string, fence: string): boolean {
  const match = FENCE.exec(line);
  return !!match && match[1][0] === fence[0] && match[1].length >= fence.length && line.trim() === match[1];
}

export function splitBlocks(text: string): MarkdownBlocks {
  const lines = text.split('\n');
  const closed: string[] = [];
  let current: string[] = [];
  let fence: string | undefined;

  for (const line of lines) {
    const match = FENCE.exec(line);
    if (fence) {
      current.push(line);
      if (closesFence(line, fence)) fence = undefined;
      continue;
    }
    if (match) {
      fence = match[1];
      current.push(line);
      continue;
    }
    if (line.trim() === '') {
      if (current.length) {
        closed.push(current.join('\n'));
        current = [];
      }
      continue;
    }
    current.push(line);
  }
  return { closed, open: current.join('\n'), ...(fence ? { openFence: fence } : {}) };
}

/** The open block as it is shown: an open code fence gets its closing fence, so it renders as code. */
export function displayOpenBlock(blocks: MarkdownBlocks): string {
  return blocks.openFence ? `${blocks.open}\n${blocks.openFence}` : blocks.open;
}
