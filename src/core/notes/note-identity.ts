// A note's identity (note-link-display, design.md Decisions 2 and 3, ADR 0032):
// its canonical link (the full path from the vault root without `.md`) and its
// shortest unique label, the same for every surface the plugin draws. Pure:
// the note paths come from a list source; nothing here touches Obsidian.

import type { Log } from '../diagnostics/logger';

export interface NoteIdentity {
  /** Full path from the vault root without `.md`, plus `#subpath` when given: the link target. */
  link: string;
  /** Shortest unique name; with a subpath `Label > Heading`. */
  label: string;
}

/** Whether a path names a Markdown note (`.md`, any case). */
export function isNotePath(path: string): boolean {
  return /\.md$/i.test(path);
}

const withoutExtension = (path: string): string => path.replace(/\.md$/i, '');

/** The link target: the path without `.md`, plus `#subpath` when given. The one place that strips `.md` and joins the subpath. */
function linkTarget(path: string, subpath?: string): string {
  const base = withoutExtension(path);
  const sub = subpath?.replace(/^#/, '') ?? '';
  return sub === '' ? base : `${base}#${sub}`;
}

/** Characters that end or split a wikilink target; a path holding one cannot be written as a link (note-link-guidance, Decision 2). */
export const NOT_IN_A_LINK = /[[\]|#^]/;

/** A heading as Obsidian writes it into a link: `[ ] | # ^` become spaces, runs of spaces one space. Empty when nothing is left. */
function headingForLink(heading: string): string {
  return heading.replace(/^#/, '').replace(/[[\]|#^]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * A note as the agent reads it (note-link-guidance, Decision 2): its full-folder
 * wikilink `[[Folder/Sub/Note]]`, or `[[Folder/Sub/Note#Heading]]`. A path
 * a wikilink cannot carry (`Code/C#.md`) stays its vault path in backticks,
 * the only form the tools take back. Pure.
 */
export function noteLink(path: string, subpath?: string): string {
  if (NOT_IN_A_LINK.test(withoutExtension(path))) return `\`${path}\``;
  return `[[${linkTarget(path, subpath === undefined ? undefined : headingForLink(subpath))}]]`;
}

/**
 * Index of note names, built from a list of note paths on first use and again
 * after `invalidate()`. A label lookup is a map lookup plus a suffix check over
 * the few notes that share the file name.
 */
export class NoteNameIndex {
  /** Lower-cased note name → the lower-cased segments of every note with that name. */
  private byName: Map<string, string[][]> | null = null;
  private paths: Set<string> = new Set();
  /** Lower-cased path without `.md` → the real-case paths of the notes with it (two notes may differ only by case). */
  private realPathsByLower: Map<string, string[]> = new Map();
  /** Every note's real-case path, as of the last rebuild. */
  private allNotes: readonly string[] = [];

  constructor(
    private readonly source: () => readonly string[],
    private readonly log: Log,
  ) {}

  /** Marks the index stale; the next lookup rebuilds it. */
  invalidate(): void {
    this.byName = null;
  }

  /** Whether a Markdown note is at `path` (case-insensitive), as of the last rebuild. */
  has(path: string): boolean {
    this.build();
    return this.paths.has(withoutExtension(path).toLowerCase());
  }

  /** The real-case paths of the notes whose path equals `path` without regard to case, as of the last rebuild. */
  pathsIgnoringCase(path: string): string[] {
    this.build();
    return [...(this.realPathsByLower.get(withoutExtension(path).toLowerCase()) ?? [])];
  }

  /** Every note's real-case path (with `.md`), as of the last rebuild; the list the picker offers (note-link-input, Decision 7). */
  notes(): readonly string[] {
    this.build();
    return this.allNotes;
  }

  identity(path: string, subpath?: string): NoteIdentity {
    const segments = withoutExtension(path).split('/');
    let label = this.shortest(segments);
    const sub = subpath?.replace(/^#/, '') ?? '';
    if (sub !== '') label = `${label} > ${sub}`;
    return { link: linkTarget(path, subpath), label };
  }

  private build(): Map<string, string[][]> {
    if (this.byName) return this.byName;
    const byName = new Map<string, string[][]>();
    const paths = new Set<string>();
    const realPathsByLower = new Map<string, string[]>();
    const notes = [...this.source()];
    for (const note of notes) {
      const lower = withoutExtension(note).toLowerCase();
      paths.add(lower);
      const real = realPathsByLower.get(lower);
      if (real) real.push(note);
      else realPathsByLower.set(lower, [note]);
      const segments = lower.split('/');
      const name = segments[segments.length - 1];
      const list = byName.get(name);
      if (list) list.push(segments);
      else byName.set(name, [segments]);
    }
    this.byName = byName;
    this.paths = paths;
    this.realPathsByLower = realPathsByLower;
    this.allNotes = notes;
    this.log.debug('Note name index rebuilt', { notes: notes.length });
    return byName;
  }

  /** The last k segments, for the smallest k no other note ends with; the full path when none is unique. */
  private shortest(segments: string[]): string {
    const byName = this.build();
    const lower = segments.map((s) => s.toLowerCase());
    const same = (byName.get(lower[lower.length - 1]) ?? []).filter((other) => other.join('/') !== lower.join('/'));
    for (let k = 1; k <= segments.length; k++) {
      const suffix = lower.slice(-k);
      const taken = same.some((other) => other.length >= k && other.slice(-k).every((s, i) => s === suffix[i]));
      if (!taken) return segments.slice(-k).join('/');
    }
    return segments.join('/');
  }
}
