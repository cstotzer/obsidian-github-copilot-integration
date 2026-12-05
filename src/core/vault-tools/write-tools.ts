// vault_create_note and vault_edit_note (vault-tools; design.md of
// vault-write-tools, Decision 6, ADR 0022). Each call is planned by its rule's
// prepare before the approval card; after Allow once the handler takes that
// plan and writes it only if the note is still as the card showed it.
// Handlers never throw and log without note text. An applied write goes into
// the undo journal (vault-undo design.md, Decision 1).

import { noteLink } from '../notes/note-identity';
import type { PrepareResult, ToolRule } from '../permissions/types';
import type { PluginTool, PluginToolCall, PluginToolResult } from '../ports/copilot-runtime';
import { checkScoped, refuseWriteWhenOff, scopeOf, type VaultToolContext } from './context';
import type { UndoJournal } from './journal';
import { ambiguityClause, noteForDisplay, placeNewNote } from './note-ref';
import { checkPath } from './scope';
import type { PendingWrites, WritePlan } from './pending';
import { CONTENT_MAX_CHARS, CREATE_NOTE, EDIT_NOTE, NEW_TEXT_MAX_CHARS, OLD_TEXT_MAX_CHARS, planCreate, planEdit, type PlanResult, type WriteToolName } from './plan';
import { NO_APPROVED_CHANGE, noteChanged, writeFailed } from './results';

/** A write's result; `applied` is what the undo journal records. The SDK mapping ignores it. */
export type WriteToolResult = PluginToolResult & { applied?: { path: string; before: string | null; after: string } };

const CREATE_DESCRIPTION =
  'Create a new note in the user\'s Obsidian vault, written in Obsidian Flavored Markdown. '
  + 'Give the new note as its link, e.g. `[[Projects/Ideas]]`: a link with folders creates the note there, with missing folders; '
  + 'a link without a folder, e.g. `[[Ideas]]`, puts it where the user\'s Obsidian creates new notes. A vault path works too. '
  + 'The user sees the full text and must approve it. Fails if the link already names a note; use vault_edit_note to change one.';

const EDIT_DESCRIPTION =
  'Change a note in the user\'s Obsidian vault by replacing one passage, in Obsidian Flavored Markdown. Give the note as its link, '
  + 'e.g. `[[Projects/Plan]]`; a vault path works too. old_text must be copied exactly from the note\'s '
  + 'current text (read it first with vault_read_note) and must occur exactly once; include surrounding lines to make it unique. '
  + 'The user sees a diff and must approve it. For several changes, call it once per change.';

const fmt = (n: number) => n.toLocaleString('en-US');

const pathOf = (args: unknown): string | undefined => {
  const path = typeof args === 'object' && args !== null ? (args as { path?: unknown }).path : undefined;
  return typeof path === 'string' ? path : undefined;
};

function toPrepareResult(planned: PlanResult, toolCallId: string, ctx: VaultToolContext, pending: PendingWrites): PrepareResult {
  if (!planned.ok) return { type: 'refused', feedback: planned.feedback, reason: planned.reason };
  const plan: WritePlan = { ...planned.plan, toolCallId, preparedAt: ctx.now() };
  pending.put(plan);
  return { type: 'planned', preview: { path: plan.path, before: plan.before, after: plan.after } };
}

/** The rules of the write tools: path as the main argument, prepare and release on the shared pending plans. */
export function writeRules(ctx: VaultToolContext, pending: PendingWrites): ToolRule[] {
  const rule = (name: WriteToolName, plan: (ctx: VaultToolContext, args: unknown) => Promise<PlanResult>): ToolRule => ({
    name,
    access: 'write',
    // Both rules show the resolved path of a link (never one outside the scope); create places a link as the plan does, without a log line.
    describe: (args) => {
      const path = pathOf(args);
      if (path === undefined) return {};
      if (name === EDIT_NOTE) return noteForDisplay(ctx.port, scopeOf(ctx), path);
      const scope = scopeOf(ctx);
      let placed;
      try {
        placed = placeNewNote(ctx.port, scope, path);
      } catch {
        return { mainArg: path };
      }
      if (!placed.ok) return { mainArg: path };
      const checked = checkPath(placed.raw, 'note', scope);
      return checked.ok ? { mainArg: path, mainArgNote: checked.path } : { mainArg: path };
    },
    prepare: async (args, { toolCallId }) => toPrepareResult(await plan(ctx, args), toolCallId, ctx, pending),
    release: (toolCallId) => pending.release(toolCallId),
  });
  return [rule(CREATE_NOTE, planCreate), rule(EDIT_NOTE, planEdit)];
}

export function createNoteTool(ctx: VaultToolContext, pending: PendingWrites, journal: UndoJournal): PluginTool {
  return {
    name: CREATE_NOTE,
    description: CREATE_DESCRIPTION,
    access: 'write',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The new note: its link, e.g. `[[Projects/Ideas]]`, or its vault path.' },
        content: { type: 'string', maxLength: CONTENT_MAX_CHARS, description: 'The note\'s full text, in Obsidian Flavored Markdown (frontmatter, wikilinks, embeds, callouts), not wrapped in a code fence.' },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    handler: (_args, call) => applyPlan(ctx, pending, journal, CREATE_NOTE, call),
  };
}

export function editNoteTool(ctx: VaultToolContext, pending: PendingWrites, journal: UndoJournal): PluginTool {
  return {
    name: EDIT_NOTE,
    description: EDIT_DESCRIPTION,
    access: 'write',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The note: its link, e.g. `[[Projects/Plan]]`, or its vault path.' },
        old_text: { type: 'string', minLength: 1, maxLength: OLD_TEXT_MAX_CHARS, description: 'The passage to replace, copied exactly from the note; it must occur once.' },
        new_text: { type: 'string', maxLength: NEW_TEXT_MAX_CHARS, description: 'The text to put in its place, in Obsidian Flavored Markdown, not wrapped in a code fence; empty to delete the passage.' },
      },
      required: ['path', 'old_text', 'new_text'],
      additionalProperties: false,
    },
    handler: (_args, call) => applyPlan(ctx, pending, journal, EDIT_NOTE, call),
  };
}

/**
 * Writes the plan approved for this call, never one rebuilt from the
 * arguments. The plan is taken first, so a refused call leaves none behind.
 */
async function applyPlan(ctx: VaultToolContext, pending: PendingWrites, journal: UndoJournal, tool: WriteToolName, call: PluginToolCall): Promise<WriteToolResult> {
  const plan = pending.take(call.toolCallId);
  if (!plan || plan.tool !== tool) {
    ctx.log.warn(`No approved change for ${call.toolCallId}`);
    return NO_APPROVED_CHANGE;
  }
  // The setting and the scope may have changed while the card was open.
  const off = refuseWriteWhenOff(ctx, tool);
  if (off) return off;
  const checked = checkScoped(ctx, scopeOf(ctx), tool, plan.path, 'note');
  if (!checked.ok) return checked.result;

  let outcome: 'written' | 'created' | 'changed' | 'missing' | 'exists';
  try {
    outcome = plan.before === null
      ? await ctx.port.createIfAbsent(plan.path, plan.after)
      : await ctx.port.replaceIfUnchanged(plan.path, plan.before, plan.after);
  } catch (error) {
    ctx.log.error(`Writing ${plan.path} failed`, error);
    return writeFailed(plan.path);
  }
  if (outcome !== 'written' && outcome !== 'created') {
    ctx.log.warn(`Write refused (note changed): ${tool} ${plan.path}`);
    return noteChanged(plan.path);
  }

  const applied = { path: plan.path, before: plan.before, after: plan.after };
  journal.record({ id: call.toolCallId, tool, ...applied });
  if (plan.before === null) {
    const placedBy = plan.placement ? `, placed by ${plan.placement}` : '';
    ctx.log.info(`Write applied: ${tool} ${plan.path} (new, ${fmt(plan.after.length)} characters${placedBy})`);
    return { ok: true, text: `Created ${noteLink(plan.path)} (${fmt(plan.after.length)} characters).`, applied };
  }
  ctx.log.info(`Write applied: ${tool} ${plan.path} (${fmt(plan.before.length)} → ${fmt(plan.after.length)} characters)`);
  const clause = ambiguityClause(plan.link);
  return { ok: true, text: `Edited ${noteLink(plan.path)}: replaced 1 passage (${fmt(plan.before.length)} → ${fmt(plan.after.length)} characters).${clause === '' ? '' : ` ${clause}`}`, applied };
}
