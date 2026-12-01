// Approvals the standalone Copilot CLI saved for the plugin's working directory
// (tool-permissions, design.md Decision 11; probe P6). A location approval
// ("don't ask again here") in `<COPILOT_HOME or ~/.copilot>/permissions-config.json`
// applies to plugin sessions without reaching the plugin's handler, so the
// plugin warns about it at each CLI start. It never edits the file (ADR 0010)
// and never logs the approvals' contents: the path and the count only.

import { promises as fsp } from 'fs';
import * as path from 'path';
import type { Log } from '../../core/diagnostics/logger';

export const CLI_PERMISSIONS_FILE = 'permissions-config.json';

export interface CliApprovalsInput {
  /** The CLI's environment: COPILOT_HOME moves the CLI's config folder. */
  env: Record<string, string | undefined>;
  home: string;
  platform: string;
  /** The plugin-owned working directory of the CLI and its sessions. */
  workingDirectory: string;
  /** The `tool-permissions` log. */
  log: Log;
  /** Reads a UTF-8 text file; Node's by default. */
  readFile?: (file: string) => Promise<string>;
}

/** The CLI's permissions file for this environment. */
export function cliPermissionsFile(env: Record<string, string | undefined>, home: string, platform: string): string {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const copilotHome = env.COPILOT_HOME && p.isAbsolute(env.COPILOT_HOME) ? env.COPILOT_HOME : p.join(home, '.copilot');
  return p.join(copilotHome, CLI_PERMISSIONS_FILE);
}

/**
 * Warns with the path and the number of approvals when the CLI saved any for
 * the working directory. A missing or unreadable file is logged at debug.
 * Never throws.
 */
export async function warnOnCliApprovals(input: CliApprovalsInput): Promise<void> {
  const { log } = input;
  const file = cliPermissionsFile(input.env, input.home, input.platform);
  let text: string;
  try {
    text = await (input.readFile ?? ((f: string) => fsp.readFile(f, 'utf8')))(file);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    log.debug(code === 'ENOENT'
      ? `No CLI-saved approvals: ${file} does not exist`
      : `CLI-saved approvals not checked: ${file} could not be read (${code ?? 'error'})`);
    return;
  }
  try {
    const count = approvalsFor(JSON.parse(text), input.workingDirectory, input.platform);
    if (count === null) {
      log.debug(`No CLI-saved approvals for the working directory in ${file}`);
      return;
    }
    log.warn(
      `The Copilot CLI saved ${count} approval${count === 1 ? '' : 's'} for the plugin's working directory ` +
      `${input.workingDirectory} in ${file}. They apply without an approval card; ` +
      'remove that entry from the file to be asked again.',
    );
  } catch {
    log.debug(`CLI-saved approvals not checked: ${file} is not valid JSON`);
  }
}

/** The number of approvals saved for the folder, or null without an entry. */
function approvalsFor(config: unknown, folder: string, platform: string): number | null {
  const locations = record(record(config)?.locations);
  if (!locations) return null;
  const want = normalize(folder, platform);
  for (const [key, value] of Object.entries(locations)) {
    if (normalize(key, platform) !== want) continue;
    const approvals = record(value)?.tool_approvals;
    return Array.isArray(approvals) ? approvals.length : 0;
  }
  return null;
}

/** Exact paths (P6: a parent's entry does not apply), without a trailing separator; case-insensitive on Windows. */
function normalize(folder: string, platform: string): string {
  const trimmed = folder.length > 1 ? folder.replace(/[\\/]+$/, '') : folder;
  return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}
