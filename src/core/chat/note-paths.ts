// Vault paths of notes in the agent's text as note links (note-link-replies,
// design.md Decisions 2 to 7, ADR 0033). A pure scanner: it rewrites a reply's
// Markdown before rendering (and for Copy and Insert), or splits plain text
// (reasoning, todo items) into text and note segments. Whether a path names a
// note is decided by the UI's lookup; nothing here touches Obsidian.
//
// Two passes. The block pass walks the lines with the fence rule of
// markdown-blocks and leaves fenced code, `$$` math, HTML blocks and indented
// code whole. The inline pass, per remaining block, uses `findWikilinks` for
// code spans and wikilinks, masks Markdown links, tags, inline math, URLs and
// half-written `[[` or backticks, and scans what is left for paths.

import type { NoteIdentity } from '../notes/note-identity';
import { findWikilinks, type Segment } from './note-links';
import { FENCE, closesFence } from './transcript/markdown-blocks';

/** What the converter asks about notes; the UI implements it from NoteResolver. A core port, no Obsidian types. */
export interface NoteLookup {
  /**
   * The note a written path names (relative or absolute inside the vault, with or without `.md`): the existing note's
   * vault path (exact, else the one note that matches without case); for a `.md` path inside the vault with no note
   * (not even one ignoring case), that path with `exists: false`; else null (not a note path, outside the vault,
   * or two or more notes match without case).
   */
  notePath(written: string): { path: string; exists: boolean } | null;
  /** The vault path (`.md`) of the existing note a link text resolves to from the vault root (`#…` ignored), else null. */
  resolveLink(linktext: string): string | null;
  identity(path: string, subpath?: string): NoteIdentity;
}

export interface LinkedText {
  markdown: string;
  /** Paths shown as links (existing and missing notes). */
  converted: number;
  /** Links given their label: unlabelled wikilinks and Markdown links labelled with their own path. */
  labelled: number;
}

export type PlainSegment =
  | { kind: 'text'; text: string }
  | { kind: 'note'; path: string; exists: boolean; identity: NoteIdentity };

export interface LinkOptions {
  /** The text is a streaming open block: a path that may still grow at the very end is left alone (Decision 6). */
  open?: boolean;
}

/** The note a piece of text became. */
interface Edit {
  start: number;
  end: number;
  path: string;
  exists: boolean;
  identity: NoteIdentity;
  /** A label of the text's own (plain mode shows it instead of the shortest label). */
  label?: string;
  kind: 'path' | 'wikilink' | 'mdlink';
  inTable: boolean;
}

interface Block {
  start: number;
  end: number;
  table: boolean;
}

const MAX_START = 255;
const WS = /\s/;
const START_CHARS = '([{"\'“‘«*_>';
const TOKEN_OPEN = '([{"\'“‘«*_';
const MISSING_OPEN = '([{"\'“‘«*';
const END_CHARS = ')]}>"\'”’»*_,;:!?';
const HTML_BLOCK = /^ {0,3}<(?:!--|\/?[A-Za-z][\w-]*(?:[\s>/]|$))/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const INDENTED = /^(?: {4}|\t)/;

// ── Block pass ──────────────────────────────────────────────────────────────

/** The blocks of prose in `text`; fenced code, math, HTML and indented code are not among them. */
function proseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split('\n');
  const offsets: number[] = [];
  let at = 0;
  for (const line of lines) {
    offsets.push(at);
    at += line.length + 1;
  }
  let first = -1;
  let last = -1;
  let fence: string | undefined;
  let math = false;
  let previousIsList = false;

  const flush = (): void => {
    if (first < 0) return;
    const block = lines.slice(first, last + 1);
    const firstLine = block[0];
    const startsList = LIST_ITEM.test(firstLine);
    const raw = HTML_BLOCK.test(firstLine) || (block.every((l) => INDENTED.test(l)) && !previousIsList);
    previousIsList = startsList;
    if (!raw) {
      const table = block.length >= 2 && block[0].includes('|') && TABLE_DELIMITER.test(block[1]);
      blocks.push({ start: offsets[first], end: offsets[last] + lines[last].length, table });
    }
    first = -1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (closesFence(line, fence)) fence = undefined;
      continue;
    }
    if (math) {
      if (line.includes('$$')) math = false;
      continue;
    }
    const open = FENCE.exec(line);
    if (open) {
      flush();
      previousIsList = false;
      fence = open[1];
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('$$')) {
      flush();
      previousIsList = false;
      math = !trimmed.slice(2).includes('$$');
      continue;
    }
    if (trimmed === '') {
      flush();
      continue;
    }
    if (first < 0) first = i;
    last = i;
  }
  flush();
  return blocks;
}

// ── Inline pass ─────────────────────────────────────────────────────────────

interface Range {
  start: number;
  end: number;
  /** A Markdown link (not an image): the label and target ranges, when it has a target. */
  link?: { labelStart: number; labelEnd: number; targetStart: number; targetEnd: number };
}

/** Markdown links, images and reference links in `m` (code spans and wikilinks already blanked). */
function markdownLinks(m: string): Range[] {
  const out: Range[] = [];
  let i = 0;
  while (i < m.length) {
    const c = m[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c !== '[') {
      i++;
      continue;
    }
    const labelEnd = closing(m, i, '[', ']');
    if (labelEnd < 0) {
      i++;
      continue;
    }
    const image = i > 0 && m[i - 1] === '!';
    const start = image ? i - 1 : i;
    if (m[labelEnd + 1] === '(') {
      const end = closingParen(m, labelEnd + 1);
      if (end < 0) {
        i++;
        continue;
      }
      out.push({
        start,
        end: end + 1,
        ...(image ? {} : { link: { labelStart: i + 1, labelEnd, targetStart: labelEnd + 2, targetEnd: end } }),
      });
      i = end + 1;
    } else if (m[labelEnd + 1] === '[') {
      const end = closing(m, labelEnd + 1, '[', ']');
      if (end < 0) {
        i++;
        continue;
      }
      out.push({ start, end: end + 1 });
      i = end + 1;
    } else {
      i++;
    }
  }
  return out;
}

/** The index of the bracket that closes the one at `from` (nesting counted), or -1. */
function closing(m: string, from: number, open: string, close: string): number {
  let depth = 0;
  for (let j = from; j < m.length; j++) {
    const c = m[j];
    if (c === '\\') {
      j++;
      continue;
    }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return j;
  }
  return -1;
}

/** The `)` that closes the `(` at `from`; a `<…>` target may hold spaces and parentheses. */
function closingParen(m: string, from: number): number {
  if (m[from + 1] === '<') {
    const gt = m.indexOf('>', from + 2);
    if (gt >= 0 && !m.slice(from + 2, gt).includes('\n')) {
      let k = gt + 1;
      while (k < m.length && m[k] !== ')' && m[k] !== '\n') k++;
      return m[k] === ')' ? k : -1;
    }
  }
  return closing(m, from, '(', ')');
}

/** A bar that separates cells: only in a table block, and not an escaped `\|`. */
const isCellBar = (scan: Scan, p: number): boolean => scan.table && scan.s[p] === '|' && scan.s[p - 1] !== '\\';

const isStartBoundary = (scan: Scan, p: number, lineStart: number): boolean => {
  const { s } = scan;
  return !WS.test(s[p]) && (p === lineStart || WS.test(s[p - 1]) || START_CHARS.includes(s[p - 1]) || isCellBar(scan, p - 1));
};

interface Scan {
  s: string;
  base: number;
  table: boolean;
  lookup: NoteLookup;
  mode: 'markdown' | 'plain';
  /** The block is the last of an open text: what ends at `textEnd` may still grow. */
  open: boolean;
  textEnd: number;
  edits: Edit[];
}

function noteEdit(
  scan: Scan,
  start: number,
  end: number,
  path: string,
  exists: boolean,
  sub: string,
  kind: Edit['kind'],
  label?: string,
): Edit {
  return {
    start: scan.base + start,
    end: scan.base + end,
    path,
    exists,
    identity: scan.lookup.identity(path, sub || undefined),
    kind,
    inTable: scan.table,
    ...(label !== undefined ? { label } : {}),
  };
}

/** A heading or block subpath that fits in a link: no brackets or bars. */
const usableSub = (sub: string): boolean => sub.length > 1 && !/[[\]|\n]/.test(sub);

function scanBlock(scan: Scan): void {
  const { s } = scan;
  const n = s.length;
  const segments = findWikilinks(s);
  // `m`: the block with code spans and wikilinks blanked, to find what else must stay as it is.
  const starts: number[] = [];
  let m = '';
  let pos = 0;
  for (const seg of segments) {
    starts.push(pos);
    const raw = seg.kind === 'text' ? seg.text : seg.raw;
    m += seg.kind === 'text' ? raw : '\u0001'.repeat(raw.length);
    pos += raw.length;
  }

  const candidates: Range[] = markdownLinks(m);
  const pushAll = (re: RegExp): void => {
    for (const match of m.matchAll(re)) candidates.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
  };
  pushAll(/<\/?[A-Za-z][^<>\n]*>|<!--[\s\S]*?-->/g);
  pushAll(/\$(?!\s)[^$\n]*?(?<!\s)\$/g);
  pushAll(/\S*:\/\/\S*/g);
  pushAll(/(?<!\S)www\.\S*/g);
  // A `[[` left in `m` was never closed: not converted half-way.
  for (const match of m.matchAll(/\[\[/g)) {
    const at = match.index ?? 0;
    const eol = m.indexOf('\n', at);
    candidates.push({ start: at, end: eol < 0 ? n : eol });
  }
  // An unclosed backtick run in an open block: the rest of the block may become a code span.
  if (scan.open && scan.base + n === scan.textEnd) {
    const tick = m.indexOf('`');
    if (tick >= 0) candidates.push({ start: tick, end: n });
  }
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  const masked = new Uint8Array(n);
  const accepted: Range[] = [];
  let reach = 0;
  for (const range of candidates) {
    if (range.start < reach) continue;
    accepted.push(range);
    masked.fill(1, range.start, range.end);
    reach = range.end;
  }

  // Markdown links labelled with their own path (R4).
  for (const range of accepted) if (range.link) markdownLinkEdit(scan, range.start, range.end, range.link);

  segments.forEach((seg, k) => {
    const at = starts[k];
    if (masked[at]) return;
    if (seg.kind === 'link') wikilinkEdit(scan, seg, at);
    else if (seg.kind === 'code') codeEdit(scan, seg, at);
  });

  // Prose paths: runs of unmasked text on one line.
  const allowed = new Uint8Array(n);
  segments.forEach((seg, k) => {
    if (seg.kind === 'text') allowed.fill(1, starts[k], starts[k] + seg.text.length);
  });
  for (let i = 0; i < n; i++) if (masked[i]) allowed[i] = 0;
  let i = 0;
  while (i < n) {
    if (!allowed[i] || s[i] === '\n') {
      i++;
      continue;
    }
    let j = i;
    while (j < n && allowed[j] && s[j] !== '\n') j++;
    scanRun(scan, i, j);
    i = j;
  }
}

function wikilinkEdit(scan: Scan, seg: Extract<Segment, { kind: 'link' }>, at: number): void {
  if (seg.embed) return;
  const hasLabel = seg.raw.includes('|');
  if (hasLabel && scan.mode === 'markdown') return;
  const path = scan.lookup.resolveLink(seg.linktext);
  if (!path) return;
  const hash = seg.linktext.indexOf('#');
  const sub = hash >= 0 ? seg.linktext.slice(hash).trim() : '';
  const alias = hasLabel ? seg.display : undefined;
  scan.edits.push(noteEdit(scan, at, at + seg.raw.length, path, true, usableSub(sub) ? sub : '', 'wikilink', alias));
}

function codeEdit(scan: Scan, seg: Extract<Segment, { kind: 'code' }>, at: number): void {
  const ticks = /^`+/.exec(seg.raw)?.[0].length ?? 0;
  const content = seg.raw.slice(ticks, seg.raw.length - ticks).trim();
  if (!content || content.includes('\n') || content.includes('://')) return;
  const hash = content.indexOf('#');
  const written = hash >= 0 ? content.slice(0, hash) : content;
  const sub = hash >= 0 ? content.slice(hash) : '';
  if (!written || (sub && !usableSub(sub))) return;
  const named = /\.md$/i.test(written);
  // A bare name is not a path; a missing note only when `.md` says where the path ends.
  if (!named && !/[\\/]/.test(written)) return;
  const note = scan.lookup.notePath(written);
  if (!note || (!note.exists && !named)) return;
  // `cat Projects/Plan.md` is a command, not a path to a missing note: its first word has no folder.
  if (!note.exists && /\s/.test(written) && !/[\\/]/.test(written.split(/\s/)[0])) return;
  scan.edits.push(noteEdit(scan, at, at + seg.raw.length, note.path, note.exists, sub, 'path'));
}

function markdownLinkEdit(scan: Scan, start: number, end: number, link: NonNullable<Range['link']>): void {
  const { s, lookup } = scan;
  let target = s.slice(link.targetStart, link.targetEnd).trim();
  if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1);
  else if (/\s/.test(target)) return;
  try {
    target = decodeURIComponent(target);
  } catch {
    return;
  }
  let label = s.slice(link.labelStart, link.labelEnd).trim();
  const ticked = /^(`+)([^`][\s\S]*?)\1$/.exec(label);
  if (ticked) label = ticked[2].trim();
  if (!label || !target) return;
  const [targetPath, targetSub] = splitSub(target);
  const [labelPath, labelSub] = splitSub(label);
  if (!targetPath || targetSub !== labelSub || (labelSub && !usableSub(labelSub))) return;
  const note = lookup.notePath(targetPath);
  if (!note || !note.exists) return;
  const labelled = lookup.notePath(labelPath);
  if (!labelled || !labelled.exists || labelled.path !== note.path) return;
  scan.edits.push(noteEdit(scan, start, end, note.path, true, targetSub, 'mdlink'));
}

function splitSub(text: string): [string, string] {
  const hash = text.indexOf('#');
  return hash < 0 ? [text, ''] : [text.slice(0, hash), text.slice(hash)];
}

/** Where a prose path ends after `.md` at `at`: the end of the match and its subpath, or null when it does not end. */
function pathEnd(scan: Scan, from: number, to: number, at: number): { end: number; sub: string } | null {
  const { s } = scan;
  const textEnd = scan.textEnd - scan.base;
  const end = at + 3;
  if (end >= to) return scan.open && end === textEnd ? null : { end, sub: '' };
  const c = s[end];
  if (WS.test(c) || END_CHARS.includes(c) || isCellBar(scan, end)) return { end, sub: '' };
  if (c === '.') {
    if (end + 1 >= to) return scan.open && to === textEnd ? null : { end, sub: '' };
    return WS.test(s[end + 1]) ? { end, sub: '' } : null;
  }
  if (c !== '#') return null;
  let j = end + 1;
  while (j < to && !WS.test(s[j]) && !isCellBar(scan, j)) j++;
  const reachedEnd = j === to && to === textEnd;
  while (j > end + 1 && (END_CHARS.includes(s[j - 1]) || s[j - 1] === '.')) j--;
  const sub = s.slice(end, j);
  if (scan.open && reachedEnd) return null;
  return usableSub(sub) ? { end: j, sub } : { end, sub: '' };
}

/** The whitespace-delimited word before `p` on its line, or ''. */
function previousWord(s: string, p: number, lineStart: number): string {
  let end = p;
  while (end > lineStart && WS.test(s[end - 1])) end--;
  let start = end;
  while (start > lineStart && !WS.test(s[start - 1])) start--;
  return s.slice(start, end);
}

const taken = (edits: Edit[], base: number, start: number, end: number): boolean =>
  edits.some((e) => start + base < e.end && end + base > e.start);

/** The prose paths of one line's run of plain text, `s.slice(from, to)`. */
function scanRun(scan: Scan, from: number, to: number): void {
  const { s, lookup, base } = scan;
  const textEnd = scan.textEnd - base;
  const lineStart = s.lastIndexOf('\n', from - 1) + 1;
  let consumed = from;

  for (const match of s.slice(from, to).matchAll(/\.md/gi)) {
    const at = from + (match.index ?? 0);
    if (at < consumed) continue;
    const ending = pathEnd(scan, from, to, at);
    if (!ending) continue;
    let found = false;
    // The longest start that names an existing note.
    for (let p = Math.max(consumed, from, at + 3 - MAX_START); p < at && !found; p++) {
      if (!isStartBoundary(scan, p, lineStart)) continue;
      const note = lookup.notePath(s.slice(p, at + 3));
      if (note?.exists) {
        scan.edits.push(noteEdit(scan, p, ending.end, note.path, true, ending.sub, 'path'));
        consumed = ending.end;
        found = true;
      }
    }
    if (found) continue;
    // Else the token that ends here, a missing note when the path is unambiguous.
    let p = at;
    while (p > Math.max(consumed, from) && !WS.test(s[p - 1]) && !MISSING_OPEN.includes(s[p - 1]) && !isCellBar(scan, p - 1)) p--;
    if (p === at || !isStartBoundary(scan, p, lineStart) || s[p] === '~') continue;
    // An escaped bar left in the token is no part of a note's name.
    if (scan.table && s.slice(p, at).includes('|')) continue;
    // A name without a folder after a word with one may be the tail of a path with spaces: that stays.
    if (!/[\\/]/.test(s.slice(p, at)) && /[\\/]/.test(previousWord(s, p, lineStart))) continue;
    const note = lookup.notePath(s.slice(p, at + 3));
    if (note && !note.exists) {
      scan.edits.push(noteEdit(scan, p, ending.end, note.path, false, ending.sub, 'path'));
      consumed = ending.end;
    }
  }

  // Tokens without `.md` that are exactly an existing note's path.
  for (const match of s.slice(from, to).matchAll(scan.table ? /(?:\\\||[^\s|])+/g : /\S+/g)) {
    let ts = from + (match.index ?? 0);
    let te = ts + match[0].length;
    const touchesEnd = scan.open && te === textEnd;
    while (ts < te && TOKEN_OPEN.includes(s[ts])) ts++;
    while (te > ts && (END_CHARS.includes(s[te - 1]) || s[te - 1] === '.')) te--;
    const token = s.slice(ts, te);
    if (touchesEnd || !/[\\/]/.test(token) || /\.md/i.test(token) || taken(scan.edits, base, ts, te)) continue;
    const [written, sub] = splitSub(token);
    if (!/[^\\/]/.test(written) || (sub && !usableSub(sub))) continue;
    const note = lookup.notePath(written);
    if (note?.exists) scan.edits.push(noteEdit(scan, ts, te, note.path, true, sub, 'path'));
  }
}

// ── Entry points ────────────────────────────────────────────────────────────

function collect(text: string, lookup: NoteLookup, mode: Scan['mode'], open: boolean): Edit[] {
  const edits: Edit[] = [];
  for (const block of proseBlocks(text)) {
    scanBlock({
      s: text.slice(block.start, block.end),
      base: block.start,
      table: block.table,
      lookup,
      mode,
      open,
      textEnd: text.length,
      edits,
    });
  }
  return edits.sort((a, b) => a.start - b.start);
}

/**
 * Rewrites Markdown for display and for Copy and Insert: a path of an existing note, a missing note where the
 * path is unambiguous, an unlabelled link to a note and a Markdown link labelled with its own path become
 * `[[<full path>|<shortest label>]]`. Fenced code, URLs, HTML, math, embeds and bare names stay as written.
 * Pure; throws only when the lookup does.
 */
export function linkNotePaths(markdown: string, lookup: NoteLookup, options: LinkOptions = {}): LinkedText {
  const edits = collect(markdown, lookup, 'markdown', options.open === true);
  let out = '';
  let at = 0;
  let converted = 0;
  let labelled = 0;
  for (const edit of edits) {
    if (edit.kind === 'path') converted++;
    else labelled++;
    const bar = edit.inTable ? '\\|' : '|';
    out += `${markdown.slice(at, edit.start)}[[${edit.identity.link}${bar}${edit.identity.label}]]`;
    at = edit.end;
  }
  return { markdown: out + markdown.slice(at), converted, labelled };
}

/**
 * The same scan for plain text (reasoning, todo items): text, and a note for each path or link. Text keeps its
 * characters as written; a converted code span loses its backticks; a link with a label of its own shows it.
 */
export function notePathSegments(text: string, lookup: NoteLookup, options: LinkOptions = {}): PlainSegment[] {
  const out: PlainSegment[] = [];
  let at = 0;
  for (const edit of collect(text, lookup, 'plain', options.open === true)) {
    if (edit.start > at) out.push({ kind: 'text', text: text.slice(at, edit.start) });
    const identity = edit.label === undefined ? edit.identity : { link: edit.identity.link, label: edit.label };
    out.push({ kind: 'note', path: edit.path, exists: edit.exists, identity });
    at = edit.end;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}
