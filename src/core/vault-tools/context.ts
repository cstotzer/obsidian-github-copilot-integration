// What every vault tool works with: the port, the log, the live settings and
// a clock (design.md of vault-read-tools, Decisions 3, 4 and 9). Settings are
// read on each call (ADR 0012), so a change applies to the next call.

import type { Log } from '../diagnostics/logger';
import type { VaultPort } from '../ports/vault';
import type { PluginToolResult } from '../ports/copilot-runtime';
import { checkPath, effectiveFolders, type ScopeContext, type ScopeResult } from './scope';
import { TURNED_OFF, scopeRefused } from './results';
import type { VaultToolsSettings } from './settings';

export interface VaultToolContext {
  port: VaultPort;
  /** The `vault-tools` log. */
  log: Log;
  settings(): VaultToolsSettings;
  now(): number;
  /** Lets other work run during a long scan (search); default: a macrotask. */
  yieldNow(): Promise<void>;
}

/** The scope for the current settings. */
export function scopeOf(ctx: VaultToolContext): ScopeContext {
  const normalize = (path: string) => ctx.port.normalize(path);
  const base = { normalize, configDir: ctx.port.configDir };
  return { ...base, allowed: effectiveFolders(ctx.settings().vaultToolsFolders, base) };
}

/** The "turned off" refusal when vault tools are off, with its warn line; null when on. */
export function refuseWhenOff(ctx: VaultToolContext, tool: string): PluginToolResult | null {
  if (ctx.settings().vaultToolsEnabled) return null;
  ctx.log.warn(`Called while vault tools are off: ${tool}`);
  return TURNED_OFF;
}

/** Checks a path; a refusal is logged at warn with the rule, the tool and the path. */
export function checkScoped(
  ctx: VaultToolContext,
  scope: ScopeContext,
  tool: string,
  raw: unknown,
  kind: 'note' | 'folder',
): { ok: true; path: string; access: 'full' | 'pass-through' } | { ok: false; result: PluginToolResult } {
  const checked: ScopeResult = checkPath(raw, kind, scope);
  if (checked.ok) return checked;
  ctx.log.warn(`Path refused (${checked.rule}): ${tool} ${typeof raw === 'string' ? raw : JSON.stringify(raw) ?? 'undefined'}`);
  return { ok: false, result: scopeRefused(checked.rule, checked.message) };
}

/** The arguments as an object; anything else counts as no arguments. */
export function argsObject(args: unknown): Record<string, unknown> {
  return typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
}

/** A plain failure (not found, a folder, invalid arguments), logged at debug. */
export function failed<T extends PluginToolResult & { ok: false }>(ctx: VaultToolContext, tool: string, result: T): T {
  ctx.log.debug(`${tool}: ${result.reason}`);
  return result;
}
