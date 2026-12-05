// The chat input's note picker, core side (note-link-input, design.md
// Decisions 1 to 4, 6 and 7). `linkQueryAt` reads the open `[[` link around the
// caret; `NotePicker` ranks the notes and headings the picker offers and writes
// the canonical labeled link (ADR 0032). Pure: the notes, the scope check and
// the fuzzy matcher come in as functions; nothing here touches Obsidian,
// CodeMirror or Node.

import type { Log } from '../diagnostics/logger';
import type { PreparedSearch } from '../ports/vault';
import { isNotePath, NOT_IN_A_LINK, type NoteIdentity } from './note-identity';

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

/** What a `#` typed at `caret` replaces when it accepts a note (note-link-hash-accept, Decision 3). */
export interface HashAccept {
  /** Offset of the `[[` in the line. */
  from: number;
  /** The caret: text after it (`]]`, `|Label]]`) stays. */
  to: number;
  /** The note text typed after `[[`. */
  note: string;
}

/**
 * Whether a `#` typed at `caret` may accept a note: the caret ends the target of
 * an open link in note mode (no `#` yet, not in the label), the note text is not
 * blank, and nothing but `]]`, `|` or the line end follows. Null otherwise (the
 * `#` is typed as text: heading mode, label, `[[#`, mid-query).
 */
export function hashAcceptAt(line: string, caret: number): HashAccept | null {
  const query = linkQueryAt(line, caret);
  if (!query || query.heading !== null || query.note.trim() === '') return null;
  const rest = line.slice(caret);
  if (rest !== '' && !rest.startsWith(']]') && !rest.startsWith('|')) return null;
  return { from: query.from, to: caret, note: query.note };
}

// ── The notes and headings the picker offers ──

/** At most this many note rows (Decision 3). */
export const NOTE_LIMIT = 20;
/** At most this many heading rows (Decision 4). */
export const HEADING_LIMIT = 50;

/** A note row: its path with `.md`, the link target and shortest unique label (ADR 0032), and its full folder (`''` at the root). */
export interface NoteOption {
  path: string;
  link: string;
  label: string;
  folder: string;
}

/** A heading row of one note: the heading text and level, the link target with `#heading`, and the label `Label > Heading`. */
export interface HeadingOption {
  heading: string;
  level: number;
  link: string;
  label: string;
}

export interface NotePickerDeps {
  /** Every Markdown note's path (the shared name index's list). */
  notes(): readonly string[];
  /** The vault tools' scope for reading the note: false or null (no service) keeps it out. */
  inScope(path: string): boolean | null;
  identity(path: string, subpath?: string): NoteIdentity;
  pathsIgnoringCase(path: string): string[];
  resolveLink(linkpath: string): { path: string; matches: string[] } | null;
  headingsOf(path: string): { text: string; level: number }[];
  prepareFuzzy(query: string): PreparedSearch;
  log: Log;
}

interface Entry extends NoteOption {
  /** The path without `.md`: what the query is matched against. */
  text: string;
  /** The file name without `.md`, and its lower-case form (the name tier and the dictionary order, Decision 3). */
  name: string;
  lowerName: string;
}

const byScoreThen = <T>(a: { score: number; item: T }, b: { score: number; item: T }, tie: (x: T, y: T) => number): number =>
  b.score - a.score || tie(a.item, b.item);

/** Notes and headings for the chat input's `[[` picker; one shared instance (`plugin.notePicker`). */
export class NotePicker {
  private cache: Entry[] | null = null;

  constructor(private readonly deps: NotePickerDeps) {}

  /** The next query rebuilds the list: the vault or "Allowed folders" changed. */
  invalidate(): void {
    this.cache = null;
  }

  /** The in-scope notes matching `query`, best first; the notes by path when the query is empty. At most `NOTE_LIMIT`. */
  notes(query: string): NoteOption[] {
    const entries = this.entries();
    let chosen: Entry[];
    if (query.trim() === '') {
      chosen = [...entries].sort(comparePath);
    } else {
      chosen = this.ranked(entries, query);
    }
    return chosen.slice(0, NOTE_LIMIT).map(({ path, link, label, folder }) => ({ path, link, label, folder }));
  }

  /**
   * Two tiers (Decision 3): notes whose name matches, then notes that match only
   * through their folder. In the name tier, names starting with the query come
   * first in dictionary order, then the other name matches by score of the name;
   * the folder tier by score of the path. Ties: shorter path, then path.
   */
  private ranked(entries: Entry[], query: string): Entry[] {
    const match = this.deps.prepareFuzzy(query);
    const typed = query.trim().toLowerCase();
    const tie = (x: Entry, y: Entry): number => x.path.length - y.path.length || comparePath(x, y);
    const prefix: Entry[] = [];
    const named: { score: number; item: Entry }[] = [];
    const folder: { score: number; item: Entry }[] = [];
    for (const entry of entries) {
      const hit = match(entry.text);
      if (!hit) continue;
      if (entry.lowerName.startsWith(typed)) {
        prefix.push(entry);
        continue;
      }
      const nameHit = match(entry.name);
      if (nameHit) named.push({ score: nameHit.score, item: entry });
      else folder.push({ score: hit.score, item: entry });
    }
    prefix.sort((a, b) => (a.lowerName < b.lowerName ? -1 : a.lowerName > b.lowerName ? 1 : 0) || tie(a, b));
    named.sort((a, b) => byScoreThen(a, b, tie));
    folder.sort((a, b) => byScoreThen(a, b, tie));
    return [...prefix, ...named.map((s) => s.item), ...folder.map((s) => s.item)];
  }

  /**
   * The headings of the note `noteText` names, matching `query` when it is not
   * empty; null when no in-scope Markdown note is found (Decision 4).
   */
  headings(noteText: string, query: string): HeadingOption[] | null {
    try {
      const path = this.noteFor(noteText);
      if (path === null || this.deps.inScope(path) !== true) return null;
      const usable = this.deps.headingsOf(path).filter((h) => h.text !== '' && !NOT_IN_A_LINK.test(h.text));
      let chosen: { text: string; level: number }[] = usable;
      if (query.trim() !== '') {
        const match = this.deps.prepareFuzzy(query);
        const scored: { score: number; item: { text: string; level: number }; at: number }[] = [];
        usable.forEach((h, at) => {
          const hit = match(h.text);
          if (hit) scored.push({ score: hit.score, item: h, at });
        });
        scored.sort((a, b) => b.score - a.score || a.at - b.at);
        chosen = scored.map((s) => s.item);
      }
      return chosen.slice(0, HEADING_LIMIT).map((h) => {
        const id = this.deps.identity(path, h.text);
        return { heading: h.text, level: h.level, link: id.link, label: id.label };
      });
    } catch {
      return null;
    }
  }

  /** The text a pick writes: the canonical labeled link (R1). */
  insertText(option: Pick<NoteOption | HeadingOption, 'link' | 'label'>): string {
    return `[[${option.link}|${option.label}]]`;
  }

  /** The text a `#` accept writes: the note's link target and the `#`, `[[Folder/Note#`. */
  hashText(option: Pick<NoteOption, 'link'>): string {
    return `[[${option.link}#`;
  }

  /**
   * The note a `#` accepts for the typed `note` text: the shown row when it was
   * built for the same text, else the first ranked note; null when none (the `#`
   * is typed as text).
   */
  hashChoice(note: string, shown: { query: string; option: NoteOption } | null): NoteOption | null {
    if (shown && shown.query === note) return shown.option;
    return this.notes(note)[0] ?? null;
  }

  /** The note a link text names, as the tools resolve it: an exact path first, then Obsidian's pick. */
  private noteFor(noteText: string): string | null {
    const text = noteText.trim();
    if (text === '') return null;
    const exact = this.deps.pathsIgnoringCase(text);
    if (exact.length === 1) return exact[0];
    const resolved = this.deps.resolveLink(text);
    return resolved && isNotePath(resolved.path) ? resolved.path : null;
  }

  private entries(): Entry[] {
    if (this.cache) return this.cache;
    try {
      const list: Entry[] = [];
      for (const path of this.deps.notes()) {
        const text = path.replace(/\.md$/i, '');
        if (NOT_IN_A_LINK.test(text) || this.deps.inScope(path) !== true) continue;
        const { link, label } = this.deps.identity(path);
        const slash = text.lastIndexOf('/');
        const name = text.slice(slash + 1);
        list.push({ path, link, label, folder: slash === -1 ? '' : text.slice(0, slash), text, name, lowerName: name.toLowerCase() });
      }
      this.cache = list;
    } catch (error) {
      // Nothing is offered until the next invalidate(); one warn per failure (log points).
      this.cache = [];
      this.deps.log.warn('Could not list notes for the note picker', { error });
    }
    return this.cache;
  }
}

const comparePath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
