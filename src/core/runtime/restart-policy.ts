// Which setting changes restart the Copilot CLI, and when the CLI to start is
// unchanged (runtime-connection "CLI settings apply without Reconnect";
// design.md of runtime-manager, Decision 6). cli-environment-and-discovery adds
// its environment settings to both.

import type { RuntimeSettings } from './settings';

/** Fields of the runtime section whose change restarts the CLI after the debounce. */
export const RESTART_FIELDS: readonly (keyof RuntimeSettings & string)[] = ['cliPathOverride', 'cliPath'];

export const RESTART_DEBOUNCE_MS = 1000;

/** Identifies the CLI the plugin would start for these settings; equal keys need no restart. */
export function launchKey(settings: RuntimeSettings): string {
  const path = settings.cliPathOverride ? settings.cliPath.trim() : '';
  return JSON.stringify({ cli: path === '' ? 'discover' : `override:${path}` });
}
