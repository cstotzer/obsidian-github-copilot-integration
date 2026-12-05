// The chat input's note picker, core side (note-link-input, design.md
// Decisions 1 to 4, 6 and 7). `linkQueryAt` reads the open `[[` link around the
// caret; `NotePicker` ranks the notes and headings the picker offers and writes
// the canonical labeled link (ADR 0032). Pure: the notes, the scope check and
// the fuzzy matcher come in as functions; nothing here touches Obsidian,
// CodeMirror or Node.

/** The open link around the caret and the range a pick replaces (Decision 2). */
export interface LinkQuery {
  /** Offset of the `[[` in the line. */
  from: number;
  /** End of the replaced range: after the closing `]]` when one follows the caret, else the caret. */
  to: number;
  /** The note text typed after `[[` (before any `#`). */
  note: string;
  /** The heading query after the first `#`; null in note mode (no `#`). */
  heading: string | null;
}

/**
 * The link being typed at `caret` in `line`: the last `[[` before the caret with
 * no `]]` after it, the caret in the target part (no `|` yet), not a block link.
 * Null when the picker must stay closed.
 */
export function linkQueryAt(line: string, caret: number): LinkQuery | null {
  const before = line.slice(0, caret);
  const open = before.lastIndexOf('[[');
  if (open === -1) return null;
  const inner = before.slice(open + 2);
  if (inner.includes(']]') || inner.includes('|')) return null;
  const hash = inner.indexOf('#');
  const note = hash === -1 ? inner : inner.slice(0, hash);
  const heading = hash === -1 ? null : inner.slice(hash + 1);
  if (heading !== null && heading.startsWith('^')) return null;
  const rest = line.slice(caret);
  const close = rest.indexOf(']]');
  const next = rest.indexOf('[[');
  const to = close !== -1 && (next === -1 || close < next) ? caret + close + 2 : caret;
  return { from: open, to, note, heading };
}
