// Which setting changes restart the Copilot CLI, and when the CLI to start is
// unchanged (runtime-connection "CLI settings apply without Reconnect", "The CLI
// environment can be extended in the settings"; design.md of runtime-manager,
// Decision 6, and of cli-environment-and-discovery, Decision 6).

import type { RuntimeSettings } from './settings';

/** Fields of the runtime section whose change restarts the CLI after the debounce. */
export const RESTART_FIELDS: readonly (keyof RuntimeSettings & string)[] = [
  'cliPathOverride',
  'cliPath',
  'useLoginShellEnvironment',
  'extraPathEntries',
];

export const RESTART_DEBOUNCE_MS = 1000;

/**
 * Identifies the CLI the plugin would start for these settings; equal keys need
 * no restart. `inputs` stands for launch inputs outside the settings data (the
 * parsed "Environment variables" from secret storage); it is held in memory only.
 */
export function launchKey(settings: RuntimeSettings, inputs = ''): string {
  const path = settings.cliPathOverride ? settings.cliPath.trim() : '';
  return JSON.stringify({
    cli: path === '' ? 'discover' : `override:${path}`,
    loginShell: settings.useLoginShellEnvironment !== false,
    extraPath: (settings.extraPathEntries ?? '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== ''),
    inputs,
  });
}
