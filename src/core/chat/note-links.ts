// Wikilinks in plain text and tool paths (note-links, design.md Decisions 4
// and 6): splits the user's plain text into text, wikilink and code-span
// segments, and lists the vault paths a tool path may name. Pure: whether a
// target exists is decided by the UI's resolver.

/** What kind of note link was opened (logged at debug). */
export type NoteLinkKind = 'wikilink' | 'embed' | 'tool-path' | 'note-path';

export type Segment =
  | { kind: 'text'; text: string }
  /** A wikilink or embed; `linktext` as written (with `#…`), `display` as Obsidian shows it. */
  | { kind: 'link'; embed: boolean; linktext: string; display: string; raw: string }
  /** A backtick span, never a link; `raw` with its backticks. */
  | { kind: 'code'; raw: string };

const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

/** Whether an href leaves the vault: it has a scheme (two letters or more, so not a drive letter) or `://`. */
export function isExternalHref(href: string): boolean {
  return SCHEME.test(href) || href.includes('://');
}

const WIKILINK = /(!?)\[\[([^[\]|\n]+?)(?:\|([^[\]\n]*))?\]\]/g;

/** Obsidian's display of a link text: each `#` as ` > ` (`Note > Heading`), a leading one dropped. */
function displayOf(linktext: string): string {
  return linktext.split('#').filter((part, i) => i > 0 || part !== '').join(' > ');
}

function pushText(out: Segment[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.kind === 'text') last.text += text;
  else out.push({ kind: 'text', text });
}

/** Wikilinks and embeds in text without code spans. */
function wikilinks(text: string, out: Segment[]): void {
  let at = 0;
  for (const m of text.matchAll(WIKILINK)) {
    const linktext = m[2].trim();
    if (!linktext) continue;
    const start = m.index ?? 0;
    const raw = m[0];
    const alias = m[3]?.trim() ? m[3] : undefined;
    pushText(out, text.slice(at, start));
    out.push({ kind: 'link', embed: m[1] === '!', linktext, display: alias ?? displayOf(linktext), raw });
    at = start + raw.length;
  }
  pushText(out, text.slice(at));
}

/**
 * Splits plain text into segments. Backtick spans (CommonMark: a run of N
 * backticks up to the next run of exactly N) are code; an unclosed run is
 * text. Outside them, wikilinks and embeds are links. Everything else,
 * Markdown link syntax included, is text. The segments' raw text joins back
 * to the input.
 */
export function findWikilinks(text: string): Segment[] {
  const out: Segment[] = [];
  let plainStart = 0;
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      i++;
      continue;
    }
    let n = 0;
    while (text[i + n] === '`') n++;
    const close = closingRun(text, i + n, n);
    if (close < 0) {
      i += n;
      continue;
    }
    wikilinks(text.slice(plainStart, i), out);
    out.push({ kind: 'code', raw: text.slice(i, close + n) });
    i = close + n;
    plainStart = i;
  }
  wikilinks(text.slice(plainStart), out);
  return out;
}

/** A link of the chat input (note-link-input-pills, Decisions 3 and 7): its offsets in the text, link text and label. */
export interface InputNoteLink {
  from: number;
  to: number;
  linktext: string;
  label: string;
}

/**
 * What a link reads in the chat input (Decision 3): the text after `|`; else the note's name without its folder
 * and `.md`, plus ` > Heading` for each `#` part.
 */
export function inputLabel(linktext: string, alias?: string): string {
  const aliased = alias?.trim();
  if (aliased) return aliased;
  const [page, ...headings] = linktext.split('#');
  const name = page.slice(page.lastIndexOf('/') + 1).replace(/\.md$/i, '');
  return [name, ...headings].filter((part, i) => i > 0 || part !== '').join(' > ');
}

/**
 * The complete wikilinks of the chat input's text, with their offsets (Decision 7). Embeds and links in code
 * spans are left out (`findWikilinks`); so is a link with a cut strictly inside it (Decision 8): the caret or a
 * selection end is there, so it is still being typed.
 */
export function inputNoteLinks(text: string, cuts: readonly number[] = []): InputNoteLink[] {
  const out: InputNoteLink[] = [];
  let at = 0;
  for (const seg of findWikilinks(text)) {
    const raw = seg.kind === 'text' ? seg.text : seg.raw;
    const from = at;
    at += raw.length;
    if (seg.kind !== 'link' || seg.embed) continue;
    if (cuts.some((cut) => cut > from && cut < at)) continue;
    const bar = raw.indexOf('|');
    const alias = bar < 0 ? undefined : raw.slice(bar + 1, -2);
    out.push({ from, to: at, linktext: seg.linktext, label: inputLabel(seg.linktext, alias) });
  }
  return out;
}

/** The index of the next run of exactly `n` backticks from `from`, or -1. */
function closingRun(text: string, from: number, n: number): number {
  let j = from;
  while (j < text.length) {
    if (text[j] !== '`') {
      j++;
      continue;
    }
    let run = 0;
    while (text[j + run] === '`') run++;
    if (run === n) return j;
    j += run;
  }
  return -1;
}

function isAbsolute(path: string): boolean {
  return /^[\\/]/.test(path) || /^[a-z]:/i.test(path);
}

/** Obsidian's normalizePath, plus `.` segments dropped; null when a `..` segment would leave the vault. */
function normalize(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.replace(/\u00A0|\u202F/g, ' ').normalize('NFC').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null;
    parts.push(part);
  }
  return parts.join('/');
}

/**
 * The vault paths a tool path may name, in the order to try (Decision 6). An
 * absolute path must lie inside `basePath` (on Windows without regard to
 * case); else, and without a base path, there are none. Separators become
 * `/`; a path without an extension also gets `.md`.
 */
export function vaultPathCandidates(path: string, basePath: string | null, platform: 'win32' | 'other'): string[] {
  let p = path.trim().replace(/\\/g, '/');
  if (!p) return [];
  if (isAbsolute(path.trim())) {
    if (!basePath) return [];
    const base = basePath.replace(/\\/g, '/').replace(/\/+$/, '');
    const same = platform === 'win32'
      ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
      : (a: string, b: string) => a === b;
    if (p.length <= base.length || !same(p.slice(0, base.length), base) || p[base.length] !== '/') return [];
    p = p.slice(base.length + 1);
  }
  const normalized = normalize(p);
  if (!normalized) return [];
  const last = normalized.slice(normalized.lastIndexOf('/') + 1);
  return last.includes('.') ? [normalized] : [normalized, `${normalized}.md`];
}
