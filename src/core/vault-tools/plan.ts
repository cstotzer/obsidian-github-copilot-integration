// Planning a vault write before its approval card (vault-tools; design.md of
// vault-write-tools, Decision 5, ADR 0022): the text before and after, from
// the arguments and the note read fresh. A plan that can't be made is a
// refusal: its feedback starts "Not a user decision: …", because it reaches
// the model as a rejection behind the CLI's "The user rejected this tool call".
// Logs sizes and paths only, never note text.

import { argsObject, checkScoped, refuseWriteWhenOff, scopeOf, type VaultToolContext } from './context';
import { placeNewNote, resolveNoteArg, type NewNotePlacement, type ResolvedLink } from './note-ref';
import { checkPath } from './scope';
import type { PluginToolResult } from '../ports/copilot-runtime';
import { isNotePath, noteLink } from '../notes/note-identity';
import { refusal, scopeRefused } from './results';

export const CREATE_NOTE = 'vault_create_note';
export const EDIT_NOTE = 'vault_edit_note';
export type WriteToolName = typeof CREATE_NOTE | typeof EDIT_NOTE;

export const OLD_TEXT_MAX_CHARS = 50_000;
export const NEW_TEXT_MAX_CHARS = 200_000;
export const CONTENT_MAX_CHARS = 200_000;
export const NOTE_MAX_CHARS = 1_000_000;

/** What the card shows and the handler writes: `before` is null for a new note. */
export interface PlannedWrite {
  tool: WriteToolName;
  path: string;
  before: string | null;
  after: string;
  /** Set when the note was given as a link: the link and the other notes its name fits (for the result's ambiguity clause). */
  link?: ResolvedLink;
  /** A created note only: what placed it (its path, its link's folder, or the folder for new notes), for the info line. */
  placement?: NewNotePlacement;
}

export type PlanResult =
  | { ok: true; plan: PlannedWrite }
  /** `feedback`: for the model, built with `refusal()`; `reason`: the log's short reason. */
  | { ok: false; feedback: string; reason: string };

const fmt = (n: number) => n.toLocaleString('en-US');

/** Lines of a text, counted on `\n`; a final line break ends the last line. */
function lines(text: string): string[] {
  if (text === '') return [];
  const all = text.split('\n');
  if (all[all.length - 1] === '') all.pop();
  return all;
}

/** The changed stretch in lines: what lies between the common first and last lines. A new note is all added. */
export function lineCounts(before: string | null, after: string): { removed: number; added: number } {
  const a = before === null ? [] : lines(before);
  const b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { removed: a.length - start - end, added: b.length - start - end };
}

/** Occurrences of `needle` in `text`, overlaps included; stops counting at 2 beyond the first. */
function occurrences(text: string, needle: string): { count: number; first: number } {
  let count = 0;
  let first = -1;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1)) {
    if (count === 0) first = i;
    count++;
  }
  return { count, first };
}

/** A refusal the shared helpers built (`refuseWriteWhenOff`, `checkScoped`; already logged) as a plan's refusal. */
function fromToolFailure(result: PluginToolResult): PlanResult {
  return result.ok ? { ok: false, feedback: refusal('the call could not be checked'), reason: 'invalid arguments' } : { ok: false, feedback: result.forModel, reason: result.reason };
}

function refuse(ctx: VaultToolContext, tool: WriteToolName, path: string, reason: string, text: string): PlanResult {
  ctx.log.warn(`Write refused (${reason}): ${tool} ${path}`);
  return { ok: false, feedback: refusal(text), reason };
}

function invalid(ctx: VaultToolContext, tool: WriteToolName, rawPath: unknown, problem: string): PlanResult {
  return refuse(ctx, tool, typeof rawPath === 'string' ? rawPath : '', 'invalid arguments', `the arguments are invalid: ${problem}`);
}

function planned(ctx: VaultToolContext, plan: PlannedWrite, started: number): PlanResult {
  const { removed, added } = lineCounts(plan.before, plan.after);
  ctx.log.debug(`Planned ${plan.tool} ${plan.path}: ${removed} lines removed, ${added} added, ${ctx.now() - started} ms`);
  return { ok: true, plan };
}

/** vault_edit_note: replace the one occurrence of `old_text` with `new_text`. Rejects only if reading the note throws. */
export async function planEdit(ctx: VaultToolContext, rawArgs: unknown): Promise<PlanResult> {
  const tool = EDIT_NOTE;
  const off = refuseWriteWhenOff(ctx, tool);
  if (off) return fromToolFailure(off);
  const started = ctx.now();
  const args = argsObject(rawArgs);
  const { old_text: oldArg, new_text: newArg } = args;

  if (typeof oldArg !== 'string' || oldArg === '') return invalid(ctx, tool, args.path, 'old_text must be a non-empty text copied from the note');
  if (oldArg.length > OLD_TEXT_MAX_CHARS) {
    return invalid(ctx, tool, args.path, `old_text has ${fmt(oldArg.length)} characters; at most ${fmt(OLD_TEXT_MAX_CHARS)} are allowed`);
  }
  if (typeof newArg !== 'string') return invalid(ctx, tool, args.path, 'new_text must be a text (empty to delete the passage)');
  if (newArg.length > NEW_TEXT_MAX_CHARS) {
    return invalid(ctx, tool, args.path, `new_text has ${fmt(newArg.length)} characters; at most ${fmt(NEW_TEXT_MAX_CHARS)} are allowed`);
  }
  if (oldArg === newArg) {
    return refuse(ctx, tool, typeof args.path === 'string' ? args.path : '', 'nothing to change', 'old_text and new_text are the same, so there is nothing to change');
  }

  // A path or a link; a link's heading or block is ignored: the passage is found in the whole note.
  const checked = resolveNoteArg(ctx, scopeOf(ctx), tool, args.path);
  if (!checked.ok) {
    if (checked.kind === 'not-found') {
      return refuse(ctx, tool, checked.logName, 'note missing',
        `no note found for ${checked.written}. Use vault_search_notes to find it, or vault_create_note for a new note`);
    }
    if (checked.kind === 'invalid') return invalid(ctx, tool, args.path, 'a link needs a note name, e.g. `[[Plan]]`');
    return fromToolFailure(checked.result);
  }
  const path = checked.path;
  const link = checked.link;

  const stat = ctx.port.stat(path);
  if (stat?.type === 'folder') return refuse(ctx, tool, path, 'is a folder', `\`${path}\` is a folder`);
  if (stat?.type !== 'note') {
    return refuse(ctx, tool, path, 'note missing',
      `no note exists at ${noteLink(path)}. Use vault_create_note for a new note, or vault_search_notes to find it`);
  }

  const before = await ctx.port.readFresh(path);
  let oldText = oldArg;
  let newText = newArg;
  let found = occurrences(before, oldText);
  // Windows line endings: the model writes `\n`, the note holds `\r\n`.
  if (found.count === 0 && before.includes('\r\n') && oldText.includes('\n') && !oldText.includes('\r')) {
    oldText = oldText.replace(/\n/g, '\r\n');
    newText = newText.replace(/\r?\n/g, '\r\n');
    found = occurrences(before, oldText);
  }
  if (found.count === 0) {
    return refuse(ctx, tool, path, 'old text not found',
      `old_text was not found in ${noteLink(path)}. Read the note again and copy the passage exactly, including spaces and line breaks`);
  }
  if (found.count > 1) {
    return refuse(ctx, tool, path, `old text found ${found.count} times`,
      `old_text occurs ${found.count} times in ${noteLink(path)}. Include more of the surrounding text so it occurs once`);
  }
  const after = before.slice(0, found.first) + newText + before.slice(found.first + oldText.length);
  if (after.length > NOTE_MAX_CHARS) {
    return refuse(ctx, tool, path, 'too large', `the note would be larger than ${fmt(NOTE_MAX_CHARS)} characters`);
  }
  return planned(ctx, link ? { tool, path, before, after, link } : { tool, path, before, after }, started);
}

/** The refusal of a created note's final path by the scope; for a link without a folder, "Allowed folders" adds where such notes go. */
function createScopeRefusal(ctx: VaultToolContext, scope: ReturnType<typeof scopeOf>, placed: { raw: string; placement: NewNotePlacement; logName?: string }): PlanResult | { path: string } {
  const tool = CREATE_NOTE;
  const checked = checkPath(placed.raw, 'note', scope);
  if (checked.ok) return { path: checked.path };
  // The link and the path it became, as for a refused edit link (design.md Decision 8: the line names the path).
  ctx.log.warn(`Path refused (${checked.rule}): ${tool} ${placed.logName ? `${placed.logName} → ${placed.raw}` : placed.raw}`);
  const folders = scope.allowed.folders;
  if (checked.rule === 'allowed' && placed.placement === 'new-note location' && folders.length > 0 && placed.logName) {
    const slash = placed.raw.lastIndexOf('/');
    const where = slash === -1 ? 'the vault root' : `\`${placed.raw.slice(0, slash)}/\``;
    const name = placed.raw.slice(slash + 1).replace(/\.md$/i, '');
    const message = `${placed.logName} is outside the folders the user allows: ${folders.map((f) => `\`${f}\``).join(', ')}. `
      + `New notes without a folder go to ${where}; give a link with a folder inside them, e.g. [[${folders[0]}/${name}]]`;
    return fromToolFailure(scopeRefused('allowed', message));
  }
  return fromToolFailure(scopeRefused(checked.rule, checked.message));
}

/**
 * vault_create_note: a new note with `content`, where nothing exists in any case. `path` is a link or a
 * path; a link is placed as Obsidian places a link followed from no note (note-link-create, Decision 4).
 */
export async function planCreate(ctx: VaultToolContext, rawArgs: unknown): Promise<PlanResult> {
  const tool = CREATE_NOTE;
  const off = refuseWriteWhenOff(ctx, tool);
  if (off) return fromToolFailure(off);
  const started = ctx.now();
  const args = argsObject(rawArgs);
  const { content } = args;

  if (typeof content !== 'string') return invalid(ctx, tool, args.path, 'content must be the note\'s text');
  if (content.length > CONTENT_MAX_CHARS) {
    return invalid(ctx, tool, args.path, `content has ${fmt(content.length)} characters; at most ${fmt(CONTENT_MAX_CHARS)} are allowed`);
  }

  const scope = scopeOf(ctx);
  const placed = placeNewNote(ctx.port, scope, args.path);
  if (!placed.ok) {
    if (placed.kind === 'folder failed') {
      ctx.log.error('Finding the folder for new notes failed', placed.error);
      return { ok: false, feedback: 'Finding the folder for new notes failed inside the plugin. Tell the user; do not retry.', reason: 'failed inside the plugin' };
    }
    return refuse(ctx, tool, placed.logName, placed.reason, placed.message);
  }
  let path: string;
  if (placed.placement === 'path') {
    const checked = checkScoped(ctx, scope, tool, args.path, 'note');
    if (!checked.ok) return fromToolFailure(checked.result);
    path = checked.path;
  } else {
    const raw = placed.raw as string;
    ctx.log.debug(`Placed new note: ${tool} ${placed.logName} → ${raw} (${placed.placement})`);
    const checked = createScopeRefusal(ctx, scope, { raw, placement: placed.placement, logName: placed.logName });
    if ('ok' in checked) return checked;
    path = checked.path;
  }

  if (ctx.port.stat(path)) return refuse(ctx, tool, path, 'note exists', `${noteLink(path)} exists. Use vault_edit_note to change it`);
  const other = ctx.port.findIgnoringCase(path);
  if (other !== null) {
    return refuse(ctx, tool, path, 'note exists with other case', `${noteLink(other)} exists with a different case. Use vault_edit_note to change it`);
  }
  // Each parent folder: absent (created with the note), a folder as written, or refused.
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    const folder = parts.slice(0, i).join('/');
    const stat = ctx.port.stat(folder);
    if (stat?.type === 'folder') continue;
    if (stat) return refuse(ctx, tool, path, 'parent is not a folder', `${isNotePath(folder) ? noteLink(folder) : `\`${folder}\``} is not a folder`);
    const otherFolder = ctx.port.findIgnoringCase(folder);
    if (otherFolder !== null) {
      return refuse(ctx, tool, path, 'folder exists with other case', `\`${otherFolder}/\` exists with a different case; create the note under that folder`);
    }
  }
  return planned(ctx, { tool, path, before: null, after: content, placement: placed.placement }, started);
}
