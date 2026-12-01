// The failure texts of the vault tools (design.md of vault-read-tools,
// Decision 6). A refusal by the plugin starts with "Not a user decision", so
// the model never takes it for the user's answer; a plain failure states the
// problem directly. `forModel` is what the model gets, `reason` the short
// text the transcript's block shows.

import type { PluginToolResult } from '../ports/copilot-runtime';
import { REFUSAL_PREFIX } from '../permissions/feedback';
import type { ScopeRule } from './scope';

export type ToolFailure = Extract<PluginToolResult, { ok: false }>;

/** The one wording of a refusal; `reason` is a clause without a capital or a full stop. */
export function refusal(reason: string): string {
  return `${REFUSAL_PREFIX}${reason}.`;
}

export function scopeRefused(rule: ScopeRule, message: string): ToolFailure {
  return { ok: false, forModel: refusal(message), reason: `refused: ${rule}` };
}

export const TURNED_OFF: ToolFailure = {
  ok: false,
  forModel: refusal('vault tools are turned off in the plugin settings'),
  reason: 'vault tools off',
};

export function noteNotFound(path: string): ToolFailure {
  return { ok: false, forModel: `Note not found: ${path}. Use vault_list_folder or vault_search_notes to find it.`, reason: 'not found' };
}

export function folderNotFound(path: string): ToolFailure {
  return { ok: false, forModel: `Folder not found: ${path}. Use vault_list_folder on its parent to see what is there.`, reason: 'not found' };
}

export function isAFolder(path: string): ToolFailure {
  return { ok: false, forModel: `\`${path}\` is a folder; use vault_list_folder.`, reason: 'is a folder' };
}

export function isANote(path: string): ToolFailure {
  return { ok: false, forModel: `\`${path}\` is a note; use vault_read_note.`, reason: 'is a note' };
}

/** `problem`: what is wrong with the arguments, as a sentence. */
export function invalidArguments(problem: string): ToolFailure {
  return { ok: false, forModel: `Invalid arguments: ${problem}`, reason: 'invalid arguments' };
}

/** A vault read that threw inside the plugin. */
export function readFailed(path: string): ToolFailure {
  return { ok: false, forModel: `Reading ${path} failed inside the plugin. Tell the user; do not retry.`, reason: 'failed inside the plugin' };
}
