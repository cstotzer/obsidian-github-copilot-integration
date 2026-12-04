// vault_read_note and vault_list_folder (vault-tools; design.md of
// vault-read-tools, Decisions 5, 6 and 9). Both run inside the scope, never
// throw, and log without note text.

import type { PluginTool, PluginToolResult } from '../ports/copilot-runtime';
import { argsObject, checkScoped, failed, scopeOf, type VaultToolContext } from './context';
import { ambiguityClause, resolveNoteArg } from './note-ref';
import { folderNotFound, headingNotFound, invalidArguments, isAFolder, isANote, linkIsBlock, noteNotFound, readFailed } from './results';
import { checkPath, type ScopeContext } from './scope';

export const READ_NOTE = 'vault_read_note';
export const LIST_FOLDER = 'vault_list_folder';

/** At most this many characters of note text per read, cut at a line end. */
export const READ_MAX_CHARS = 40_000;
/** At most this many entries per listing. */
export const LIST_MAX_ENTRIES = 500;

const READ_NOTE_DESCRIPTION =
  'Read a Markdown note from the user\'s Obsidian vault. Give the note as its vault path, e.g. `Projects/Plan.md`, '
  + 'or as a link, e.g. `[[Plan]]` or `[[Plan#Goals]]` to read only that section. '
  + 'Give start_line and end_line (1-based, inclusive) to read only some lines. '
  + 'Long notes come in parts; the header line says how many lines the note has and from which line to read on.';

const LIST_FOLDER_DESCRIPTION =
  'List the subfolders and Markdown notes of a folder in the user\'s Obsidian vault: folders as full vault paths ending in `/`, notes as path and link. '
  + 'Use `\'\'` or leave out the path for the vault root.';

const isLineNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1;

/** A note's lines, counted on `\n`; a final line break ends the last line, and an empty note has none. */
function linesOf(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function readNoteTool(ctx: VaultToolContext): PluginTool {
  return {
    name: READ_NOTE,
    description: READ_NOTE_DESCRIPTION,
    access: 'read',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The note: its vault path, e.g. `Projects/Plan.md`, or a link, e.g. `[[Plan]]` or `[[Plan#Goals]]` for one section.' },
        start_line: { type: 'integer', minimum: 1, description: 'First line to read (1-based). Default: 1.' },
        end_line: { type: 'integer', minimum: 1, description: 'Last line to read (inclusive). Default: the last line.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    handler: (args) => readNote(ctx, args),
  };
}

async function readNote(ctx: VaultToolContext, rawArgs: unknown): Promise<PluginToolResult> {
  const started = ctx.now();
  const args = argsObject(rawArgs);
  const resolved = resolveNoteArg(ctx, scopeOf(ctx), READ_NOTE, args.path);
  if (!resolved.ok) return resolved.result;
  const { path, link } = resolved;

  const { start_line: startArg, end_line: endArg } = args;
  if (startArg !== undefined && !isLineNumber(startArg)) return failed(ctx, READ_NOTE, invalidArguments('start_line must be a whole number of 1 or more.'));
  if (endArg !== undefined && !isLineNumber(endArg)) return failed(ctx, READ_NOTE, invalidArguments('end_line must be a whole number of 1 or more.'));
  if (isLineNumber(startArg) && isLineNumber(endArg) && endArg < startArg) {
    return failed(ctx, READ_NOTE, invalidArguments(`end_line (${endArg}) is before start_line (${startArg}).`));
  }

  const stat = ctx.port.stat(path);
  if (stat?.type === 'folder') return failed(ctx, READ_NOTE, isAFolder(path));
  if (stat?.type !== 'note') return failed(ctx, READ_NOTE, noteNotFound(path));

  // A heading link reads one section; a block link is refused (design.md Decision 5).
  const subpath = link?.subpath ?? null;
  if (subpath?.type === 'block') return failed(ctx, READ_NOTE, linkIsBlock(link!.name));
  let section: { startLine: number; endLine: number | null } | null = null;
  if (subpath?.type === 'heading') {
    section = ctx.port.headingSection(path, subpath.text);
    if (!section) return failed(ctx, READ_NOTE, headingNotFound(path, link!.written, ctx.port.headingsOf(path)));
  }

  let text: string;
  try {
    text = await ctx.port.readNote(path);
  } catch (error) {
    ctx.log.error(`Reading ${path} failed`, error);
    return readFailed(path);
  }

  const lines = linesOf(text);
  const total = lines.length;
  const linkText = ctx.port.linkTextOf(path);
  const name = subpath?.type === 'heading' ? `[[${linkText}#${subpath.text}]]` : `[[${linkText}]]`;
  const clause = ambiguityClause(link);
  const tail = clause === '' ? '' : ` · ${clause}`;
  if (total === 0) {
    ctx.log.debug(`${READ_NOTE} ${path}: empty, ${ctx.now() - started} ms`);
    return { ok: true, text: `${path} · ${name} · empty note (0 lines)${tail}` };
  }

  // The range to read: the whole note, or the section; start_line and end_line narrow it.
  const rangeFirst = section ? section.startLine : 1;
  const rangeLast = Math.min(section?.endLine ?? total, total);
  if (section) {
    const problem = sectionProblem(startArg, endArg, rangeFirst, rangeLast);
    if (problem) return failed(ctx, READ_NOTE, invalidArguments(problem));
  }
  const first = isLineNumber(startArg) ? startArg : rangeFirst;
  if (first > total) {
    return failed(ctx, READ_NOTE, invalidArguments(`start_line (${first}) is past the end of the note, which has ${total} lines.`));
  }
  const last = Math.min(isLineNumber(endArg) ? endArg : rangeLast, rangeLast);

  // Whole lines up to the cap; a first line longer than the cap is cut inside the line.
  const parts: string[] = [];
  let size = 0;
  let shownLast = first - 1;
  let lineCut = false;
  for (let n = first; n <= last; n++) {
    const line = lines[n - 1];
    const added = (parts.length > 0 ? 1 : 0) + line.length;
    if (size + added > READ_MAX_CHARS) {
      if (parts.length === 0) {
        parts.push(line.slice(0, READ_MAX_CHARS));
        size = READ_MAX_CHARS;
        shownLast = n;
        lineCut = true;
      }
      break;
    }
    parts.push(line);
    size += added;
    shownLast = n;
  }
  const cut = shownLast < last;
  const kind = section ? 'section lines' : 'lines';
  let header = `${path} · ${name} · ${kind} ${first}–${shownLast} of ${total}`;
  if (lineCut) header += ` · line ${shownLast} is longer than ${READ_MAX_CHARS} characters and was cut`;
  if (cut) header += ` · cut: read on with start_line ${shownLast + 1}`;
  header += tail;

  ctx.log.debug(`${READ_NOTE} ${path}: ${kind} ${first}–${shownLast} of ${total}, ${size} characters${cut || lineCut ? ', cut' : ''}, ${ctx.now() - started} ms`);
  return { ok: true, text: `${header}\n${parts.join('\n')}` };
}

/** start_line and end_line must lie inside the heading's section; the problem as a sentence, or null. */
function sectionProblem(startArg: unknown, endArg: unknown, first: number, last: number): string | null {
  const where = `the section, which runs from line ${first} to line ${last}`;
  if (isLineNumber(startArg)) {
    if (startArg < first) return `start_line (${startArg}) is before ${where}.`;
    if (startArg > last) return `start_line (${startArg}) is after ${where}.`;
  }
  if (isLineNumber(endArg)) {
    if (endArg < first) return `end_line (${endArg}) is before ${where}.`;
    if (endArg > last) return `end_line (${endArg}) is after ${where}.`;
  }
  return null;
}

export function listFolderTool(ctx: VaultToolContext): PluginTool {
  return {
    name: LIST_FOLDER,
    description: LIST_FOLDER_DESCRIPTION,
    access: 'read',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Vault path of the folder, e.g. `Projects`; `\'\'` for the vault root.' },
      },
      additionalProperties: false,
    },
    handler: (args) => listFolder(ctx, args),
  };
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const byName = (a: string, b: string) => nameOf(a).localeCompare(nameOf(b)) || (a < b ? -1 : a > b ? 1 : 0);

async function listFolder(ctx: VaultToolContext, rawArgs: unknown): Promise<PluginToolResult> {
  const started = ctx.now();
  const args = argsObject(rawArgs);
  const scope = scopeOf(ctx);
  const checked = checkScoped(ctx, scope, LIST_FOLDER, args.path ?? '', 'folder');
  if (!checked.ok) return checked.result;
  const path = checked.path;
  const shown = path === '' ? '/' : path;

  const listing = ctx.port.listFolder(path);
  if (!listing) {
    return failed(ctx, LIST_FOLDER, ctx.port.stat(path)?.type === 'note' ? isANote(path) : folderNotFound(shown));
  }
  // Each child passes the scope on its own: no config folder or .trash, and in a
  // pass-through folder only the folders on the way to an allowed one and no notes.
  const inScope = (child: string, kind: 'note' | 'folder') => checkScopedQuiet(scope, child, kind);
  const folders = listing.folders.filter((f) => inScope(f, 'folder')).sort(byName);
  const notes = listing.notes.filter((n) => inScope(n, 'note')).sort(byName);

  const entries = [...folders.map((f) => `${f}/`), ...notes.map((n) => `${n} · [[${ctx.port.linkTextOf(n)}]]`)];
  const kept = entries.slice(0, LIST_MAX_ENTRIES);
  const cut = entries.length > kept.length;
  const lines = [`${path}/`, ...(kept.length > 0 ? kept : ['(empty)'])];
  if (cut) lines.push(`… and ${entries.length - kept.length} more`);

  ctx.log.debug(`${LIST_FOLDER} ${shown}: ${folders.length} folders, ${notes.length} notes${cut ? ', cut' : ''}, ${ctx.now() - started} ms`);
  return { ok: true, text: lines.join('\n') };
}

/** A child entry's scope check, without a warn line (the model did not ask for it). */
function checkScopedQuiet(scope: ScopeContext, path: string, kind: 'note' | 'folder'): boolean {
  return checkPath(path, kind, scope).ok;
}
